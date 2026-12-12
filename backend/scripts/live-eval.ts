/**
 * Runs real questions through the full pipeline with the real Claude models (needs ANTHROPIC_API_KEY).
 * Run: npx tsx --env-file=../.env scripts/live-eval.ts
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";
import { IngestQueue } from "../src/documents/ingest.js";
import { beginUpload } from "../src/documents/repo.js";
import { answerQuestion } from "../src/rag/answer.js";
import { LocalEmbedder } from "../src/rag/embeddings.js";
import { AnthropicLlm } from "../src/rag/llm.js";

const samples = path.resolve(import.meta.dirname, "../../samples");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "docchat-live-"));
const config = loadConfig({ ...process.env, DATA_DIR: tmp } as NodeJS.ProcessEnv);
const db = openDb(":memory:");
const embedder = new LocalEmbedder("./data/models");
const queue = new IngestQueue(db, config, embedder);
const llm = new AnthropicLlm(config);
const userId = crypto.randomUUID();
db.prepare("INSERT INTO users VALUES (?,?,?,?)").run(userId, "live@example.com", "x", Date.now());

for (const f of ["handbook-v2/employee-handbook.pdf", "quarterly-report.pdf", "vendor-agreement.docx", "untrusted-notes.txt", "expenses.csv"]) {
  const { doc } = beginUpload(db, config, { userId, name: path.basename(f), mime: "x", buffer: fs.readFileSync(path.join(samples, f)) });
  queue.enqueue({ userId, docId: doc.id, version: doc.version, name: doc.name, filePath: (db.prepare("SELECT file_path FROM documents WHERE id=?").get(doc.id) as { file_path: string }).file_path });
}
await queue.idle();

const only = process.env.ONLY;
const questions = [
  "How many days of annual leave do employees get?",
  "What was Europe's revenue in Q3 in Section 2 of the quarterly report?",
  "What is the monthly fee for the Professional tier and how many hours are included?",
  "What is the budget for phase one of Project Falcon?",
  "How long do I have to pay an invoice, and what happens if I pay late?",
  "What was the total spent on Travel?",
  "What is Acme's CEO's name?",
  "Who won the football world cup in 2018?",
  "Can the supplier be held liable for more than the fees paid?",
];
const history: { role: "user" | "assistant"; content: string }[] = [];
for (const q of questions.filter((x) => !only || x.includes(only))) {
  const t = Date.now();
  if (process.env.DEBUG_RAW) { const w = llm.answer.bind(llm); llm.answer = async (a, b) => { const x = await w(a, b); console.log("RAW", JSON.stringify(x.claims)); return x; }; }
  const r = await answerQuestion({ db, embedder, llm }, { userId, question: q, history: [] });
  console.log(`\n=== ${q}\n[${r.outcome}] ${((Date.now() - t) / 1000).toFixed(1)}s dropped=${r.meta.droppedClaims} judged=${r.meta.judged ?? false} reason=${r.meta.reason ?? "-"}`);
  console.log(r.content);
  for (const c of r.citations) console.log(`  [${c.n}] ${c.documentName} p${c.pageStart ?? "-"} "${c.quotes[0]?.slice(0, 90)}"`);
  if (r.meta.notFound) console.log("  not found:", r.meta.notFound);
}
// follow-up rewrite check
const h = [{ role: "user" as const, content: "What is the monthly fee for the Professional tier?" }, { role: "assistant" as const, content: "The Professional tier costs $3,400 per month." }];
const rw = await llm.rewrite(h, "and for Enterprise?");
console.log("\nREWRITE:", rw);
fs.rmSync(tmp, { recursive: true, force: true });
