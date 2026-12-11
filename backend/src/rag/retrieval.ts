import type { Db } from "../db.js";
import type { Embedder } from "./embeddings.js";

export interface Candidate {
  chunkId: number;
  documentId: string;
  documentName: string;
  version: number;
  ord: number;
  pageStart: number | null;
  pageEnd: number | null;
  section: string | null;
  text: string;
  cosine: number;
  lexical: boolean;
  score: number;
}

const STOP = new Set(
  "a an and are as at be but by can do does did for from has have how i if in is it its of on or our that the their there these this to was were what when where which who why will with you your about into than then them they we not no any all".split(" "),
);

export function keywords(query: string): string[] {
  const words = query.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter((w) => w.length > 1 && !STOP.has(w)))].slice(0, 24);
}

const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
};

const RRF_K = 60;

/**
 * Hybrid retrieval over ONE user's ready documents. Every SQL statement here filters by user_id; the
 * vector scan only ever loads that user's rows, so another user's data is never in memory for this query.
 */
export async function retrieve(
  db: Db,
  embedder: Embedder,
  userId: string,
  query: string,
  opts: { documentIds?: string[]; limit?: number } = {},
): Promise<Candidate[]> {
  const limit = opts.limit ?? 8;
  const scope = opts.documentIds?.length ? ` AND c.document_id IN (${opts.documentIds.map(() => "?").join(",")})` : "";
  const scopeArgs = opts.documentIds ?? [];

  // Vector side (exact scan of this user's chunks).
  const q = await embedder.embedQuery(query);
  const rows = db
    .prepare(
      `SELECT c.id, c.embedding FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.user_id = ? AND d.user_id = ? AND d.status = 'ready'${scope}`,
    )
    .all(userId, userId, ...scopeArgs) as { id: number; embedding: Buffer }[];
  const vec = rows
    .map((r) => ({
      id: r.id,
      cos: dot(q, new Float32Array(r.embedding.buffer, r.embedding.byteOffset, r.embedding.byteLength / 4)),
    }))
    .sort((a, b) => b.cos - a.cos)
    .slice(0, 30);

  // Lexical side (BM25 over the same user's chunks).
  const kw = keywords(query);
  let lex: { id: number }[] = [];
  if (kw.length) {
    const match = kw.map((w) => `"${w.replace(/"/g, "")}"`).join(" OR ");
    lex = db
      .prepare(
        `SELECT c.id AS id FROM chunks_fts f
         JOIN chunks c ON c.id = f.rowid JOIN documents d ON d.id = c.document_id
         WHERE chunks_fts MATCH ? AND c.user_id = ? AND d.user_id = ? AND d.status = 'ready'${scope}
         ORDER BY bm25(chunks_fts) LIMIT 30`,
      )
      .all(match, userId, userId, ...scopeArgs) as { id: number }[];
  }

  const score = new Map<number, number>();
  vec.forEach((v, i) => score.set(v.id, (score.get(v.id) ?? 0) + 1 / (RRF_K + i + 1)));
  lex.forEach((l, i) => score.set(l.id, (score.get(l.id) ?? 0) + 1 / (RRF_K + i + 1)));
  const top = [...score].sort((a, b) => b[1] - a[1]).slice(0, limit);
  if (!top.length) return [];

  const cosById = new Map(vec.map((v) => [v.id, v.cos]));
  const lexSet = new Set(lex.map((l) => l.id));
  const ids = top.map(([id]) => id);
  const full = db
    .prepare(
      `SELECT c.id, c.document_id, c.ord, c.page_start, c.page_end, c.section, c.text, d.name, d.version
       FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.user_id = ? AND d.user_id = ? AND c.id IN (${ids.map(() => "?").join(",")})`,
    )
    .all(userId, userId, ...ids) as {
      id: number; document_id: string; ord: number; page_start: number | null; page_end: number | null;
      section: string | null; text: string; name: string; version: number;
    }[];
  const byId = new Map(full.map((f) => [f.id, f]));

  return top.flatMap(([id, sc]) => {
    const f = byId.get(id);
    if (!f) return [];
    return [{
      chunkId: id, documentId: f.document_id, documentName: f.name, version: f.version, ord: f.ord,
      pageStart: f.page_start, pageEnd: f.page_end, section: f.section, text: f.text,
      cosine: cosById.get(id) ?? 0, lexical: lexSet.has(id), score: sc,
    }];
  });
}
