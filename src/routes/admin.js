import { Router } from "express";
import mongoose from "mongoose";
import { rateLimit } from "express-rate-limit";
import { User } from "../models/User.js";
import { Download } from "../models/Download.js";
import { escapeRegex } from "../lib/validate.js";
import {
  ADMIN_COOKIE,
  ADMIN_MAX_AGE_MS,
  cookieOptions,
  safeEqual,
  signAdminToken,
} from "../lib/tokens.js";
import { requireAdmin } from "../middleware/security.js";

const PAGE_SIZE = 20;

function page(req) {
  const n = Number.parseInt(req.query.page, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 10_000) : 1;
}

export function adminRoutes(cfg) {
  const router = Router();
  const guard = requireAdmin(cfg);

  router.post(
    "/admin/login",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 5,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: { error: "Too many attempts. Try again in 15 minutes." },
    }),
    (req, res) => {
      // Evaluate both so timing doesn't reveal which one was wrong.
      const keyOk = safeEqual(req.body?.key, cfg.adminKey);
      const pwOk = safeEqual(req.body?.password, cfg.adminPassword);
      if (!(keyOk && pwOk)) {
        return res.status(401).json({ error: "Admin key or password is incorrect." });
      }
      res.cookie(
        ADMIN_COOKIE,
        signAdminToken(cfg),
        cookieOptions(cfg, { maxAge: ADMIN_MAX_AGE_MS, strict: true })
      );
      res.json({ ok: true });
    }
  );

  router.post("/admin/logout", (_req, res) => {
    res.clearCookie(ADMIN_COOKIE, cookieOptions(cfg, { maxAge: 0, strict: true }));
    res.json({ ok: true });
  });

  router.get("/admin/me", guard, (_req, res) => res.json({ admin: true }));

  router.get("/admin/stats", guard, async (req, res) => {
    const DAY = 24 * 60 * 60 * 1000;
    const day = new Date(Date.now() - DAY);
    const prevDay = new Date(Date.now() - 2 * DAY);
    const week = new Date(Date.now() - 7 * DAY);
    const since14 = new Date(Date.now() - 15 * DAY);
    // Days are cut in the admin's own time zone (sent by the browser), falling back to UTC.
    const tz = /^[A-Za-z0-9_\/+-]{1,40}$/.test(String(req.query.tz || "")) ? String(req.query.tz) : "UTC";

    const daily = (zone) =>
      Download.aggregate([
        { $match: { createdAt: { $gte: since14 } } },
        {
          $group: {
            _id: { d: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: zone } }, s: "$status" },
            n: { $sum: 1 },
          },
        },
      ]);

    const visitors = (since) =>
      Download.aggregate([
        { $match: { createdAt: { $gte: since }, ipHash: { $exists: true } } },
        { $group: { _id: "$ipHash" } },
        { $count: "n" },
      ]).then((r) => r[0]?.n || 0);

    const dailyRows = await daily(tz).catch(() => daily("UTC"));

    const [users, newToday, newWeek, suspended, total, today, failedToday, topHosts, visitorsToday, visitorsWeek, prevCount, topErrors] =
      await Promise.all([
        User.countDocuments(),
        User.countDocuments({ createdAt: { $gte: day } }),
        User.countDocuments({ createdAt: { $gte: week } }),
        User.countDocuments({ status: "suspended" }),
        Download.countDocuments(),
        Download.countDocuments({ createdAt: { $gte: day } }),
        Download.countDocuments({ createdAt: { $gte: day }, status: "failed" }),
        Download.aggregate([
          { $match: { createdAt: { $gte: week } } },
          { $group: { _id: "$host", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 6 },
        ]),
        visitors(day),
        visitors(week),
        Download.countDocuments({ createdAt: { $gte: prevDay, $lt: day } }),
        Download.aggregate([
          { $match: { createdAt: { $gte: week }, status: "failed" } },
          { $group: { _id: "$error", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 5 },
        ]),
      ]);

    const byDay = new Map();
    for (const r of dailyRows) {
      const row = byDay.get(r._id.d) || { date: r._id.d, ok: 0, failed: 0 };
      row[r._id.s === "ok" ? "ok" : "failed"] += r.n;
      byDay.set(r._id.d, row);
    }
    const series = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

    res.json({
      accounts: cfg.requireAccounts,
      visitors: { today: visitorsToday, week: visitorsWeek },
      users: { total: users, today: newToday, week: newWeek, suspended },
      downloads: { total, today, failedToday, previousDay: prevCount },
      daily: series,
      topErrors: topErrors.map((e) => ({ error: e._id || "Unknown error", count: e.count })),
      topHosts: topHosts.map((h) => ({ host: h._id || "unknown", count: h.count })),
    });
  });

  router.get("/admin/users", guard, async (req, res) => {
    const q = String(req.query.q || "").trim().slice(0, 80);
    const filter = q
      ? { $or: [{ email: new RegExp(escapeRegex(q), "i") }, { phone: new RegExp(escapeRegex(q)) }] }
      : {};
    const p = page(req);

    const [total, rows] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .sort({ createdAt: -1 })
        .skip((p - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .select("email phone phoneCountry status createdAt lastLoginAt loginCount"),
    ]);

    const counts = await Download.aggregate([
      { $match: { user: { $in: rows.map((r) => r._id) } } },
      { $group: { _id: "$user", count: { $sum: 1 } } },
    ]);
    const byUser = new Map(counts.map((c) => [String(c._id), c.count]));

    res.json({
      page: p,
      pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      total,
      users: rows.map((u) => ({
        id: String(u._id),
        email: u.email,
        phone: u.phone,
        country: u.phoneCountry,
        status: u.status,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
        logins: u.loginCount,
        downloads: byUser.get(String(u._id)) || 0,
      })),
    });
  });

  const validId = (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid user id." });
    }
    next();
  };

  router.patch("/admin/users/:id", guard, validId, async (req, res) => {
    const status = req.body?.status;
    if (!["active", "suspended"].includes(status)) {
      return res.status(400).json({ error: "Status must be active or suspended." });
    }
    const update = { status };
    // Suspending also ends their current sessions.
    const user = await User.findByIdAndUpdate(
      req.params.id,
      status === "suspended" ? { ...update, $inc: { tokenVersion: 1 } } : update,
      { new: true }
    );
    if (!user) return res.status(404).json({ error: "User not found." });
    res.json({ ok: true, status: user.status });
  });

  router.delete("/admin/users/:id", guard, validId, async (req, res) => {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found." });
    await Download.deleteMany({ user: user._id });
    res.json({ ok: true });
  });

  router.get("/admin/downloads", guard, async (req, res) => {
    const p = page(req);
    const filter = {};
    if (req.query.status === "ok" || req.query.status === "failed") filter.status = req.query.status;
    const q = String(req.query.q || "").trim().slice(0, 80);
    if (q) filter.$or = [{ host: new RegExp(escapeRegex(q), "i") }, { url: new RegExp(escapeRegex(q), "i") }];
    const [total, rows] = await Promise.all([
      Object.keys(filter).length ? Download.countDocuments(filter) : Download.estimatedDocumentCount(),
      Download.find(filter)
        .sort({ createdAt: -1 })
        .skip((p - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .populate("user", "email"),
    ]);
    res.json({
      page: p,
      pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      total,
      downloads: rows.map((d) => ({
        id: String(d._id),
        user: d.user?.email || null,
        visitor: d.ipHash ? d.ipHash.slice(0, 8) : null,
        host: d.host,
        url: d.url,
        mode: d.mode,
        status: d.status,
        source: d.source,
        files: d.files,
        bytes: d.bytes,
        error: d.error,
        durationMs: d.durationMs,
        createdAt: d.createdAt,
      })),
    });
  });

  return router;
}
