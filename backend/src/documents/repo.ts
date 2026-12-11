import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Config } from "../config.js";
import type { Db } from "../db.js";
import { now } from "../db.js";
import { HttpError } from "../http/errors.js";

export interface DocumentRow {
  id: string;
  name: string;
  mime: string;
  version: number;
  status: "processing" | "ready" | "failed";
  error: string | null;
  sizeBytes: number;
  pageCount: number | null;
  chunkCount: number;
  warnings: string[];
  createdAt: number;
  updatedAt: number;
}

export interface NewChunk {
  ord: number;
  pageStart: number | null;
  pageEnd: number | null;
  section: string | null;
  text: string;
  embedding: Float32Array;
}

interface RawDoc {
  id: string; name: string; mime: string; version: number; status: DocumentRow["status"];
  error: string | null; size_bytes: number; page_count: number | null; chunk_count: number;
  warnings_json: string; created_at: number; updated_at: number;
}

const toRow = (r: RawDoc): DocumentRow => ({
  id: r.id, name: r.name, mime: r.mime, version: r.version, status: r.status, error: r.error,
  sizeBytes: r.size_bytes, pageCount: r.page_count, chunkCount: r.chunk_count,
  warnings: JSON.parse(r.warnings_json) as string[], createdAt: r.created_at, updatedAt: r.updated_at,
});

const COLS = "id,name,mime,version,status,error,size_bytes,page_count,chunk_count,warnings_json,created_at,updated_at";

export const nameKey = (name: string) => name.normalize("NFC").trim().toLowerCase();

export function listDocuments(db: Db, userId: string): DocumentRow[] {
  return (db.prepare(`SELECT ${COLS} FROM documents WHERE user_id = ? ORDER BY updated_at DESC`).all(userId) as RawDoc[]).map(toRow);
}

export function getDocument(db: Db, userId: string, id: string): DocumentRow | null {
  const r = db.prepare(`SELECT ${COLS} FROM documents WHERE id = ? AND user_id = ?`).get(id, userId) as RawDoc | undefined;
  return r ? toRow(r) : null;
}

export function getDocumentFile(db: Db, userId: string, id: string): { path: string; name: string; mime: string } | null {
  const r = db.prepare("SELECT file_path, name, mime FROM documents WHERE id = ? AND user_id = ?").get(id, userId) as
    | { file_path: string; name: string; mime: string } | undefined;
  return r ? { path: r.file_path, name: r.name, mime: r.mime } : null;
}

export function listVersions(db: Db, userId: string, id: string) {
  return db
    .prepare(
      `SELECT v.version, v.size_bytes AS sizeBytes, v.uploaded_at AS uploadedAt
       FROM document_versions v JOIN documents d ON d.id = v.document_id
       WHERE d.id = ? AND d.user_id = ? ORDER BY v.version DESC`,
    )
    .all(id, userId);
}

export interface BeginUploadInput {
  userId: string;
  name: string;
  mime: string;
  buffer: Buffer;
}
export interface BeginUploadResult {
  doc: DocumentRow;
  outcome: "created" | "replaced" | "unchanged";
  previousVersion?: number;
}

const safeExt = (name: string) => (path.extname(name).toLowerCase().replace(/[^a-z0-9.]/g, "") || ".bin").slice(0, 8);

/**
 * Registers an upload. If a document with the same name exists it becomes a new version in place:
 * the previous version's chunks and file are removed in this same transaction, so no query can ever
 * retrieve text from a superseded version.
 */
export function beginUpload(db: Db, config: Config, input: BeginUploadInput): BeginUploadResult {
  const { userId, name, mime, buffer } = input;
  const key = nameKey(name);
  const hash = crypto.createHash("sha256").update(buffer).digest("hex");
  const t = now();

  const existing = db
    .prepare("SELECT id, version, status, content_hash, file_path FROM documents WHERE user_id = ? AND name_key = ?")
    .get(userId, key) as { id: string; version: number; status: string; content_hash: string; file_path: string } | undefined;

  if (existing && existing.status === "ready" && existing.content_hash === hash) {
    return { doc: getDocument(db, userId, existing.id)!, outcome: "unchanged" };
  }

  if (!existing) {
    const count = (db.prepare("SELECT COUNT(*) AS n FROM documents WHERE user_id = ?").get(userId) as { n: number }).n;
    if (count >= config.maxDocsPerUser)
      throw new HttpError(409, `Document limit reached (${config.maxDocsPerUser}). Delete some documents first.`, "doc_limit");
  }

  const id = existing?.id ?? crypto.randomUUID();
  const version = (existing?.version ?? 0) + 1;
  const dir = path.join(config.filesDir, userId, id);
  const filePath = path.join(dir, `v${version}${safeExt(name)}`);

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, buffer, { mode: 0o600 });

  db.transaction(() => {
    if (existing) {
      db.prepare("DELETE FROM chunks WHERE document_id = ?").run(id);
      db.prepare(
        `UPDATE documents SET name=?, mime=?, version=?, status='processing', error=NULL, size_bytes=?, page_count=NULL,
           chunk_count=0, content_hash=?, warnings_json='[]', file_path=?, updated_at=? WHERE id=? AND user_id=?`,
      ).run(name, mime, version, buffer.length, hash, filePath, t, id, userId);
    } else {
      db.prepare(
        `INSERT INTO documents (id,user_id,name,name_key,mime,version,status,size_bytes,content_hash,file_path,created_at,updated_at)
         VALUES (?,?,?,?,?,?, 'processing', ?,?,?,?,?)`,
      ).run(id, userId, name, key, mime, version, buffer.length, hash, filePath, t, t);
    }
    db.prepare("INSERT INTO document_versions (document_id,version,content_hash,size_bytes,uploaded_at) VALUES (?,?,?,?,?)")
      .run(id, version, hash, buffer.length, t);
  })();

  if (existing) removeFileQuietly(existing.file_path);

  return {
    doc: getDocument(db, userId, id)!,
    outcome: existing ? "replaced" : "created",
    previousVersion: existing?.version,
  };
}

/** Stores processed chunks, unless the document was deleted or superseded in the meantime. */
export function completeIngest(
  db: Db, userId: string, docId: string, version: number,
  data: { chunks: NewChunk[]; pageCount: number | null; warnings: string[] },
): boolean {
  return db.transaction(() => {
    const cur = db.prepare("SELECT version FROM documents WHERE id = ? AND user_id = ?").get(docId, userId) as { version: number } | undefined;
    if (!cur || cur.version !== version) return false;
    const ins = db.prepare(
      "INSERT INTO chunks (document_id,user_id,ord,page_start,page_end,section,text,embedding) VALUES (?,?,?,?,?,?,?,?)",
    );
    for (const c of data.chunks) {
      ins.run(docId, userId, c.ord, c.pageStart, c.pageEnd, c.section, c.text,
        Buffer.from(c.embedding.buffer, c.embedding.byteOffset, c.embedding.byteLength));
    }
    db.prepare(
      "UPDATE documents SET status='ready', error=NULL, page_count=?, chunk_count=?, warnings_json=?, updated_at=? WHERE id=? AND user_id=?",
    ).run(data.pageCount, data.chunks.length, JSON.stringify(data.warnings), now(), docId, userId);
    return true;
  })();
}

export function failIngest(db: Db, userId: string, docId: string, version: number, message: string) {
  db.prepare("UPDATE documents SET status='failed', error=?, updated_at=? WHERE id=? AND user_id=? AND version=?")
    .run(message, now(), docId, userId, version);
}

const REMOVED_TEXT = "This answer was removed because a document it was based on was deleted.";

/**
 * Permanently deletes a document: chunks (and their FTS entries), versions, the stored file, and any text
 * in chat history that was derived from it (answers and quoted passages).
 */
export function deleteDocument(db: Db, config: Config, userId: string, docId: string): boolean {
  const doc = db.prepare("SELECT id FROM documents WHERE id = ? AND user_id = ?").get(docId, userId);
  if (!doc) return false;
  db.transaction(() => {
    redactMessagesCiting(db, userId, docId);
    db.prepare("DELETE FROM documents WHERE id = ? AND user_id = ?").run(docId, userId); // cascades chunks + versions
  })();
  fs.rmSync(path.join(config.filesDir, userId, docId), { recursive: true, force: true });
  compact(db);
  return true;
}

function redactMessagesCiting(db: Db, userId: string, docId: string) {
  const ids = db
    .prepare(
      `SELECT DISTINCT m.id AS id FROM messages m, json_each(m.citations_json) j
       WHERE m.user_id = ? AND json_extract(j.value, '$.documentId') = ?`,
    )
    .all(userId, docId) as { id: string }[];
  const upd = db.prepare("UPDATE messages SET content = ?, outcome = 'removed', citations_json = '[]' WHERE id = ? AND user_id = ?");
  for (const { id } of ids) upd.run(REMOVED_TEXT, id, userId);
}

/** Deletes the user and every row and file they own. */
export function purgeUserData(db: Db, config: Config, userId: string) {
  db.transaction(() => {
    db.prepare("DELETE FROM users WHERE id = ?").run(userId); // cascades to everything owned
  })();
  fs.rmSync(path.join(config.filesDir, userId), { recursive: true, force: true });
  compact(db);
}

/** Folds the WAL into the main file so deleted content does not linger in -wal. */
function compact(db: Db) {
  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    /* in-memory databases have no WAL */
  }
}

function removeFileQuietly(p: string) {
  try {
    fs.rmSync(p, { force: true });
  } catch {
    /* best effort */
  }
}
