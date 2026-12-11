import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { authRouter } from "./auth/routes.js";
import { errorHandler } from "./http/errors.js";
import { originCheck } from "./http/security.js";
import { documentsRouter } from "./documents/routes.js";
import type { IngestQueue } from "./documents/ingest.js";

export interface AppDeps {
  db: Db;
  config: Config;
  queue: IngestQueue;
}

export function createApp(deps: AppDeps) {
  const { db, config, queue } = deps;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(originCheck(config));

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRouter(db, config));
  app.use("/api/documents", documentsRouter(db, config, queue));

  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
  app.use(errorHandler);
  return app;
}
