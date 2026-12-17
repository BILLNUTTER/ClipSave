import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { JobStore } from "../src/services/jobs.js";
import { User } from "../src/models/User.js";
import { Download } from "../src/models/Download.js";

export const TEST_ENV = {
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1:1/unused",
  JWT_SECRET: "x".repeat(48),
  ADMIN_KEY: "admin-key-123",
  ADMIN_PASSWORD: "a-long-admin-password",
};

export const BASE_BODY = {
  email: "Jane@Example.com",
  country: "KE",
  phone: "712345678",
  password: "hunter2hunter2",
  confirmPassword: "hunter2hunter2",
  acceptTerms: true,
};

export async function makeApp(overrides = {}) {
  const cfg = loadConfig({ ...TEST_ENV, ...overrides.env });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "clipsave-test-"));
  const jobs = new JobStore({ ttlMs: 60_000, maxParallel: cfg.maxParallelJobs, baseDir: dir });
  await jobs.start();
  const app = createApp(cfg, { jobs, downloadFn: overrides.downloadFn });
  return { app, cfg, jobs, cleanup: () => jobs.stop() };
}

/**
 * Replaces the Mongoose models' queries with a tiny in-memory store so route
 * logic can be tested without a MongoDB server. (This tests ClipSave's code,
 * not Mongoose or MongoDB themselves.)
 */
export function stubModels() {
  const users = [];
  const downloads = [];
  let n = 0;

  User.create = async (doc) => {
    if (users.some((u) => u.email === doc.email)) {
      const err = new Error("dup");
      err.code = 11000;
      err.keyPattern = { email: 1 };
      throw err;
    }
    if (users.some((u) => u.phone === doc.phone)) {
      const err = new Error("dup");
      err.code = 11000;
      err.keyPattern = { phone: 1 };
      throw err;
    }
    const user = {
      _id: `u${++n}`,
      status: "active",
      tokenVersion: 0,
      loginCount: 0,
      createdAt: new Date(),
      ...doc,
      save: async () => {},
    };
    users.push(user);
    return user;
  };
  User.findOne = (q) => ({ select: async () => users.find((u) => u.email === q.email) || null });
  User.findById = async (id) => users.find((u) => u._id === id) || null;

  Download.create = async (doc) => {
    downloads.push(doc);
    return doc;
  };
  Download.find = (q = {}) => {
    const mine = downloads.filter((d) => (q.visitor ? d.visitor === q.visitor : q.user ? d.user === q.user : true));
    const chain = {
      sort: () => chain,
      limit: () => chain,
      select: async () =>
        mine.map((d, i) => ({ _id: `d${i}`, host: d.host, status: d.status, mode: d.mode, files: d.files, createdAt: new Date() })),
    };
    return chain;
  };

  return { users, downloads };
}
