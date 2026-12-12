import type { Db } from "../db.js";
import type { Embedder } from "./embeddings.js";
import type { Llm, PromptSource } from "./llm.js";
import { keywords, retrieve, type Candidate } from "./retrieval.js";
import { verifyClaims } from "./verify.js";

export interface Citation {
  n: number;
  documentId: string;
  documentName: string;
  version: number;
  pageStart: number | null;
  pageEnd: number | null;
  section: string | null;
  quotes: string[];
  passage: string;
}

export interface AnswerMeta {
  query: string;
  documentsSearched: number;
  passagesConsidered: number;
  droppedClaims: number;
  notFound: string | null;
  judged?: boolean;
  reason?: "no_documents" | "no_relevant_passages" | "unsupported";
}

export interface AnswerResult {
  outcome: "answered" | "abstained";
  content: string;
  citations: Citation[];
  meta: AnswerMeta;
}

// Retrieval gate. Below these, the question is treated as unrelated to the documents without calling the model.
// Calibrated with scripts/calibrate.ts against bge-small-en-v1.5: related pairs scored 0.60-0.70, unrelated 0.32-0.51.
export const MIN_COSINE = 0.55;
export const MIN_KEYWORD_COVERAGE = 0.5;
const MAX_SOURCES = 8;

export const NO_DOCS_TEXT = "There are no processed documents to search yet. Upload a document and try again.";
export const ABSTAIN_TEXT = "I couldn't find a reliable answer to that in your documents.";

function coverage(query: string, text: string): number {
  const kw = keywords(query);
  if (!kw.length) return 0;
  const t = text.toLowerCase();
  return kw.filter((k) => t.includes(k)).length / kw.length;
}

export function relevant(query: string, cands: Candidate[]): Candidate[] {
  return cands.filter((c) => c.cosine >= MIN_COSINE || coverage(query, c.text) >= MIN_KEYWORD_COVERAGE);
}

const pagesLabel = (a: number | null, b: number | null) => (a === null ? null : a === b || b === null ? String(a) : `${a}-${b}`);

export async function answerQuestion(
  deps: { db: Db; embedder: Embedder; llm: Llm },
  input: { userId: string; question: string; history: { role: "user" | "assistant"; content: string }[]; documentIds?: string[] },
): Promise<AnswerResult> {
  const { db, embedder, llm } = deps;
  const { userId, question, history, documentIds } = input;

  const scope = documentIds?.length ? ` AND id IN (${documentIds.map(() => "?").join(",")})` : "";
  const docsSearched = (
    db.prepare(`SELECT COUNT(*) AS n FROM documents WHERE user_id = ? AND status = 'ready'${scope}`).get(userId, ...(documentIds ?? [])) as { n: number }
  ).n;
  const base: AnswerMeta = { query: question, documentsSearched: docsSearched, passagesConsidered: 0, droppedClaims: 0, notFound: null };
  if (!docsSearched) return { outcome: "abstained", content: NO_DOCS_TEXT, citations: [], meta: { ...base, reason: "no_documents" } };

  const query = await llm.rewrite(history, question);
  base.query = query;

  const candidates = relevant(query, await retrieve(db, embedder, userId, query, { documentIds, limit: MAX_SOURCES }));
  base.passagesConsidered = candidates.length;
  if (!candidates.length)
    return { outcome: "abstained", content: ABSTAIN_TEXT, citations: [], meta: { ...base, reason: "no_relevant_passages" } };

  const sources: PromptSource[] = candidates.map((c, i) => ({
    id: `S${i + 1}`,
    documentName: c.documentName,
    version: c.version,
    pages: pagesLabel(c.pageStart, c.pageEnd),
    section: c.section,
    text: c.text,
  }));

  const raw = await llm.answer(query, sources);
  const checked = verifyClaims(raw.claims, sources.map((s) => ({ id: s.id, text: s.text, meta: `page ${s.pages ?? ""} ${s.section ?? ""}` })));
  let verified = checked.verified;
  let dropped = checked.dropped;

  // Second, independent read: does each quoted passage really entail the claim (table columns, negation, conditions)?
  if (verified.length && llm.judge) {
    const byId = new Map(sources.map((s) => [s.id, s.text]));
    const verdicts = await llm.judge(
      verified.map((c) => ({ claim: c.text, passages: [...new Set(c.support.map((s) => byId.get(s.source)!))] })),
    );
    if (verdicts && verdicts.length === verified.length) {
      const kept = verified.filter((_, i) => verdicts[i]);
      dropped += verified.length - kept.length;
      verified = kept;
      base.judged = true;
    }
  }
  base.droppedClaims = dropped;
  base.notFound = raw.notFound ? raw.notFound.slice(0, 400) : null;

  if (!verified.length)
    return { outcome: "abstained", content: ABSTAIN_TEXT, citations: [], meta: { ...base, reason: "unsupported" } };

  // Number citations by first use.
  const order: string[] = [];
  const quotesBySource = new Map<string, string[]>();
  for (const c of verified)
    for (const s of c.support) {
      if (!order.includes(s.source)) order.push(s.source);
      const list = quotesBySource.get(s.source) ?? [];
      if (!list.includes(s.quote.trim())) list.push(s.quote.trim());
      quotesBySource.set(s.source, list);
    }
  const numberOf = new Map(order.map((id, i) => [id, i + 1]));

  const citations: Citation[] = order.map((id) => {
    const cand = candidates[Number(id.slice(1)) - 1]!;
    return {
      n: numberOf.get(id)!,
      documentId: cand.documentId,
      documentName: cand.documentName,
      version: cand.version,
      pageStart: cand.pageStart,
      pageEnd: cand.pageEnd,
      section: cand.section,
      quotes: quotesBySource.get(id)!,
      passage: cand.text.slice(0, 3000),
    };
  });

  const content = verified
    .map((c) => {
      const ns = [...new Set(c.support.map((s) => numberOf.get(s.source)!))].sort((a, b) => a - b);
      return `${c.text} ${ns.map((n) => `[${n}]`).join("")}`;
    })
    .join("\n\n");

  return { outcome: "answered", content, citations, meta: base };
}
