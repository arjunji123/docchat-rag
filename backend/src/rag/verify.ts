/**
 * Citation verification. The model proposes claims, each with verbatim quotes from numbered sources.
 * Nothing is shown to the user unless the quote really occurs in the cited source text and every number
 * in the claim is present in its quotes. This is what turns "the model says so" into "the document says so".
 */

export interface RawClaim {
  text: string;
  support: { source: string; quote: string }[];
}

export interface SourceText {
  id: string; // "S1"
  text: string;
}

const MIN_QUOTE = 6;

export function normalizeForMatch(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\\\|/g, " ")
    .replace(/[|*_`#>]/g, " ") // markdown table pipes and emphasis do not belong to the quote
    .replace(/\s+/g, " ")
    .trim();
}

/** A quote may elide text with "..." — each fragment must match, in order. */
export function quoteInSource(quote: string, source: string): boolean {
  const src = normalizeForMatch(source);
  const fragments = quote.split(/\.{3,}|…/).map(normalizeForMatch).filter((f) => f.length > 0);
  if (!fragments.length) return false;
  if (fragments.reduce((n, f) => n + f.length, 0) < MIN_QUOTE) return false;
  let from = 0;
  for (const f of fragments) {
    const at = src.indexOf(f, from);
    if (at < 0) return false;
    from = at + f.length;
  }
  return true;
}

const NUM = /\d[\d,]*(?:\.\d+)?/g;
const canonNum = (n: string) => n.replace(/,/g, "").replace(/\.0+$/, "");

export function numbersIn(s: string): string[] {
  return (s.normalize("NFKC").match(NUM) ?? []).map(canonNum);
}

// Short letter+digit labels such as Q2, H1, FY24 or A4 name a column or period; they are not figures.
const LABEL = /\b[A-Za-z]{1,3}\d{1,4}\b/g;

/**
 * Every figure stated in the claim must appear in the quotes cited for it. Labels like "Q2" only need to
 * exist in the cited source, because a table quote often contains the row but not its column header.
 */
export function numbersGrounded(claim: string, quotes: string[], sourceTexts: string[] = []): boolean {
  const evidence = new Set(numbersIn(quotes.join(" ").replace(LABEL, " ")));
  const labels = claim.normalize("NFKC").match(LABEL) ?? [];
  const hay = normalizeForMatch([...quotes, ...sourceTexts].join(" "));
  const labelsOk = labels.every((l) => new RegExp(`(^|[^a-z0-9])${l.toLowerCase()}($|[^a-z0-9])`).test(hay));
  return labelsOk && numbersIn(claim.replace(LABEL, " ")).every((n) => evidence.has(n));
}

export interface VerifiedClaim {
  text: string;
  support: { source: string; quote: string }[];
}

export function verifyClaims(claims: RawClaim[], sources: SourceText[]): { verified: VerifiedClaim[]; dropped: number } {
  const byId = new Map(sources.map((s) => [s.id, s.text]));
  const verified: VerifiedClaim[] = [];
  let dropped = 0;
  for (const c of claims) {
    const text = c.text.trim();
    const good = (c.support ?? []).filter((s) => {
      const src = byId.get(s.source);
      return src !== undefined && quoteInSource(s.quote, src);
    });
    if (!text || !good.length || !numbersGrounded(text, good.map((g) => g.quote), good.map((g) => byId.get(g.source)!))) {
      dropped++;
      continue;
    }
    verified.push({ text, support: good });
  }
  return { verified, dropped };
}
