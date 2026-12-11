import fs from "node:fs";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";

const config = loadConfig();
fs.mkdirSync(config.filesDir, { recursive: true });
const db = openDb(config.dbPath);
const app = createApp({ db, config });

app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}`);
  if (!config.anthropicApiKey) console.warn("ANTHROPIC_API_KEY is not set: uploads work, chat answers are disabled.");
});
