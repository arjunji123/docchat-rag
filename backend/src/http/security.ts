import type { NextFunction, Request, Response } from "express";
import type { Config } from "../config.js";
import { HttpError } from "./errors.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence in depth on top of SameSite=Lax cookies: state-changing requests that carry an
 * Origin header must come from the app's own origin (configured origin or the host that served the page).
 */
export function originCheck(config: Config) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (SAFE.has(req.method)) return next();
    const origin = req.get("origin");
    if (!origin) return next(); // non-browser clients; cookies are SameSite=Lax anyway
    let host: string;
    try {
      host = new URL(origin).host;
    } catch {
      return next(new HttpError(403, "Bad origin", "bad_origin"));
    }
    const allowed = new Set<string>([new URL(config.appOrigin).host]);
    const fwd = req.get("x-forwarded-host");
    if (fwd) allowed.add(fwd.split(",")[0]!.trim());
    const h = req.get("host");
    if (h) allowed.add(h);
    if (!allowed.has(host)) return next(new HttpError(403, "Cross-origin request blocked", "bad_origin"));
    next();
  };
}
