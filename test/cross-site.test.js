import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import dns from "node:dns/promises";
import request from "supertest";
import { makeApp, stubModels } from "../test-support/helpers.js";

dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];

const fakeDownload = async (url, { outDir }) => {
  await fs.mkdir(outDir, { recursive: true });
  const file = path.join(outDir, "clip.mp4");
  await fs.writeFile(file, Buffer.from("00000018667479706d703432", "hex"));
  return { source: "yt-dlp", files: [{ path: file, name: "clip.mp4", size: 12, ext: "mp4" }], meta: { title: "t" } };
};

const SITE = "https://clipsave.vercel.app";
const V1 = "a".repeat(32);
const V2 = "b".repeat(32);
let ctx;
before(async () => {
  stubModels();
  ctx = await makeApp({
    env: { CORS_ORIGINS: `${SITE},https://*.vercel.app`, DOWNLOADS_PER_HOUR: "100", MAX_ACTIVE_PER_IP: "9" },
    downloadFn: fakeDownload,
  });
});
after(() => ctx.cleanup());

const call = (method, url, origin = SITE, visitor = V1) => {
  const r = request(ctx.app)[method](url).set("Host", "clipsave-api.herokuapp.com");
  if (origin) r.set("Origin", origin);
  if (visitor) r.set("X-Visitor-Id", visitor);
  return r;
};
const wait = async (id, visitor = V1) => {
  for (let i = 0; i < 50; i++) {
    const r = await call("get", `/api/downloads/${id}`, SITE, visitor);
    if (r.body.job.status === "done") return r.body.job;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("never finished");
};

test("preflight from the configured site is allowed, from others is not", async () => {
  const ok = await call("options", "/api/downloads").set("Access-Control-Request-Method", "POST");
  assert.equal(ok.status, 204);
  assert.equal(ok.headers["access-control-allow-origin"], SITE);
  assert.match(ok.headers["access-control-allow-headers"], /X-Visitor-Id/i);
  assert.equal(ok.headers["access-control-allow-credentials"], undefined);

  const bad = await call("options", "/api/downloads", "https://evil.example");
  assert.equal(bad.headers["access-control-allow-origin"], undefined);
});

test("a wildcard entry matches preview URLs but not look-alike hosts", async () => {
  const preview = await call("get", "/api/config", "https://clipsave-git-main-me.vercel.app");
  assert.equal(preview.headers["access-control-allow-origin"], "https://clipsave-git-main-me.vercel.app");
  const fake = await call("get", "/api/config", "https://vercel.app.evil.example");
  assert.equal(fake.headers["access-control-allow-origin"], undefined);
});

test("the Vercel site can save with just the visitor header, and no cookie is needed", async () => {
  const res = await call("post", "/api/downloads").send({ url: "https://example.com/v/1" });
  assert.equal(res.status, 202, JSON.stringify(res.body));
  assert.equal(res.headers["set-cookie"], undefined);
  const job = await wait(res.body.job.id);
  assert.equal(job.key.length, 24);

  // Another visitor can't poll it...
  assert.equal((await call("get", `/api/downloads/${job.id}`, SITE, V2)).status, 404);
  // ...and a <video>/<a> on the other site fetches the file with the job key, no headers.
  const file = await request(ctx.app).get(`/api/downloads/${job.id}/files/0?k=${job.key}`);
  assert.equal(file.status, 200);
  assert.equal(file.headers["cross-origin-resource-policy"], "cross-origin");
  assert.equal((await request(ctx.app).get(`/api/downloads/${job.id}/files/0?k=${"0".repeat(24)}`)).status, 404);
  assert.equal((await request(ctx.app).get(`/api/downloads/${job.id}/files/0`)).status, 404);
});

test("history follows the visitor header", async () => {
  const mine = await call("get", "/api/downloads/history");
  assert.ok(mine.body.history.length >= 1);
  assert.equal((await call("get", "/api/downloads/history", SITE, V2)).body.history.length, 0);
});

test("POST from a site that isn't allowed is refused", async () => {
  const res = await call("post", "/api/downloads", "https://evil.example").send({ url: "https://example.com/v/1" });
  assert.equal(res.status, 403);
});
