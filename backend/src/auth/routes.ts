import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Config } from "../config.js";
import type { Db } from "../db.js";
import { now } from "../db.js";
import { asyncH, HttpError } from "../http/errors.js";
import { purgeUserData } from "../documents/repo.js";
import { COOKIE, requireUser, uid } from "./middleware.js";
import { SESSION_TTL_MS, createSession, destroySession } from "./sessions.js";

const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  // bcrypt only uses the first 72 bytes, so cap there rather than silently truncating.
  password: z.string().min(10, "Password must be at least 10 characters").max(72, "Password must be at most 72 characters"),
});

// Compared against when the email is unknown so response time does not reveal account existence.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

export function authRouter(db: Db, config: Config) {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again later.", code: "rate_limited" },
  });

  const setCookie = (res: import("express").Response, token: string) =>
    res.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: config.cookieSecure,
      maxAge: SESSION_TTL_MS,
      path: "/",
    });

  r.post(
    "/signup",
    limiter,
    asyncH(async (req, res) => {
      const { email, password } = credentials.parse(req.body);
      const hash = await bcrypt.hash(password, 12);
      const id = crypto.randomUUID();
      try {
        db.prepare("INSERT INTO users (id,email,password_hash,created_at) VALUES (?,?,?,?)").run(id, email, hash, now());
      } catch (e) {
        if ((e as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE")
          throw new HttpError(409, "An account with this email already exists", "email_taken");
        throw e;
      }
      setCookie(res, createSession(db, id));
      res.status(201).json({ user: { id, email } });
    }),
  );

  r.post(
    "/login",
    limiter,
    asyncH(async (req, res) => {
      const { email, password } = credentials.parse(req.body);
      const row = db.prepare("SELECT id, password_hash FROM users WHERE email = ?").get(email) as
        | { id: string; password_hash: string }
        | undefined;
      const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
      if (!row || !ok) throw new HttpError(401, "Incorrect email or password", "bad_credentials");
      setCookie(res, createSession(db, row.id));
      res.json({ user: { id: row.id, email } });
    }),
  );

  r.post("/logout", (req, res) => {
    const token = req.cookies?.[COOKIE];
    if (typeof token === "string") destroySession(db, token);
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  r.get("/me", requireUser(db), (req, res) => {
    res.json({ user: { id: req.user!.userId, email: req.user!.email } });
  });

  // Permanently deletes the account and everything it owns.
  r.post(
    "/delete-account",
    requireUser(db),
    limiter,
    asyncH(async (req, res) => {
      const { password } = z.object({ password: z.string() }).parse(req.body);
      const userId = uid(req);
      const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(userId) as { password_hash: string };
      if (!(await bcrypt.compare(password, row.password_hash)))
        throw new HttpError(401, "Incorrect password", "bad_credentials");
      purgeUserData(db, config, userId);
      res.clearCookie(COOKIE, { path: "/" });
      res.json({ ok: true });
    }),
  );

  return r;
}
