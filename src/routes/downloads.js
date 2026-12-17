import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { Download } from "../models/Download.js";
import { access } from "../middleware/security.js";
import { publicJob } from "../services/jobs.js";
import { MIME_BY_EXT, assertPublicUrl, extractUrl, hostOf } from "../downloader/utils.js";
import { friendlyError } from "../downloader/download.js";

const MODES = new Set(["auto", "video", "audio"]);

/**
 * deps.downloadFn(url, { outDir, mode, log }) lets tests replace the real
 * downloader.
 */
export function downloadRoutes(cfg, jobs, deps) {
  const router = Router();
  const auth = access(cfg);

  // Per account when accounts are on, otherwise per network address (set TRUST_PROXY behind a proxy).
  const perUser = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: cfg.downloadsPerHour,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (req) => (cfg.requireAccounts ? req.actor.key : ipKeyGenerator(req.ip)),
    message: { error: `Download limit reached (${cfg.downloadsPerHour} per hour). Try again later.` },
  });

  const logOwner = (job) => ({ user: job.accountId, visitor: job.visitor, ipHash: job.ipHash });

  async function runJob(job, url, mode) {
    const started = Date.now();
    let release = false;
    try {
      await jobs.acquire();
      release = true;
      job.status = "running";

      const result = await deps.downloadFn(url, {
        outDir: job.dir,
        mode,
        log: (msg) => console.log(`[download ${hostOf(url)}] ${msg}`),
      });
      job.files = result.files;
      job.meta = result.meta;
      job.status = "done";
      console.log(`[download ${hostOf(url)}] done via ${result.source}: ${result.files.map((f) => f.name).join(", ")}`);

      await Download.create({
        ...logOwner(job),
        url: url.slice(0, 500),
        host: hostOf(url),
        mode,
        status: "ok",
        source: result.source,
        files: result.files.length,
        bytes: result.files.reduce((n, f) => n + f.size, 0),
        durationMs: Date.now() - started,
      }).catch((e) => console.error("[download log]", e.message));
    } catch (err) {
      job.status = "failed";
      job.error = friendlyError(err);
      console.error(`[download] ${hostOf(url)} failed:`, String(err?.message || err).slice(0, 400));

      await Download.create({
        ...logOwner(job),
        url: url.slice(0, 500),
        host: hostOf(url),
        mode,
        status: "failed",
        error: String(err?.message || err).slice(0, 300),
        durationMs: Date.now() - started,
      }).catch(() => {});
    } finally {
      if (release) jobs.release();
      jobs.finish(job);
    }
  }

  router.post("/downloads", auth, perUser, async (req, res) => {
    const url = extractUrl(req.body?.url);
    const mode = MODES.has(req.body?.mode) ? req.body.mode : "auto";

    if (!url) return res.status(400).json({ error: "Paste a link that starts with http:// or https://." });

    try {
      await assertPublicUrl(url);
    } catch (err) {
      return res.status(400).json({ error: friendlyError(err) });
    }

    const who = req.actor;
    if (jobs.activeFor(who.key)) {
      return res.status(409).json({ error: "You already have a download running. Wait for it to finish." });
    }
    if (jobs.activeForIp(who.ipHash) >= cfg.maxActivePerIp) {
      return res.status(429).json({ error: "Too many saves running from your connection. Wait for one to finish." });
    }
    if (jobs.queued() >= cfg.maxQueue) {
      return res.status(503).json({ error: "ClipSave is busy right now. Try again in a minute." });
    }

    const job = jobs.create(who.key, { visitor: who.visitor, ipHash: who.ipHash, accountId: who.userId || undefined });
    void runJob(job, url, mode); // runs in the background; the client polls
    res.status(202).json({ job: publicJob(job) });
  });

  router.get("/downloads/history", auth, async (req, res) => {
    const rows = await Download.find(cfg.requireAccounts ? { user: req.actor.userId } : { visitor: req.actor.visitor })
      .sort({ createdAt: -1 })
      .limit(15)
      .select("host status mode files createdAt");
    res.json({
      history: rows.map((d) => ({
        id: String(d._id),
        host: d.host,
        status: d.status,
        mode: d.mode,
        files: d.files,
        createdAt: d.createdAt,
      })),
    });
  });

  router.get("/downloads/:id", auth, (req, res) => {
    const job = jobs.get(req.params.id, req.actor.key);
    if (!job) return res.status(404).json({ error: "That download has expired. Start it again." });
    res.set("Cache-Control", "no-store");
    res.json({ job: publicJob(job) });
  });

  router.get("/downloads/:id/files/:index", auth, (req, res) => {
    const job = jobs.get(req.params.id, req.actor.key) || jobs.getByKey(req.params.id, req.query.k);
    const file = job?.status === "done" ? job.files[Number(req.params.index)] : null;
    if (!file) return res.status(404).json({ error: "That file has expired. Start the download again." });

    const ext = file.ext;
    const mime = MIME_BY_EXT[ext];

    // Uploaded-by-the-internet content is served locked down: no scripts, no sniffing.
    res.set("Content-Security-Policy", "sandbox; default-src 'none'");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "private, no-store");
    res.set("Cross-Origin-Resource-Policy", "cross-origin"); // the Vercel site embeds these previews

    const asDownload = req.query.dl === "1" || !mime;
    res.type(mime || "application/octet-stream");

    res.sendFile(
      file.path,
      {
        headers: {
          "Content-Disposition": `${asDownload ? "attachment" : "inline"}; filename="${encodeURIComponent(file.name)}"`,
        },
      },
      (err) => {
        if (err && !res.headersSent) res.status(404).json({ error: "That file is no longer available." });
      }
    );
  });

  return router;
}
