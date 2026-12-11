import fs from "node:fs";
import type { Config } from "../config.js";
import type { Db } from "../db.js";
import type { Embedder } from "../rag/embeddings.js";
import { chunkBlocks } from "./chunker.js";
import { scanForInjection } from "./injection.js";
import { detectKind, parseDocument, UnsupportedDocumentError } from "./parsers/index.js";
import { completeIngest, failIngest, type NewChunk } from "./repo.js";
import { tableToMarkdown } from "./chunker.js";

export interface IngestJob {
  userId: string;
  docId: string;
  version: number;
  name: string;
  filePath: string;
}

const MAX_CHUNKS = 3500;
const PARSE_TIMEOUT_MS = 3 * 60 * 1000;

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new UnsupportedDocumentError(message)), ms);
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

/** Text that is embedded gives the model context (document and section) without altering the stored quote text. */
export const embeddingInput = (docName: string, section: string | null, text: string) =>
  `${docName}${section ? ` > ${section}` : ""}\n${text}`;

export async function runIngest(db: Db, config: Config, embedder: Embedder, job: IngestJob): Promise<void> {
  try {
    const buffer = fs.readFileSync(job.filePath);
    const { kind, ext } = detectKind(job.name, buffer);
    const parsed = await withTimeout(
      parseDocument(kind, buffer, ext, config.maxPdfPages),
      PARSE_TIMEOUT_MS,
      "This document took too long to read and was stopped.",
    );
    const raw = chunkBlocks(parsed.blocks);
    if (!raw.length) throw new UnsupportedDocumentError("No readable text found in this document.");
    if (raw.length > MAX_CHUNKS) throw new UnsupportedDocumentError("This document is too large to index.");

    const warnings = [
      ...parsed.warnings,
      ...scanForInjection(parsed.blocks.map((b) => (b.kind === "table" ? tableToMarkdown(b.rows) : b.text))),
    ];
    const vectors = await embedder.embedDocuments(raw.map((c) => embeddingInput(job.name, c.section, c.text)));
    const chunks: NewChunk[] = raw.map((c, i) => ({ ...c, embedding: vectors[i]! }));
    completeIngest(db, job.userId, job.docId, job.version, { chunks, pageCount: parsed.pageCount, warnings });
  } catch (e) {
    const message =
      e instanceof UnsupportedDocumentError
        ? e.message
        : "Processing failed. Please try again, or upload a different copy of the file.";
    if (!(e instanceof UnsupportedDocumentError)) console.error("Ingest failed:", e);
    failIngest(db, job.userId, job.docId, job.version, message);
  }
}

/** Runs ingestion jobs one at a time so large uploads do not starve the API process. */
export class IngestQueue {
  private tail: Promise<void> = Promise.resolve();
  private pending = 0;

  constructor(private db: Db, private config: Config, private embedder: Embedder) {}

  enqueue(job: IngestJob): void {
    this.pending++;
    this.tail = this.tail.then(() => runIngest(this.db, this.config, this.embedder, job)).finally(() => { this.pending--; });
  }

  /** Resolves when everything queued so far has finished (used by tests). */
  idle(): Promise<void> {
    return this.tail;
  }

  /** Jobs interrupted by a restart are re-run from the stored original file. */
  resumeInterrupted(): number {
    const rows = this.db
      .prepare("SELECT id, user_id, version, name, file_path FROM documents WHERE status = 'processing'")
      .all() as { id: string; user_id: string; version: number; name: string; file_path: string }[];
    for (const r of rows) this.enqueue({ userId: r.user_id, docId: r.id, version: r.version, name: r.name, filePath: r.file_path });
    return rows.length;
  }
}
