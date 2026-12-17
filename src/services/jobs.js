import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { safeEqual } from "../lib/tokens.js";

/**
 * In-memory download jobs. A job owns a temp folder that is deleted shortly
 * after it finishes. (Single-instance design for now: if you run several
 * servers, switch this for Redis + shared storage.)
 */
export class JobStore {
  constructor({ ttlMs, maxParallel, baseDir = path.join(os.tmpdir(), "clipsave-jobs") }) {
    this.ttlMs = ttlMs;
    this.maxParallel = maxParallel;
    this.baseDir = baseDir;
    this.jobs = new Map();
    this.running = 0;
    this.waiters = [];
    this.timer = null;
  }

  async start() {
    await fs.rm(this.baseDir, { recursive: true, force: true });
    await fs.mkdir(this.baseDir, { recursive: true });
    this.timer = setInterval(() => this.sweep().catch(() => {}), 60_000);
    this.timer.unref();
  }

  async stop() {
    clearInterval(this.timer);
    await fs.rm(this.baseDir, { recursive: true, force: true }).catch(() => {});
  }

  create(ownerKey, extra = {}) {
    const id = crypto.randomBytes(12).toString("hex");
    const job = {
      id,
      userId: String(ownerKey),
      fileKey: crypto.randomBytes(12).toString("hex"), // lets <video>/<a> on another domain fetch the file without cookies
      ...extra, // { visitor, ipHash, accountId }
      status: "queued", // queued | running | done | failed
      error: null,
      files: [],
      meta: null,
      dir: path.join(this.baseDir, id),
      createdAt: Date.now(),
      expiresAt: null,
    };
    this.jobs.set(id, job);
    return job;
  }

  /** A job by id and its file key (the key is a secret handed only to the job's owner). */
  getByKey(id, key) {
    const job = this.jobs.get(id);
    return job && typeof key === "string" && key.length === 24 && safeEqual(job.fileKey, key) ? job : null;
  }

  get(id, userId) {
    const job = this.jobs.get(id);
    return job && job.userId === String(userId) ? job : null;
  }

  activeFor(userId) {
    for (const job of this.jobs.values()) {
      if (job.userId === String(userId) && (job.status === "queued" || job.status === "running")) {
        return job;
      }
    }
    return null;
  }

  /** Saves from one network address that are still queued or running. */
  activeForIp(ipHash) {
    let n = 0;
    for (const job of this.jobs.values()) {
      if (job.ipHash === ipHash && (job.status === "queued" || job.status === "running")) n++;
    }
    return n;
  }

  /** Saves waiting for a free slot, site-wide. */
  queued() {
    let n = 0;
    for (const job of this.jobs.values()) if (job.status === "queued") n++;
    return n;
  }

  async acquire() {
    if (this.running < this.maxParallel) {
      this.running++;
      return;
    }
    await new Promise((resolve) => this.waiters.push(resolve));
  }

  release() {
    this.running--;
    const next = this.waiters.shift();
    if (next) {
      this.running++;
      next();
    }
  }

  finish(job) {
    job.expiresAt = Date.now() + this.ttlMs;
  }

  async sweep() {
    const now = Date.now();
    for (const [id, job] of this.jobs) {
      if (job.expiresAt && job.expiresAt <= now) {
        this.jobs.delete(id);
        await fs.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }
}

export function fileKind(ext) {
  if (["mp4", "m4v", "mov", "webm", "mkv"].includes(ext)) return "video";
  if (["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) return "image";
  if (["mp3", "m4a", "aac", "ogg", "opus", "wav", "flac"].includes(ext)) return "audio";
  return "file";
}

export function publicJob(job) {
  return {
    id: job.id,
    key: job.fileKey,
    status: job.status,
    error: job.error,
    meta: job.meta,
    files: job.files.map((f, index) => ({
      index,
      name: f.name,
      size: f.size,
      kind: fileKind(f.ext),
    })),
    expiresAt: job.expiresAt,
  };
}
