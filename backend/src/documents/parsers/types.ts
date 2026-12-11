/** A structural unit extracted from a document, in reading order. */
export type Block =
  | { kind: "heading"; text: string; page: number | null }
  | { kind: "para"; text: string; page: number | null }
  | { kind: "table"; rows: string[][]; page: number | null };

export interface ParsedDocument {
  blocks: Block[];
  pageCount: number | null;
  warnings: string[];
}

export class UnsupportedDocumentError extends Error {}
