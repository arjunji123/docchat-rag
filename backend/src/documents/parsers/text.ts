import type { Block, ParsedDocument } from "./types.js";
import { UnsupportedDocumentError } from "./types.js";

export function decodeUtf8(data: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data).replace(/^﻿/, "");
  } catch {
    // Fall back to latin1 for legacy exports rather than failing the whole upload.
    return data.toString("latin1");
  }
}

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, newlines in quotes). */
export function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQ = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (inQ) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === "," ) { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows.map((r) => r.map((c) => c.replace(/\s+/g, " ").trim()));
}

const isTableLine = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isSeparator = (l: string) => /^\s*\|?[\s:|-]+\|?\s*$/.test(l) && l.includes("-");

export function parseText(data: Buffer, ext: string): ParsedDocument {
  const text = decodeUtf8(data);
  if (ext === ".csv") {
    const rows = parseCsv(text);
    if (!rows.length) throw new UnsupportedDocumentError("This CSV file is empty.");
    return { blocks: [{ kind: "table", rows, page: null }], pageCount: null, warnings: [] };
  }
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    const t = para.join("\n").trim();
    if (t) blocks.push({ kind: "para", text: t, page: null });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const h = /^(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (h) { flush(); blocks.push({ kind: "heading", text: h[2]!, page: null }); continue; }
    if (isTableLine(line)) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && isTableLine(lines[i]!)) {
        if (!isSeparator(lines[i]!)) rows.push(lines[i]!.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        i++;
      }
      i--;
      blocks.push({ kind: "table", rows, page: null });
      continue;
    }
    if (!line.trim()) flush();
    else para.push(line);
  }
  flush();
  if (!blocks.length) throw new UnsupportedDocumentError("This file is empty.");
  return { blocks, pageCount: null, warnings: [] };
}
