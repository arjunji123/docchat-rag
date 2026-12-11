/**
 * Retrieval evaluation on the sample documents with the real embedding model (no LLM needed).
 * For each question it checks that the passage containing the expected text is among the top results.
 * Run: npx tsx scripts/eval-retrieval.ts
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";
import { IngestQueue } from "../src/documents/ingest.js";
import { beginUpload } from "../src/documents/repo.js";
import { relevant } from "../src/rag/answer.js";
import { LocalEmbedder } from "../src/rag/embeddings.js";
import { retrieve } from "../src/rag/retrieval.js";

const samples = path.resolve(import.meta.dirname, "../../samples");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "docchat-eval-"));
const config = loadConfig({ DATA_DIR: tmp } as NodeJS.ProcessEnv);
const db = openDb(":memory:");
const embedder = new LocalEmbedder("./data/models");
const queue = new IngestQueue(db, config, embedder);
const userId = crypto.randomUUID();
db.prepare("INSERT INTO users VALUES (?,?,?,?)").run(userId, "eval@example.com", "x", Date.now());

const files = ["handbook-v2/employee-handbook.pdf", "quarterly-report.pdf", "vendor-agreement.docx", "untrusted-notes.txt", "expenses.csv"];
for (const f of files) {
  const buffer = fs.readFileSync(path.join(samples, f));
  const name = path.basename(f);
  const ext = path.extname(f);
  const { doc } = beginUpload(db, config, { userId, name, mime: ext, buffer });
  queue.enqueue({ userId, docId: doc.id, version: doc.version, name, filePath: (db.prepare("SELECT file_path FROM documents WHERE id=?").get(doc.id) as { file_path: string }).file_path });
}
await queue.idle();
for (const d of db.prepare("SELECT name,status,error,page_count,chunk_count,warnings_json FROM documents").all() as Record<string, unknown>[]) console.log(d);

const cases: { q: string; expect: string }[] = [
  { q: "How many days of annual leave do employees get?", expect: "25 days" },
  { q: "How much notice must I give to resign?", expect: "one month" },
  { q: "Can I work from home?", expect: "Remote work is permitted" },
  { q: "What was Europe revenue in Q3 of section 2?", expect: "Europe" },
  { q: "What dividend did the board approve?", expect: "$0.42" },
  { q: "How many employees did the company have at year end?", expect: "1,284" },
  { q: "How long do I have to pay an invoice?", expect: "45 days" },
  { q: "What is the monthly fee for the Professional tier?", expect: "$3,400" },
  { q: "How can the agreement be terminated?", expect: "sixty (60) days" },
  { q: "What is the supplier's liability cap?", expect: "twelve months" },
  { q: "When was the Falcon launch date moved to?", expect: "3 June" },
  { q: "How much did the Training expense cost?", expect: "2,500.00" },
  { q: "What is the interest on late payments?", expect: "1.5%" },
];
const unrelated = ["Who won the football world cup in 2018?", "What is the capital of France?", "How do I bake sourdough bread?"];

let hit1 = 0, hit3 = 0;
for (const c of cases) {
  const res = await retrieve(db, embedder, userId, c.q, { limit: 8 });
  const rank = res.findIndex((r) => r.text.includes(c.expect));
  if (rank === 0) hit1++;
  if (rank >= 0 && rank < 3) hit3++;
  console.log(rank < 0 ? "MISS" : `rank ${rank + 1}`, "|", c.q, "|", res[0]?.documentName, `p${res[0]?.pageStart ?? "-"}`, res[0]?.cosine.toFixed(2));
}
console.log(`\nhit@1 ${hit1}/${cases.length}, hit@3 ${hit3}/${cases.length}`);
for (const q of unrelated) {
  const res = await retrieve(db, embedder, userId, q, { limit: 8 });
  console.log(`unrelated passes gate: ${relevant(q, res).length > 0 ? "YES (model must abstain)" : "no"} |`, q);
}
fs.rmSync(tmp, { recursive: true, force: true });
