import type { Llm, PromptSource, RawAnswer } from "./llm.js";
import { keywords } from "./retrieval.js";

/**
 * Fallback used when no ANTHROPIC_API_KEY is configured. It never generates text: it returns the sentences or
 * table rows of the retrieved passages that best match the question, verbatim. Every claim is therefore a
 * quote, so the same verification pipeline applies. It cannot synthesise or compare, and the UI says so.
 */
export class ExtractiveLlm implements Llm {
  async rewrite(_history: unknown, question: string) {
    return question;
  }

  async answer(question: string, sources: PromptSource[]): Promise<RawAnswer> {
    const kw = keywords(question);
    const isRow = (l: string) => /^\|.*\|$/.test(l);
    const isRule = (l: string) => /^\|[\s:|-]+\|$/.test(l);
    const cells = (row: string) => row.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()).join(", ");
    const hits = (text: string) => {
      const lower = text.toLowerCase();
      return kw.filter((k) => lower.includes(k)).length;
    };

    const claims: RawAnswer["claims"] = [];
    for (const s of sources.slice(0, 3)) {
      const lines = s.text.split("\n").map((l) => l.trim()).filter(Boolean);
      const header = lines.find((l) => isRow(l) && !isRule(l));
      const units: { quote: string; shown: string; score: number }[] = [];
      for (const l of lines) {
        if (isRule(l) || l === header) continue;
        if (isRow(l)) {
          // A row is scored together with its header so column labels (Q3, Revenue) count.
          units.push({ quote: l, shown: header ? `${cells(header)} → ${cells(l)}` : cells(l), score: hits(`${header ?? ""} ${l}`) });
          continue;
        }
        for (const piece of l.match(/[^.!?]+[.!?]*/g) ?? [l]) {
          const u = piece.trim();
          const headingLike = u.length < 80 && !/[.!?]$/.test(u); // titles such as "Section 3: Revenue by Region"
          if (u.length >= 12 && !headingLike) units.push({ quote: u.slice(0, 300), shown: u, score: hits(u) });
        }
      }
      const best = units.sort((a, b) => b.score - a.score)[0];
      if (!best || (best.score === 0 && claims.length)) continue;
      claims.push({ text: best.shown, support: [{ source: s.id, quote: best.quote }] });
      if (claims.length === 2) break;
    }
    return { claims, notFound: null };
  }
}
