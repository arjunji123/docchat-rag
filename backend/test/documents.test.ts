import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { makeTestApp, signup } from "./helpers.js";

const txt = (s: string) => Buffer.from(s);

async function upload(agent: Awaited<ReturnType<typeof signup>>, name: string, body: string) {
  return agent.post("/api/documents").attach("files", txt(body), name);
}

describe("documents", () => {
  it("uploads, processes in the background and lists the document", async () => {
    const t = makeTestApp();
    const a = await signup(t.app, "a@example.com");
    const res = await upload(a, "policy.txt", "# Leave\n\nEmployees get 25 days of paid leave per year.");
    expect(res.status).toBe(202);
    expect(res.body.results[0].outcome).toBe("created");
    await t.queue.idle();
    const list = await a.get("/api/documents");
    expect(list.body.documents).toHaveLength(1);
    expect(list.body.documents[0]).toMatchObject({ name: "policy.txt", status: "ready", version: 1 });
    expect(list.body.documents[0].chunkCount).toBeGreaterThan(0);
    t.cleanup();
  });

  it("never exposes one user's documents to another", async () => {
    const t = makeTestApp();
    const a = await signup(t.app, "a@example.com");
    const b = await signup(t.app, "b@example.com");
    const res = await upload(a, "secret.txt", "The merger price is 42 million.");
    const id = res.body.results[0].document.id;
    await t.queue.idle();
    expect((await b.get("/api/documents")).body.documents).toEqual([]);
    expect((await b.get(`/api/documents/${id}`)).status).toBe(404);
    expect((await b.get(`/api/documents/${id}/file`)).status).toBe(404);
    expect((await b.delete(`/api/documents/${id}`)).status).toBe(404);
    // B uploading the same filename creates B's own document, not a version of A's.
    const bRes = await upload(b, "secret.txt", "Different content entirely.");
    expect(bRes.body.results[0].outcome).toBe("created");
    await t.queue.idle();
    expect((await a.get(`/api/documents/${id}`)).body.document.version).toBe(1);
    t.cleanup();
  });

  it("requires authentication", async () => {
    const t = makeTestApp();
    const request = (await import("supertest")).default;
    expect((await request(t.app).get("/api/documents")).status).toBe(401);
    expect((await request(t.app).post("/api/documents").attach("files", txt("x"), "a.txt")).status).toBe(401);
    t.cleanup();
  });

  it("replaces a document with a new version and removes the old text immediately", async () => {
    const t = makeTestApp();
    const a = await signup(t.app, "a@example.com");
    await upload(a, "Pricing.txt", "The monthly price is 10 dollars.");
    await t.queue.idle();
    const again = await upload(a, "pricing.TXT", "The monthly price is 10 dollars.");
    expect(again.body.results[0].outcome).toBe("unchanged");

    const v2 = await upload(a, "pricing.txt", "The monthly price is 15 dollars.");
    expect(v2.body.results[0]).toMatchObject({ outcome: "replaced", previousVersion: 1 });
    // Before processing even finishes, no chunk from v1 may remain.
    const during = t.db.prepare("SELECT text FROM chunks").all() as { text: string }[];
    expect(during.some((c) => c.text.includes("10 dollars"))).toBe(false);
    await t.queue.idle();
    const docs = (await a.get("/api/documents")).body.documents;
    expect(docs).toHaveLength(1);
    expect(docs[0].version).toBe(2);
    const after = t.db.prepare("SELECT text FROM chunks").all() as { text: string }[];
    expect(after.map((c) => c.text).join(" ")).toContain("15 dollars");
    expect(after.map((c) => c.text).join(" ")).not.toContain("10 dollars");
    expect(t.db.prepare("SELECT text FROM chunks_fts WHERE chunks_fts MATCH '\"10 dollars\"'").all()).toHaveLength(0);
    t.cleanup();
  });

  it("deletes everything derived from a document, including chat citations and the stored file", async () => {
    const t = makeTestApp();
    const a = await signup(t.app, "a@example.com");
    const res = await upload(a, "contract.txt", "Payment is due within 45 days.");
    const doc = res.body.results[0].document;
    await t.queue.idle();
    const file = t.db.prepare("SELECT file_path FROM documents WHERE id = ?").get(doc.id) as { file_path: string };
    expect(fs.existsSync(file.file_path)).toBe(true);

    const user = t.db.prepare("SELECT id FROM users").get() as { id: string };
    t.db.prepare("INSERT INTO conversations VALUES ('c1', ?, 'T', 1, 1)").run(user.id);
    t.db.prepare("INSERT INTO messages (id,conversation_id,user_id,role,content,outcome,citations_json,created_at) VALUES ('m1','c1',?, 'assistant','Due in 45 days.','answered', ?, 1)")
      .run(user.id, JSON.stringify([{ documentId: doc.id, quote: "Payment is due within 45 days." }]));

    expect((await a.delete(`/api/documents/${doc.id}`)).status).toBe(200);
    expect(fs.existsSync(file.file_path)).toBe(false);
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM chunks").get()).toEqual({ n: 0 });
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM documents").get()).toEqual({ n: 0 });
    const m = t.db.prepare("SELECT content, outcome, citations_json FROM messages WHERE id='m1'").get() as Record<string, string>;
    expect(m.content).not.toContain("45");
    expect(m.outcome).toBe("removed");
    expect(m.citations_json).toBe("[]");
    t.cleanup();
  });

  it("rejects unsupported and disguised files with a clear message", async () => {
    const t = makeTestApp();
    const a = await signup(t.app, "a@example.com");
    const exe = await upload(a, "run.exe", "MZ....");
    expect(exe.status).toBe(422);
    expect(exe.body.results[0].error).toMatch(/Unsupported/);
    const fake = await upload(a, "fake.pdf", "this is not a pdf");
    expect(fake.status).toBe(422);
    expect(fake.body.results[0].error).toMatch(/not a PDF/);
    t.cleanup();
  });

  it("marks a document failed (and keeps nothing searchable) when processing fails", async () => {
    const t = makeTestApp();
    const a = await signup(t.app, "a@example.com");
    const pdfHeaderOnly = Buffer.from("%PDF-1.4\nnot really a pdf");
    await a.post("/api/documents").attach("files", pdfHeaderOnly, "broken.pdf");
    await t.queue.idle();
    const d = (await a.get("/api/documents")).body.documents[0];
    expect(d.status).toBe("failed");
    expect(d.error).toBeTruthy();
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM chunks").get()).toEqual({ n: 0 });
    t.cleanup();
  });

  it("deleting the account removes all of the user's data", async () => {
    const t = makeTestApp();
    const a = await signup(t.app, "a@example.com");
    const b = await signup(t.app, "b@example.com");
    await upload(a, "a.txt", "alpha content here");
    await upload(b, "b.txt", "bravo content here");
    await t.queue.idle();
    expect((await a.post("/api/auth/delete-account").send({ password: "wrong password!!" })).status).toBe(401);
    expect((await a.post("/api/auth/delete-account").send({ password: "correct horse battery" })).status).toBe(200);
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 1 });
    expect((t.db.prepare("SELECT text FROM chunks").all() as { text: string }[]).map((c) => c.text)).toEqual(["bravo content here"]);
    t.cleanup();
  });

  it("survives replace and delete while processing is still running", async () => {
    const t = makeTestApp();
    const a = await signup(t.app, "a@example.com");
    await upload(a, "race.txt", "first version about apples");
    await upload(a, "race.txt", "second version about oranges"); // v1 is still queued
    await upload(a, "gone.txt", "short lived document");
    const gone = (await a.get("/api/documents")).body.documents.find((d: { name: string }) => d.name === "gone.txt");
    await a.delete(`/api/documents/${gone.id}`); // deleted while queued
    await t.queue.idle();
    const docs = (await a.get("/api/documents")).body.documents;
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ name: "race.txt", version: 2, status: "ready" });
    const texts = (t.db.prepare("SELECT text FROM chunks").all() as { text: string }[]).map((c) => c.text).join(" ");
    expect(texts).toContain("oranges");
    expect(texts).not.toContain("apples");
    expect(texts).not.toContain("short lived");
    t.cleanup();
  });

  it("answers malformed JSON with 400, not 500", async () => {
    const t = makeTestApp();
    const request = (await import("supertest")).default;
    const res = await request(t.app).post("/api/auth/login").set("Content-Type", "application/json").send("{bad json");
    expect(res.status).toBe(400);
    t.cleanup();
  });
});
