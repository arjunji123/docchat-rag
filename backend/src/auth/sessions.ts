import crypto from "node:crypto";
import type { Db } from "../db.js";
import { now } from "../db.js";

export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export function createSession(db: Db, userId: string): string {
  const token = crypto.randomBytes(32).toString("base64url");
  const t = now();
  db.prepare("INSERT INTO sessions (token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)").run(
    hash(token), userId, t, t + SESSION_TTL_MS,
  );
  return token;
}

export function resolveSession(db: Db, token: string): { userId: string; email: string } | null {
  const row = db
    .prepare(
      `SELECT u.id AS userId, u.email AS email, s.expires_at AS exp
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    )
    .get(hash(token)) as { userId: string; email: string; exp: number } | undefined;
  if (!row) return null;
  if (row.exp < now()) {
    destroySession(db, token);
    return null;
  }
  return { userId: row.userId, email: row.email };
}

export function destroySession(db: Db, token: string) {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash(token));
}
