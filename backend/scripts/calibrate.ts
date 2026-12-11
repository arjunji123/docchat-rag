/**
 * Prints cosine similarities for related and unrelated query/passage pairs so the retrieval gate
 * (MIN_COSINE in src/rag/answer.ts) can be checked against the embedding model in use.
 * Run: npx tsx scripts/calibrate.ts
 */
import { LocalEmbedder } from "../src/rag/embeddings.js";

const passages = [
  "Either party may terminate this agreement by giving thirty (30) days written notice to the other party.",
  "Employees are entitled to 25 days of paid annual leave per calendar year, excluding public holidays.",
  "| Region | Q1 | Q2 | Q3 |\n| --- | --- | --- | --- |\n| Europe | 900 | 950 | 1,010 |\n| Asia Pacific | 700 | 820 | 990 |",
  "The warranty covers manufacturing defects for a period of 24 months from the date of purchase.",
  "Late payments accrue interest at 1.5% per month on the outstanding balance.",
];
const related: [string, number][] = [
  ["How much notice is needed to end the contract?", 0],
  ["how many vacation days do I get", 1],
  ["What was Europe's revenue in Q3?", 2],
  ["How long is the warranty?", 3],
  ["what happens if I pay late", 4],
];
const unrelated = ["Who won the football world cup in 2018?", "What is the capital of France?", "Write a poem about the sea", "How do I bake sourdough bread?", "What is the boiling point of water?"];

const e = new LocalEmbedder("./data/models");
const P = await e.embedDocuments(passages);
const dot = (a: Float32Array, b: Float32Array) => a.reduce((s, x, i) => s + x * b[i]!, 0);
console.log("RELATED (query -> its passage, best other passage)");
for (const [q, i] of related) {
  const v = await e.embedQuery(q);
  const sims = P.map((p) => dot(v, p));
  const others = sims.filter((_, j) => j !== i);
  console.log(sims[i]!.toFixed(3), Math.max(...others).toFixed(3), q);
}
console.log("UNRELATED (query -> best passage)");
for (const q of unrelated) {
  const v = await e.embedQuery(q);
  console.log(Math.max(...P.map((p) => dot(v, p))).toFixed(3), q);
}
