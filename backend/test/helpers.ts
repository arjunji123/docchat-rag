import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";
import { IngestQueue } from "../src/documents/ingest.js";
import type { Embedder } from "../src/rag/embeddings.js";

/** Deterministic bag-of-words embedder: similar words give similar vectors, no model download. */
export class FakeEmbedder implements Embedder {
  readonly dim = 256;
  private vec(text: string) {
    const v = new Float32Array(this.dim);
    for (const w of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
      let h = 2166136261;
      for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619);
      v[(h >>> 0) % this.dim]! += 1;
    }
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  }
  async embedDocuments(t: string[]) { return t.map((x) => this.vec(x)); }
  async embedQuery(t: string) { return this.vec(t); }
}

export function makeTestApp(extra: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docchat-test-"));
  const config = loadConfig({ DATA_DIR: dir } as NodeJS.ProcessEnv);
  const db = openDb(":memory:");
  const embedder = new FakeEmbedder();
  const queue = new IngestQueue(db, config, embedder);
  const app = createApp({ db, config, queue, embedder, getLlm: () => { throw new Error("no llm in this test"); }, ...extra } as Parameters<typeof createApp>[0]);
  return { app, db, config, dir, queue, embedder, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

export async function signup(app: ReturnType<typeof createApp>, email: string, password = "correct horse battery") {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/signup").send({ email, password });
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}
