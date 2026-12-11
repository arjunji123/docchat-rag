import path from "node:path";
import { parseDocx } from "./docx.js";
import { parsePdf } from "./pdf.js";
import { parseText } from "./text.js";
import type { ParsedDocument } from "./types.js";
import { UnsupportedDocumentError } from "./types.js";

export type DocKind = "pdf" | "docx" | "text";

export const SUPPORTED_EXTENSIONS = [".pdf", ".docx", ".txt", ".md", ".csv"];

/** Decides the real file type from content, not from the client-supplied MIME type. */
export function detectKind(name: string, data: Buffer): { kind: DocKind; mime: string; ext: string } {
  const ext = path.extname(name).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(ext))
    throw new UnsupportedDocumentError(`Unsupported file type "${ext || "unknown"}". Supported: PDF, DOCX, TXT, MD, CSV.`);
  const head = data.subarray(0, 8);
  if (ext === ".pdf") {
    if (!data.subarray(0, 1024).toString("latin1").includes("%PDF-"))
      throw new UnsupportedDocumentError("This file has a .pdf extension but is not a PDF.");
    return { kind: "pdf", mime: "application/pdf", ext };
  }
  if (ext === ".docx") {
    if (!(head[0] === 0x50 && head[1] === 0x4b))
      throw new UnsupportedDocumentError("This file has a .docx extension but is not a Word document.");
    return { kind: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext };
  }
  if (data.subarray(0, 4096).includes(0))
    throw new UnsupportedDocumentError("This looks like a binary file, not plain text.");
  return { kind: "text", mime: ext === ".csv" ? "text/csv" : ext === ".md" ? "text/markdown" : "text/plain", ext };
}

export async function parseDocument(kind: DocKind, data: Buffer, ext: string, maxPdfPages: number): Promise<ParsedDocument> {
  if (kind === "pdf") return parsePdf(data, maxPdfPages);
  if (kind === "docx") return parseDocx(data);
  return parseText(data, ext);
}

export { UnsupportedDocumentError };
