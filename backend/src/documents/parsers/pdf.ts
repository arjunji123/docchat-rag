import "../../lib/polyfills.js";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Block, ParsedDocument } from "./types.js";
import { UnsupportedDocumentError } from "./types.js";

interface Item { str: string; x: number; y: number; w: number; h: number }
interface Cell { text: string; x: number }
interface Line { y: number; h: number; cells: Cell[]; text: string; x0: number }

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

/** Groups positioned text items into lines, and lines into cells separated by wide horizontal gaps. */
export function buildLines(items: Item[]): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Item[][] = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    const tol = Math.max(2, it.h * 0.45);
    if (last && Math.abs(last[0]!.y - it.y) <= tol) last.push(it);
    else rows.push([it]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const h = median(row.map((r) => r.h)) || 10;
    const cells: Cell[] = [];
    let cur: Cell | null = null;
    let prevEnd = 0;
    for (const it of row) {
      // Whitespace-only items can carry a huge advance width (used for alignment); gaps are measured between real text.
      if (!it.str.trim()) continue;
      const gap = it.x - prevEnd;
      if (cur && gap <= h * 1.1) {
        const needSpace = gap > h * 0.12 && !cur.text.endsWith(" ") && !it.str.startsWith(" ");
        cur.text += (needSpace ? " " : "") + it.str;
      } else {
        if (cur) cells.push(cur);
        cur = { text: it.str, x: it.x };
      }
      prevEnd = it.x + it.w;
    }
    if (cur) cells.push(cur);
    for (const c of cells) c.text = c.text.replace(/\s+/g, " ").trim();
    const cleaned = cells.filter((c) => c.text);
    return { y: row[0]!.y, h, cells: cleaned, text: cleaned.map((c) => c.text).join(" "), x0: cleaned[0]?.x ?? 0 };
  }).filter((l) => l.cells.length);
}

/** Assigns each cell of a run of tabular lines to a column using clustered x positions. */
export function linesToTable(lines: Line[]): string[][] {
  const xs = lines.flatMap((l) => l.cells.map((c) => c.x)).sort((a, b) => a - b);
  const anchors: number[] = [];
  for (const x of xs) {
    const last = anchors[anchors.length - 1];
    if (last === undefined || x - last > 8) anchors.push(x);
  }
  return lines.map((l) => {
    const row = new Array<string>(anchors.length).fill("");
    for (const c of l.cells) {
      let idx = 0;
      for (let i = 0; i < anchors.length; i++) if (anchors[i]! <= c.x + 8) idx = i;
      row[idx] = row[idx] ? `${row[idx]} ${c.text}` : c.text;
    }
    return row;
  });
}

const isTabular = (l: Line) => l.cells.length >= 2;

/** Turns the lines of one page into headings, paragraphs and tables. */
export function pageToBlocks(lines: Line[], page: number, bodyH: number): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let lastY: number | null = null;
  const flush = () => {
    if (para.length) blocks.push({ kind: "para", text: para.join(" ").replace(/-\s+(?=[a-z])/g, "").trim(), page });
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const l = lines[i]!;
    if (isTabular(l)) {
      let j = i;
      const run: Line[] = [];
      while (j < lines.length && isTabular(lines[j]!)) {
        run.push(lines[j]!);
        j++;
      }
      if (run.length >= 2) {
        flush();
        blocks.push({ kind: "table", rows: linesToTable(run), page });
        lastY = run[run.length - 1]!.y;
        i = j;
        continue;
      }
    }
    const isHeading = l.h > bodyH * 1.18 && l.text.length < 120 && l.cells.length === 1;
    if (isHeading) {
      flush();
      blocks.push({ kind: "heading", text: l.text, page });
    } else {
      if (lastY !== null && lastY - l.y > l.h * 1.9) flush();
      para.push(l.text);
    }
    lastY = l.y;
    i++;
  }
  flush();
  return blocks;
}

/** The font height carrying the most characters is the body text; larger lines are headings. */
export function bodyHeight(lines: Line[]): number {
  const weight = new Map<number, number>();
  for (const l of lines) {
    const k = Math.round(l.h * 2) / 2;
    weight.set(k, (weight.get(k) ?? 0) + l.text.length);
  }
  let best = 10, max = -1;
  for (const [k, w] of weight) if (w > max) { max = w; best = k; }
  return best;
}

/**
 * Key used to spot running headers/footers. Only page-number expressions are normalised, so headings that
 * differ by a digit ("Section 2" vs "Section 3") are never mistaken for a repeated header.
 */
export const headerKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/\bpage\s*\d+(\s*(of|\/)\s*\d+)?/g, " ")
    .replace(/^\s*\d+\s*$/, " ")
    .replace(/\s+/g, " ")
    .trim();

export async function parsePdf(data: Buffer, maxPages: number): Promise<ParsedDocument> {
  // pdfjs 6 no longer evaluates generated code for fonts (the old isEvalSupported switch is gone), which is the
  // property that matters for untrusted PDFs; earlier 5.x releases had a code-execution advisory.
  const task = getDocument({ data: new Uint8Array(data), useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  let pdf;
  try {
    pdf = await task.promise;
  } catch (e) {
    await task.destroy().catch(() => {});
    const name = (e as { name?: string }).name;
    if (name === "PasswordException") throw new UnsupportedDocumentError("This PDF is password-protected. Remove the password and upload it again.");
    throw new UnsupportedDocumentError("This PDF could not be read. It may be corrupted.");
  }
  try {
    if (pdf.numPages > maxPages)
      throw new UnsupportedDocumentError(`This PDF has ${pdf.numPages} pages; the limit is ${maxPages}.`);

    const pages: { lines: Line[]; heights: number[] }[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const items: Item[] = [];
      for (const it of tc.items) {
        if (!("str" in it)) continue;
        const t = it.transform as number[];
        items.push({ str: it.str, x: t[4]!, y: t[5]!, w: it.width, h: it.height || Math.abs(t[3]!) || 10 });
      }
      const lines = buildLines(items);
      pages.push({ lines, heights: lines.map((l) => l.h) });
      page.cleanup();
    }

    // Drop running headers/footers (same text on most pages, ignoring digits) and bare page numbers.
    if (pages.length >= 4) {
      const counts = new Map<string, number>();
      for (const pg of pages) {
        const edge = new Set([...pg.lines.slice(0, 2), ...pg.lines.slice(-2)].map((l) => headerKey(l.text)));
        for (const k of edge) counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      const repeated = new Set([...counts].filter(([k, n]) => k && n >= Math.ceil(pages.length * 0.6)).map(([k]) => k));
      for (const pg of pages) {
        const edges = new Set([...pg.lines.slice(0, 2), ...pg.lines.slice(-2)]);
        pg.lines = pg.lines.filter((l) => !(edges.has(l) && (repeated.has(headerKey(l.text)) || /^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$/i.test(l.text))));
      }
    }

    const bodyH = bodyHeight(pages.flatMap((p) => p.lines));
    const blocks: Block[] = [];
    pages.forEach((pg, idx) => blocks.push(...pageToBlocks(pg.lines, idx + 1, bodyH)));

    const chars = blocks.reduce((n, b) => n + (b.kind === "table" ? b.rows.flat().join("").length : b.text.length), 0);
    if (chars < 20 * Math.min(pdf.numPages, 5))
      throw new UnsupportedDocumentError(
        "No readable text found. This looks like a scanned or image-only PDF, which is not supported yet.",
      );
    const warnings: string[] = [];
    const emptyPages = pages.filter((p) => p.lines.length === 0).length;
    if (emptyPages > 0)
      warnings.push(`${emptyPages} page${emptyPages > 1 ? "s" : ""} had no extractable text (images or scans) and cannot be searched.`);
    return { blocks, pageCount: pdf.numPages, warnings };
  } finally {
    await task.destroy();
  }
}
