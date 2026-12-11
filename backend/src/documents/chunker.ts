import type { Block } from "./parsers/types.js";

export interface RawChunk {
  ord: number;
  pageStart: number | null;
  pageEnd: number | null;
  section: string | null;
  text: string;
}

export const TARGET_CHARS = 1100;
const MAX_PARA = 1600;
const TABLE_MAX = 1500;
const OVERLAP = 180;

const esc = (c: string) => c.replace(/\|/g, "\\|");
const rowToMd = (r: string[]) => `| ${r.map(esc).join(" | ")} |`;

export function tableToMarkdown(rows: string[][]): string {
  if (!rows.length) return "";
  const cols = Math.max(...rows.map((r) => r.length));
  const norm = rows.map((r) => [...r, ...new Array<string>(cols - r.length).fill("")]);
  const [head, ...body] = norm;
  return [rowToMd(head!), rowToMd(new Array<string>(cols).fill("---")), ...body.map(rowToMd)].join("\n");
}

function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?\n]+(?:[.!?]+["')\]]*|\n|$)\s*/g) ?? [text];
  const out: string[] = [];
  for (const p of parts) {
    if (p.length <= MAX_PARA) out.push(p);
    else for (let i = 0; i < p.length; i += MAX_PARA) out.push(p.slice(i, i + MAX_PARA)); // unbroken text fallback
  }
  return out;
}

function tail(text: string): string {
  if (text.length <= OVERLAP) return "";
  const cut = text.slice(-OVERLAP);
  const sp = cut.search(/\s/);
  return sp > 0 ? cut.slice(sp + 1) : cut;
}

export function chunkBlocks(blocks: Block[]): RawChunk[] {
  const chunks: RawChunk[] = [];
  let section: string | null = null;
  let buf: { text: string; page: number | null }[] = [];
  let bufLen = 0;
  let lastTable: { cols: number; header: string[]; page: number | null } | null = null;

  const emit = (text: string, pageStart: number | null, pageEnd: number | null) => {
    const t = text.trim();
    if (!t) return;
    chunks.push({ ord: chunks.length, pageStart, pageEnd, section, text: t });
  };

  const flush = (keepOverlap = false) => {
    if (!buf.length) return;
    const text = buf.map((b) => b.text).join("\n\n");
    const pages = buf.map((b) => b.page).filter((p): p is number => p !== null);
    emit(text, pages.length ? Math.min(...pages) : null, pages.length ? Math.max(...pages) : null);
    const last = buf[buf.length - 1]!;
    buf = [];
    bufLen = 0;
    if (keepOverlap) {
      const o = tail(last.text);
      if (o) { buf.push({ text: o, page: last.page }); bufLen = o.length; }
    }
  };

  const addPiece = (text: string, page: number | null) => {
    if (bufLen + text.length > TARGET_CHARS && bufLen > OVERLAP) flush(true);
    buf.push({ text, page });
    bufLen += text.length + 2;
  };

  blocks.forEach((b, bi) => {
    if (b.kind === "heading") {
      flush();
      section = b.text;
      lastTable = null;
      addPiece(b.text, b.page);
      return;
    }
    if (b.kind === "para") {
      lastTable = null;
      for (const piece of b.text.length > MAX_PARA ? splitSentences(b.text) : [b.text]) addPiece(piece.trim(), b.page);
      return;
    }

    // Table: keep rows intact, repeat the header on every chunk, and carry the header across page breaks.
    let rows = b.rows.filter((r) => r.some((c) => c.trim()));
    if (!rows.length) return;
    const cols = Math.max(...rows.map((r) => r.length));
    const prev = blocks[bi - 1];
    const continues =
      lastTable && prev?.kind === "table" && lastTable.cols === cols && b.page !== null && lastTable.page !== null &&
      b.page === lastTable.page + 1 && rows[0]!.join("|") !== lastTable.header.join("|");
    const header = continues ? lastTable!.header : rows[0]!;
    if (continues) rows = [header, ...rows];

    // Text just above a table (its heading and caption) travels with it so the table keeps its context.
    let caption = "";
    const bufText = buf.map((p) => p.text).join("\n");
    if (!continues && buf.length && bufText.length <= 320) {
      caption = bufText;
      buf = [];
      bufLen = 0;
    } else if (!continues && buf.length && buf[buf.length - 1]!.text.length <= 200) {
      const lastPiece = buf.pop()!;
      bufLen -= lastPiece.text.length + 2;
      caption = lastPiece.text;
    }
    flush();

    const headerMd = [rowToMd(header), rowToMd(new Array<string>(cols).fill("---"))].join("\n");
    const bodyRows = rows.slice(1).map(rowToMd);
    if (!bodyRows.length) {
      emit([caption, headerMd].filter(Boolean).join("\n"), b.page, b.page);
    } else {
      let cur: string[] = [];
      let len = headerMd.length + caption.length;
      let first = true;
      const out = () => {
        if (!cur.length) return;
        emit([first ? caption : "", headerMd, ...cur].filter(Boolean).join("\n"), b.page, b.page);
        first = false;
        cur = [];
        len = headerMd.length;
      };
      for (const r of bodyRows) {
        if (len + r.length > TABLE_MAX && cur.length) out();
        cur.push(r);
        len += r.length + 1;
      }
      out();
    }
    lastTable = { cols, header, page: b.page };
  });
  flush();
  return chunks;
}
