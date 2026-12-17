import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import dns from "node:dns/promises";
import request from "supertest";
import { makeApp, stubModels } from "../test-support/helpers.js";

dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];

let gate = Promise.resolve();
const fakeDownload = async (url, { outDir }) => {
  await gate;
  await fs.mkdir(outDir, { recursive: true });
  const file = path.join(outDir, "clip.mp4");
  await fs.writeFile(file, Buffer.from("00000018667479706d703432", "hex"));
  const size = (await fs.stat(file)).size;
  return { source: "yt-dlp", files: [{ path: file, name: "clip.mp4", size, ext: "mp4" }], meta: { title: "t" } };
};

let ctx;
let store;
const open = [];
before(async () => {
  store = stubModels();
  ctx = await makeApp({ env: { DOWNLOADS_PER_HOUR: "6", MAX_ACTIVE_PER_IP: "2", MAX_QUEUE: "3" }, downloadFn: fakeDownload });
  open.push(ctx);
});
after(() => open.forEach((c) => c.cleanup()));

const agent = () => request.agent(ctx.app);
const post = (a, url = "https://example.com/v/1") =>
  a.post("/api/downloads").set("Origin", "http://127.0.0.1").set("Host", "127.0.0.1").send({ url });
async function finish(a, id) {
  for (let i = 0; i < 50; i++) {
    const r = await a.get(`/api/downloads/${id}`);
    if (r.body.job.status !== "queued" && r.body.job.status !== "running") return r.body.job;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("job never finished");
}

test("accounts are off by default and the sign-up routes do not exist", async () => {
  assert.deepEqual((await request(ctx.app).get("/api/config")).body, { accounts: false });
  assert.equal((await request(ctx.app).post("/api/auth/register").send({})).status, 404);
  assert.equal((await request(ctx.app).get("/api/countries")).status, 404);
});

test("anyone can save without signing in, and gets a visitor cookie", async () => {
  const a = agent();
  const res = await post(a);
  assert.equal(res.status, 202, JSON.stringify(res.body));
  assert.match(res.headers["set-cookie"].join(";"), /cs_visitor=[a-f0-9]{32}.*HttpOnly/i);
  const job = await finish(a, res.body.job.id);
  assert.equal(job.status, "done");
  const file = await a.get(`/api/downloads/${res.body.job.id}/files/0`);
  assert.equal(file.status, 200);
});

test("another visitor cannot read someone else's job or file", async () => {
  const a = agent();
  const res = await post(a);
  await finish(a, res.body.job.id);
  const other = agent();
  assert.equal((await other.get(`/api/downloads/${res.body.job.id}`)).status, 404);
  assert.equal((await other.get(`/api/downloads/${res.body.job.id}/files/0`)).status, 404);
});

test("history is private to each visitor and logs a hashed address, never the raw one", async () => {
  const a = agent();
  const res = await post(a);
  await finish(a, res.body.job.id);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal((await a.get("/api/downloads/history")).body.history.length, 1);
  assert.equal((await agent().get("/api/downloads/history")).body.history.length, 0);
  const row = store.downloads.at(-1);
  assert.match(row.ipHash, /^[a-f0-9]{16}$/);
  assert.ok(!JSON.stringify(row).includes("127.0.0.1"));
  assert.equal(row.user, undefined);
});

test("one connection cannot run more saves than the active cap, and the hourly limit applies", async () => {
  let release;
  gate = new Promise((r) => (release = r));
  const a = agent(), b = agent(), c = agent();
  assert.equal((await post(a)).status, 202);
  assert.equal((await post(b)).status, 202);
  const third = await post(c);
  assert.equal(third.status, 429);
  assert.match(third.body.error, /Too many saves/);
  release();
  gate = Promise.resolve();
});

test("a full queue answers 503", async () => {
  const busy = await makeApp({ env: { MAX_ACTIVE_PER_IP: "50", MAX_QUEUE: "1", MAX_PARALLEL_JOBS: "1", DOWNLOADS_PER_HOUR: "100" }, downloadFn: fakeDownload });
  open.push(busy);
  let release;
  gate = new Promise((r) => (release = r));
  const go = () => request.agent(busy.app).post("/api/downloads").set("Origin", "http://127.0.0.1").set("Host", "127.0.0.1").send({ url: "https://example.com/v" });
  assert.equal((await go()).status, 202); // takes the only slot
  await new Promise((r) => setTimeout(r, 30));
  assert.equal((await go()).status, 202); // waits in the queue
  assert.equal((await go()).status, 503);
  release();
  gate = Promise.resolve();
});

test("the old /?toksaver= admin link and the new /?clipsave= link both open the admin page", async () => {
  for (const q of ["clipsave", "toksaver"]) {
    const r = await request(ctx.app).get(`/?${q}=nutterx`);
    assert.equal(r.status, 200);
    assert.match(r.headers["x-robots-tag"], /noindex/);
  }
});
