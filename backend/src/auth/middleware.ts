import type { NextFunction, Request, Response } from "express";
import type { Db } from "../db.js";
import { HttpError } from "../http/errors.js";
import { resolveSession } from "./sessions.js";

export const COOKIE = "sid";

declare module "express-serve-static-core" {
  interface Request {
    user?: { userId: string; email: string };
  }
}

export function requireUser(db: Db) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[COOKIE];
    const user = typeof token === "string" ? resolveSession(db, token) : null;
    if (!user) return next(new HttpError(401, "Please sign in", "unauthenticated"));
    req.user = user;
    next();
  };
}

/** Handlers behind requireUser use this so the user id is always a concrete string. */
export function uid(req: Request): string {
  if (!req.user) throw new HttpError(401, "Please sign in", "unauthenticated");
  return req.user.userId;
}
