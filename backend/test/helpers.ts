import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";

export function makeTestApp(extra: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docchat-test-"));
  const config = loadConfig({ DATA_DIR: dir } as NodeJS.ProcessEnv);
  const db = openDb(":memory:");
  const app = createApp({ db, config, ...extra } as Parameters<typeof createApp>[0]);
  return { app, db, config, dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

export async function signup(app: ReturnType<typeof createApp>, email: string, password = "correct horse battery") {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/signup").send({ email, password });
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}
