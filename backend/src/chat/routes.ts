import crypto from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { requireUser, uid } from "../auth/middleware.js";
import type { Db } from "../db.js";
import { now } from "../db.js";
import { asyncH, HttpError } from "../http/errors.js";
import { answerQuestion } from "../rag/answer.js";
import type { Embedder } from "../rag/embeddings.js";
import { LlmUnavailableError, type Llm } from "../rag/llm.js";

interface MessageRow {
  id: string; role: "user" | "assistant"; content: string; outcome: string | null;
  citations_json: string; meta_json: string; created_at: number;
}

const toMessage = (m: MessageRow) => ({
  id: m.id, role: m.role, content: m.content, outcome: m.outcome,
  citations: JSON.parse(m.citations_json) as unknown[], meta: JSON.parse(m.meta_json) as Record<string, unknown>,
  createdAt: m.created_at,
});

const body = z.object({
  content: z.string().trim().min(1, "Type a question").max(2000, "Questions are limited to 2000 characters"),
  documentIds: z.array(z.string().uuid()).max(200).optional(),
});

export function chatRouter(db: Db, embedder: Embedder, getLlm: () => Llm) {
  const r = Router();
  r.use(requireUser(db));

  const limiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `u:${req.user?.userId ?? "anon"}`,
    validate: { keyGeneratorIpFallback: false },
    message: { error: "You are asking questions too quickly. Wait a moment.", code: "rate_limited" },
  });

  const ownConversation = (userId: string, id: string) => {
    const c = db.prepare("SELECT id, title FROM conversations WHERE id = ? AND user_id = ?").get(id, userId) as { id: string; title: string } | undefined;
    if (!c) throw new HttpError(404, "Conversation not found", "not_found");
    return c;
  };

  r.get("/", (req, res) => {
    const rows = db
      .prepare("SELECT id, title, created_at AS createdAt, updated_at AS updatedAt FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200")
      .all(uid(req));
    res.json({ conversations: rows });
  });

  r.post("/", (req, res) => {
    const id = crypto.randomUUID();
    const t = now();
    db.prepare("INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)").run(id, uid(req), "New chat", t, t);
    res.status(201).json({ conversation: { id, title: "New chat", createdAt: t, updatedAt: t } });
  });

  r.get("/:id", (req, res) => {
    const userId = uid(req);
    const c = ownConversation(userId, String(req.params.id));
    const rows = db
      .prepare("SELECT id, role, content, outcome, citations_json, meta_json, created_at FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at, rowid")
      .all(c.id, userId) as MessageRow[];
    res.json({ conversation: c, messages: rows.map(toMessage) });
  });

  r.delete("/:id", (req, res) => {
    const userId = uid(req);
    ownConversation(userId, String(req.params.id));
    db.prepare("DELETE FROM conversations WHERE id = ? AND user_id = ?").run(String(req.params.id), userId);
    res.json({ ok: true });
  });

  r.post(
    "/:id/messages",
    limiter,
    asyncH(async (req, res) => {
      const userId = uid(req);
      const conv = ownConversation(userId, String(req.params.id));
      const { content, documentIds } = body.parse(req.body);

      let scope: string[] | undefined;
      if (documentIds?.length) {
        const owned = db
          .prepare(`SELECT id FROM documents WHERE user_id = ? AND id IN (${documentIds.map(() => "?").join(",")})`)
          .all(userId, ...documentIds) as { id: string }[];
        if (owned.length !== new Set(documentIds).size) throw new HttpError(400, "One or more selected documents were not found", "bad_scope");
        scope = owned.map((o) => o.id);
      }

      let llm: Llm;
      try {
        llm = getLlm();
      } catch (e) {
        if (e instanceof LlmUnavailableError) throw new HttpError(503, "Chat is not configured on this server (missing API key).", "llm_unavailable");
        throw e;
      }

      const history = (
        db
          .prepare("SELECT role, content FROM messages WHERE conversation_id = ? AND user_id = ? AND outcome IS NOT 'removed' ORDER BY created_at DESC, rowid DESC LIMIT 6")
          .all(conv.id, userId) as { role: "user" | "assistant"; content: string }[]
      ).reverse();

      let result;
      try {
        result = await answerQuestion({ db, embedder, llm }, { userId, question: content, history, documentIds: scope });
      } catch (e) {
        console.error("Answer pipeline failed:", e);
        throw new HttpError(502, "The AI service could not answer right now. Please try again.", "llm_error");
      }

      const t = now();
      const userMsgId = crypto.randomUUID();
      const asstMsgId = crypto.randomUUID();
      db.transaction(() => {
        // Re-check ownership of the conversation inside the transaction (it may have been deleted meanwhile).
        if (!db.prepare("SELECT 1 FROM conversations WHERE id = ? AND user_id = ?").get(conv.id, userId))
          throw new HttpError(404, "Conversation not found", "not_found");
        db.prepare("INSERT INTO messages (id,conversation_id,user_id,role,content,created_at) VALUES (?,?,?,?,?,?)").run(userMsgId, conv.id, userId, "user", content, t);
        db.prepare("INSERT INTO messages (id,conversation_id,user_id,role,content,outcome,citations_json,meta_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
          .run(asstMsgId, conv.id, userId, "assistant", result.content, result.outcome, JSON.stringify(result.citations), JSON.stringify(result.meta), t + 1);
        const title = conv.title === "New chat" ? content.slice(0, 60) : conv.title;
        db.prepare("UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(title, t + 1, conv.id, userId);
      })();

      res.json({
        userMessage: { id: userMsgId, role: "user", content, outcome: null, citations: [], meta: {}, createdAt: t },
        assistantMessage: { id: asstMsgId, role: "assistant", content: result.content, outcome: result.outcome, citations: result.citations, meta: result.meta, createdAt: t + 1 },
      });
    }),
  );

  return r;
}
