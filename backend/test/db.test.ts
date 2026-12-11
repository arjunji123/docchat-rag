import { describe, it, expect } from "vitest";
import { openDb } from "../src/db.js";

describe("db", () => {
  it("migrates and supports FTS5 external content with delete trigger", () => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO users VALUES ('u','a@b.c','x',1)").run();
    db.prepare(
      "INSERT INTO documents (id,user_id,name,name_key,mime,status,size_bytes,content_hash,file_path,created_at,updated_at) VALUES ('d','u','n','n','text/plain','ready',1,'h','p',1,1)",
    ).run();
    db.prepare(
      "INSERT INTO chunks (document_id,user_id,ord,text,embedding) VALUES ('d','u',0,'termination notice period','')",
    ).run();
    const hit = db.prepare("SELECT rowid FROM chunks_fts WHERE chunks_fts MATCH 'termination'").all();
    expect(hit).toHaveLength(1);
    db.prepare("DELETE FROM chunks").run();
    expect(db.prepare("SELECT rowid FROM chunks_fts WHERE chunks_fts MATCH 'termination'").all()).toHaveLength(0);
  });
});
