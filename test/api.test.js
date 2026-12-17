import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import dns from "node:dns/promises";
import request from "supertest";
import { BASE_BODY, TEST_ENV, makeApp, stubModels } from "../test-support/helpers.js";

let ctx;
let store;

const fakeDownload = async (url, { outDir }) => {
  if (url.includes("fail")) throw new Error("ERROR: Unsupported URL: " + url);
  await fs.mkdir(outDir, { recursive: true });
  const file = path.join(outDir, "clip.mp4");
  await fs.writeFile(file, Buffer.from("00000018667479706d703432", "hex")); // "....ftypmp42"
  const size = (await fs.stat(file)).size;
  return {
    source: "yt-dlp",
    files: [{ path: file, name: "clip.mp4", size, ext: "mp4" }],
    meta: { title: "A test clip", uploader: "tester", site: "TikTok" },
  };
};

// This sandbox has no DNS; resolve every hostname to a public address, except "internal.test".
dns.lookup = async (host) => [{ address: host === "internal.test" ? "10.0.0.8" : "93.184.216.34", family: 4 }];

before(async () => {
  store = stubModels();
  ctx = await makeApp({ env: { REQUIRE_ACCOUNTS: "true" }, downloadFn: fakeDownload });
});
after(() => ctx.cleanup());

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForJob(agent, id) {
  for (let i = 0; i < 40; i++) {
    const res = await agent.get(`/api/downloads/${id}`);
    if (res.body.job && ["done", "failed"].includes(res.body.job.status)) return res.body.job;
    await wait(25);
  }
  throw new Error("job never finished");
}

test("site and admin trigger", async () => {
  const home = await request(ctx.app).get("/");
  assert.equal(home.status, 200);
  assert.match(home.text, /Keep the video/);
  assert.match(home.headers["content-security-policy"], /script-src 'self'/);
  assert.match(home.headers["content-security-policy"], /frame-ancestors 'none'/);

  const wrong = await request(ctx.app).get("/?clipsave=nope");
  assert.match(wrong.text, /Keep the video/);

  const admin = await request(ctx.app).get("/?clipsave=nutterx");
  assert.equal(admin.status, 200);
  assert.match(admin.text, /ClipSave admin/);
  assert.match(admin.headers["x-robots-tag"], /noindex/);
  assert.equal(admin.headers["cache-control"], "no-store");

  assert.equal((await request(ctx.app).get("/healthz")).body.ok, true);
});

test("countries endpoint", async () => {
  const res = await request(ctx.app).get("/api/countries");
  assert.equal(res.status, 200);
  assert.ok(res.body.countries.find((c) => c.code === "KE" && c.dial === "254"));
});

test("register: field errors, then success sets a session cookie", async () => {
  const bad = await request(ctx.app).post("/api/auth/register").send({ ...BASE_BODY, confirmPassword: "different1", acceptTerms: false });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields.confirmPassword);
  assert.ok(bad.body.fields.acceptTerms);

  const agent = request.agent(ctx.app);
  const ok = await agent.post("/api/auth/register").send(BASE_BODY);
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.email, "jane@example.com");
  assert.equal(ok.body.user.phone, "+254712345678");
  assert.ok(!JSON.stringify(ok.body).includes("passwordHash"));
  assert.match(ok.headers["set-cookie"][0], /cs_session=.*HttpOnly.*SameSite=Lax/i);

  // password is stored hashed, never plain
  assert.match(store.users[0].passwordHash, /^\$2[aby]\$12\$/);

  const me = await agent.get("/api/auth/me");
  assert.equal(me.body.user.email, "jane@example.com");

  const dupEmail = await request(ctx.app).post("/api/auth/register").send({ ...BASE_BODY, phone: "722000111" });
  assert.equal(dupEmail.status, 409);
  assert.ok(dupEmail.body.fields.email);

  const dupPhone = await request(ctx.app).post("/api/auth/register").send({ ...BASE_BODY, email: "other@example.com" });
  assert.equal(dupPhone.status, 409);
  assert.ok(dupPhone.body.fields.phone);
});

test("login: wrong password, unknown email, suspended, success", async () => {
  const wrong = await request(ctx.app).post("/api/auth/login").send({ email: "jane@example.com", password: "nope-nope-1" });
  assert.equal(wrong.status, 401);
  const unknown = await request(ctx.app).post("/api/auth/login").send({ email: "ghost@example.com", password: "nope-nope-1" });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.body.error, wrong.body.error); // no account enumeration

  const ok = await request(ctx.app).post("/api/auth/login").send({ email: "JANE@example.com", password: BASE_BODY.password });
  assert.equal(ok.status, 200);

  store.users[0].status = "suspended";
  const sus = await request(ctx.app).post("/api/auth/login").send({ email: "jane@example.com", password: BASE_BODY.password });
  assert.equal(sus.status, 403);
  store.users[0].status = "active";
});

test("protected routes need a session; logout clears it", async () => {
  assert.equal((await request(ctx.app).get("/api/auth/me")).status, 401);
  assert.equal((await request(ctx.app).post("/api/downloads").send({ url: "https://x.com/a/status/1" })).status, 401);

  const agent = request.agent(ctx.app);
  await agent.post("/api/auth/login").send({ email: "jane@example.com", password: BASE_BODY.password });
  assert.equal((await agent.get("/api/auth/me")).status, 200);
  await agent.post("/api/auth/logout");
  assert.equal((await agent.get("/api/auth/me")).status, 401);
});

test("suspending a user ends their existing session", async () => {
  const agent = request.agent(ctx.app);
  await agent.post("/api/auth/login").send({ email: "jane@example.com", password: BASE_BODY.password });
  store.users[0].status = "suspended";
  const res = await agent.get("/api/auth/me");
  assert.equal(res.status, 403);
  store.users[0].status = "active";
});

test("cross-site writes are blocked", async () => {
  const res = await request(ctx.app).post("/api/auth/login").set("Origin", "https://evil.example").send({ email: "jane@example.com", password: "x" });
  assert.equal(res.status, 403);
});

test("download flow: queue, finish, preview, save, history, isolation", async () => {
  const agent = request.agent(ctx.app);
  await agent.post("/api/auth/login").send({ email: "jane@example.com", password: BASE_BODY.password });

  assert.equal((await agent.post("/api/downloads").send({ url: "not a link" })).status, 400);
  assert.equal((await agent.post("/api/downloads").send({ url: "http://127.0.0.1/secret.mp4" })).status, 400);
  assert.equal((await agent.post("/api/downloads").send({ url: "http://localhost:3000/x" })).status, 400);
  // a normal-looking hostname that resolves to a private address is refused too
  assert.equal((await agent.post("/api/downloads").send({ url: "https://internal.test/clip.mp4" })).status, 400);

  const start = await agent.post("/api/downloads").send({ url: "https://www.tiktok.com/@a/video/1", mode: "video" });
  assert.equal(start.status, 202);
  const id = start.body.job.id;

  const job = await waitForJob(agent, id);
  assert.equal(job.status, "done");
  assert.equal(job.files[0].kind, "video");
  assert.equal(job.meta.title, "A test clip");

  const inline = await agent.get(`/api/downloads/${id}/files/0`);
  assert.equal(inline.status, 200);
  assert.equal(inline.headers["content-type"], "video/mp4");
  assert.match(inline.headers["content-disposition"], /^inline/);
  assert.match(inline.headers["content-security-policy"], /sandbox/);

  const dl = await agent.get(`/api/downloads/${id}/files/0?dl=1`);
  assert.match(dl.headers["content-disposition"], /^attachment; filename="clip\.mp4"/);

  assert.equal((await agent.get(`/api/downloads/${id}/files/7`)).status, 404);
  assert.equal((await agent.get(`/api/downloads/${id}/files/..%2F..%2Fetc%2Fpasswd`)).status, 404);

  // another user can't see or fetch it
  const other = request.agent(ctx.app);
  await other.post("/api/auth/register").send({ ...BASE_BODY, email: "bob@example.com", phone: "733111222" });
  assert.equal((await other.get(`/api/downloads/${id}`)).status, 404);
  assert.equal((await other.get(`/api/downloads/${id}/files/0`)).status, 404);

  const hist = await agent.get("/api/downloads/history");
  assert.ok(hist.body.history.some((x) => x.status === "ok"));
  assert.ok(store.downloads.some((d) => d.status === "ok" && d.host === "tiktok.com"));
});

test("download failures show a plain-language error and are logged", async () => {
  const agent = request.agent(ctx.app);
  await agent.post("/api/auth/login").send({ email: "jane@example.com", password: BASE_BODY.password });
  const start = await agent.post("/api/downloads").send({ url: "https://example.com/fail" });
  assert.equal(start.status, 202);
  const job = await waitForJob(agent, start.body.job.id);
  assert.equal(job.status, "failed");
  assert.match(job.error, /No video, photo or audio/);
  assert.ok(store.downloads.some((d) => d.status === "failed"));
});

test("only one active download per user", async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const slow = await makeApp({ env: { REQUIRE_ACCOUNTS: "true" }, downloadFn: async (...a) => (await gate, fakeDownload(...a)) });
  const agent = request.agent(slow.app);
  await agent.post("/api/auth/login").send({ email: "jane@example.com", password: BASE_BODY.password });
  const first = await agent.post("/api/downloads").send({ url: "https://www.tiktok.com/@a/video/1" });
  assert.equal(first.status, 202);
  const second = await agent.post("/api/downloads").send({ url: "https://www.tiktok.com/@a/video/2" });
  assert.equal(second.status, 409);
  release();
  await waitForJob(agent, first.body.job.id);
  await slow.cleanup();
});

test("admin: sign-in needs both env values, cookie unlocks the API", async () => {
  const agent = request.agent(ctx.app);

  for (const path of ["/api/admin/me", "/api/admin/stats", "/api/admin/users", "/api/admin/downloads"]) {
    assert.equal((await agent.get(path)).status, 401, path);
  }
  assert.equal((await agent.patch("/api/admin/users/507f1f77bcf86cd799439011").send({ status: "suspended" })).status, 401);

  // a normal user session is NOT an admin session
  await agent.post("/api/auth/login").send({ email: "jane@example.com", password: BASE_BODY.password });
  assert.equal((await agent.get("/api/admin/me")).status, 401);

  const badKey = await agent.post("/api/admin/login").send({ key: "wrong", password: TEST_ENV.ADMIN_PASSWORD });
  assert.equal(badKey.status, 401);
  const badPw = await agent.post("/api/admin/login").send({ key: TEST_ENV.ADMIN_KEY, password: "wrong" });
  assert.equal(badPw.status, 401);
  assert.equal((await agent.get("/api/admin/me")).status, 401);

  const ok = await agent.post("/api/admin/login").send({ key: TEST_ENV.ADMIN_KEY, password: TEST_ENV.ADMIN_PASSWORD });
  assert.equal(ok.status, 200);
  assert.match(ok.headers["set-cookie"][0], /cs_admin=.*HttpOnly.*SameSite=Strict/i);
  assert.equal((await agent.get("/api/admin/me")).status, 200);

  assert.equal((await agent.patch("/api/admin/users/not-an-id").send({ status: "suspended" })).status, 400);
  assert.equal((await agent.patch("/api/admin/users/507f1f77bcf86cd799439011").send({ status: "banana" })).status, 400);

  await agent.post("/api/admin/logout");
  assert.equal((await agent.get("/api/admin/me")).status, 401);
});

test("admin login is rate limited", async () => {
  const fresh = await makeApp();
  let last;
  for (let i = 0; i < 6; i++) {
    last = await request(fresh.app).post("/api/admin/login").send({ key: "x", password: "y" });
  }
  assert.equal(last.status, 429);
  await fresh.cleanup();
});

test("unknown API routes return JSON 404", async () => {
  const res = await request(ctx.app).get("/api/nope");
  assert.equal(res.status, 404);
  assert.equal(res.body.error, "Not found.");
});
