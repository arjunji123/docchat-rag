import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export const asyncH =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? "Invalid request", code: "invalid_request" });
    return;
  }
  if (typeof err === "object" && err && (err as { code?: string }).code === "LIMIT_FILE_SIZE") {
    res.status(413).json({ error: "File is too large", code: "file_too_large" });
    return;
  }
  const status = typeof err === "object" && err ? (err as { status?: unknown }).status : undefined;
  if (typeof status === "number" && status >= 400 && status < 500) {
    res.status(status).json({ error: "Invalid request", code: "invalid_request" }); // e.g. malformed JSON body
    return;
  }
  console.error("Unhandled error:", err instanceof Error ? err.stack : err);
  res.status(500).json({ error: "Something went wrong", code: "internal" });
}
