import fs from "node:fs";
import path from "node:path";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";
import { IngestQueue } from "./documents/ingest.js";
import { ExtractiveLlm } from "./rag/extractive.js";
import { AnthropicLlm, type Llm } from "./rag/llm.js";
import { LocalEmbedder } from "./rag/embeddings.js";

const config = loadConfig();
fs.mkdirSync(config.filesDir, { recursive: true });
const db = openDb(config.dbPath);
const embedder = new LocalEmbedder(path.join(config.dataDir, "models"));
const queue = new IngestQueue(db, config, embedder);
const resumed = queue.resumeInterrupted();
if (resumed) console.log(`Resuming ${resumed} interrupted document(s)`);
let llm: Llm | null = null;
const getLlm = () => (llm ??= config.anthropicApiKey ? new AnthropicLlm(config) : new ExtractiveLlm());
const app = createApp({ db, config, queue, embedder, getLlm });

app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}`);
  if (!config.anthropicApiKey) console.warn("ANTHROPIC_API_KEY is not set: chat runs in extractive mode (verbatim passages, no generated answers).");
});
