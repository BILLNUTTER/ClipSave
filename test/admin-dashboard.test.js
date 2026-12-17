import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { TEST_ENV, makeApp, stubModels } from "../test-support/helpers.js";
import { Download } from "../src/models/Download.js";
import { User } from "../src/models/User.js";

let ctx, agent;
const seen = { aggregates: [], finds: [], counts: [] };

before(async () => {
  stubModels();
  User.countDocuments = async () => 0;
  Download.countDocuments = async (f = {}) => {
    seen.counts.push(f);
    return f.status === "failed" ? 3 : f.createdAt?.$lt ? 8 : f.createdAt ? 10 : 100;
  };
  Download.estimatedDocumentCount = async () => 100;
  Download.aggregate = async (pipeline) => {
    seen.aggregates.push(pipeline);
    const g = pipeline.find((x) => x.$group)?.$group;
    if (g?._id?.d) return [{ _id: { d: "2026-12-16", s: "ok" }, n: 7 }, { _id: { d: "2026-12-16", s: "failed" }, n: 2 }, { _id: { d: "2026-12-15", s: "ok" }, n: 4 }];
    if (g?._id === "$host") return [{ _id: "tiktok.com", count: 9 }];
    if (g?._id === "$error") return [{ _id: "HTTP Error 403", count: 5 }, { _id: null, count: 1 }];
    if (g?._id === "$ipHash") return [{ n: 4 }];
    return [];
  };
  Download.find = (filter) => {
    seen.finds.push(filter);
    const chain = { sort: () => chain, skip: () => chain, limit: () => chain, populate: async () => [] };
    return chain;
  };
  ctx = await makeApp();
  agent = request.agent(ctx.app);
  await agent.post("/api/admin/login").send({ key: TEST_ENV.ADMIN_KEY, password: TEST_ENV.ADMIN_PASSWORD }).expect(200);
});
after(() => ctx.cleanup());

test("stats include a per-day series, the previous day, and top errors", async () => {
  const res = await agent.get("/api/admin/stats?tz=Africa/Nairobi").expect(200);
  assert.deepEqual(res.body.daily, [
    { date: "2026-12-15", ok: 4, failed: 0 },
    { date: "2026-12-16", ok: 7, failed: 2 },
  ]);
  assert.equal(res.body.downloads.previousDay, 8);
  assert.equal(res.body.downloads.today, 10);
  assert.equal(res.body.visitors.today, 4);
  assert.deepEqual(res.body.topErrors[1], { error: "Unknown error", count: 1 });
  // the browser's time zone is used for cutting days
  const dayGroup = seen.aggregates.map((p) => p.find((x) => x.$group)?.$group).find((g) => g?._id?.d);
  assert.equal(dayGroup._id.d.$dateToString.timezone, "Africa/Nairobi");
});

test("a bad time zone value falls back to UTC instead of reaching the database", async () => {
  await agent.get("/api/admin/stats?tz=" + encodeURIComponent("x'; drop")).expect(200);
  const zones = seen.aggregates.map((p) => p.find((x) => x.$group)?.$group?._id?.d?.$dateToString?.timezone).filter(Boolean);
  assert.equal(zones.at(-1), "UTC");
});

test("saves can be filtered by result and searched, and regex input is escaped", async () => {
  await agent.get("/api/admin/downloads?status=failed&q=" + encodeURIComponent("tik.tok(")).expect(200);
  const f = seen.finds.at(-1);
  assert.equal(f.status, "failed");
  assert.ok(f.$or[0].host.test("tik.tok(") && !f.$or[0].host.test("tikxtok("));
  await agent.get("/api/admin/downloads?status=%24ne").expect(200);
  assert.equal(seen.finds.at(-1).status, undefined);
});
