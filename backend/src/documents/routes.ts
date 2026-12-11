import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import type { Config } from "../config.js";
import type { Db } from "../db.js";
import { requireUser, uid } from "../auth/middleware.js";
import { HttpError } from "../http/errors.js";
import type { IngestQueue } from "./ingest.js";
import { detectKind, UnsupportedDocumentError } from "./parsers/index.js";
import { beginUpload, deleteDocument, getDocument, getDocumentFile, listDocuments, listVersions } from "./repo.js";

/** multer decodes filenames as latin1; recover UTF-8 and strip anything path-like or invisible. */
export function cleanFilename(raw: string): string {
  const utf8 = Buffer.from(raw, "latin1").toString("utf8");
  const base = path.basename(utf8.replace(/\\/g, "/"));
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, "").trim();
  return (cleaned || "document").slice(0, 200);
}

export function documentsRouter(db: Db, config: Config, queue: IngestQueue) {
  const r = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes, files: 10 },
  });
  const uploadLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many uploads. Try again later.", code: "rate_limited" },
  });

  r.use(requireUser(db));

  r.get("/", (req, res) => {
    res.json({ documents: listDocuments(db, uid(req)) });
  });

  r.post("/", uploadLimiter, upload.array("files", 10), (req, res) => {
    const userId = uid(req);
    const files = (req.files ?? []) as Express.Multer.File[];
    if (!files.length) throw new HttpError(400, "No file received", "no_file");

    const results = files.map((f) => {
      const name = cleanFilename(f.originalname);
      try {
        if (!f.size) throw new UnsupportedDocumentError("This file is empty.");
        const { mime } = detectKind(name, f.buffer);
        const out = beginUpload(db, config, { userId, name, mime, buffer: f.buffer });
        if (out.outcome !== "unchanged")
          queue.enqueue({ userId, docId: out.doc.id, version: out.doc.version, name: out.doc.name, filePath: filePathOf(db, userId, out.doc.id) });
        return { name, ok: true as const, outcome: out.outcome, previousVersion: out.previousVersion, document: out.doc };
      } catch (e) {
        if (e instanceof UnsupportedDocumentError || (e instanceof HttpError && e.status < 500))
          return { name, ok: false as const, error: e.message };
        throw e;
      }
    });
    res.status(results.some((x) => x.ok) ? 202 : 422).json({ results });
  });

  r.get("/:id", (req, res) => {
    const userId = uid(req);
    const doc = getDocument(db, userId, String(req.params.id));
    if (!doc) throw new HttpError(404, "Document not found", "not_found");
    res.json({ document: doc, versions: listVersions(db, userId, doc.id) });
  });

  r.get("/:id/file", (req, res) => {
    const f = getDocumentFile(db, uid(req), String(req.params.id));
    if (!f || !fs.existsSync(f.path)) throw new HttpError(404, "Document not found", "not_found");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "sandbox");
    res.download(f.path, f.name);
  });

  r.delete("/:id", (req, res) => {
    if (!deleteDocument(db, config, uid(req), String(req.params.id))) throw new HttpError(404, "Document not found", "not_found");
    res.json({ ok: true });
  });

  return r;
}

function filePathOf(db: Db, userId: string, id: string): string {
  return (db.prepare("SELECT file_path FROM documents WHERE id = ? AND user_id = ?").get(id, userId) as { file_path: string }).file_path;
}
