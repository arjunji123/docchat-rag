import request from "supertest";
import { describe, expect, it } from "vitest";
import { makeTestApp, signup } from "./helpers.js";

describe("auth", () => {
  it("signs up, reads session, logs out", async () => {
    const { app } = makeTestApp();
    const a = await signup(app, "Alice@example.com");
    const me = await a.get("/api/auth/me");
    expect(me.body.user.email).toBe("alice@example.com");
    await a.post("/api/auth/logout");
    expect((await a.get("/api/auth/me")).status).toBe(401);
  });

  it("rejects duplicate email and weak passwords", async () => {
    const { app } = makeTestApp();
    await signup(app, "a@example.com");
    const dup = await request(app).post("/api/auth/signup").send({ email: "a@example.com", password: "another long pass" });
    expect(dup.status).toBe(409);
    const weak = await request(app).post("/api/auth/signup").send({ email: "b@example.com", password: "short" });
    expect(weak.status).toBe(400);
  });

  it("rejects wrong password with the same message as unknown user", async () => {
    const { app } = makeTestApp();
    await signup(app, "a@example.com");
    const wrong = await request(app).post("/api/auth/login").send({ email: "a@example.com", password: "wrong password here" });
    const unknown = await request(app).post("/api/auth/login").send({ email: "nobody@example.com", password: "wrong password here" });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe(unknown.body.error);
  });

  it("stores only a hash of the session token and sets an httpOnly cookie", async () => {
    const { app, db } = makeTestApp();
    const res = await request(app).post("/api/auth/signup").send({ email: "a@example.com", password: "correct horse battery" });
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const token = /sid=([^;]+)/.exec(cookie)![1]!;
    const stored = db.prepare("SELECT token_hash FROM sessions").all() as { token_hash: string }[];
    expect(stored.some((s) => s.token_hash === token)).toBe(false);
  });

  it("blocks cross-origin state-changing requests", async () => {
    const { app } = makeTestApp();
    const res = await request(app).post("/api/auth/login").set("Origin", "https://evil.example")
      .send({ email: "a@example.com", password: "whatever long pass" });
    expect(res.status).toBe(403);
  });
});
