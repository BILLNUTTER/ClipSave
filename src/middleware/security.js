import crypto from "node:crypto";
import { User } from "../models/User.js";
import {
  ADMIN_COOKIE,
  USER_COOKIE,
  VISITOR_COOKIE,
  VISITOR_MAX_AGE_MS,
  cookieOptions,
  ipHash,
  verifyAdminToken,
  verifyUserToken,
} from "../lib/tokens.js";

/** Rejects cross-site writes. Cookies are SameSite already; this is the second lock. */
/** Is this Origin a website we've been told may use the API? (entries may start with a "*." host wildcard) */
export function originAllowed(cfg, origin, reqHost) {
  let u;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (cfg.appOrigin ? u.host === new URL(cfg.appOrigin).host : u.host === reqHost) return true;
  return cfg.corsOrigins.some((entry) => {
    if (!entry.includes("*")) return entry === u.origin;
    const m = entry.match(/^(https?):\/\/\*\.(.+)$/);
    return !!m && u.protocol === `${m[1]}:` && u.hostname.endsWith(`.${m[2]}`);
  });
}

/**
 * Lets a website on another domain (the Vercel site) call the API. No cookies are involved:
 * visitors are identified by the X-Visitor-Id header, so nothing credentialed is allowed.
 */
export function cors(cfg) {
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && cfg.corsOrigins.length && originAllowed(cfg, origin, req.headers.host)) {
      res.set({
        "Access-Control-Allow-Origin": origin,
        Vary: "Origin",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Visitor-Id",
        "Access-Control-Max-Age": "600",
      });
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  };
}

export function originGuard(cfg) {
  const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
  return (req, res, next) => {
    if (SAFE.has(req.method)) return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    if (!originAllowed(cfg, origin, req.headers.host)) return res.status(403).json({ error: "Request blocked." });
    next();
  };
}

export function requireUser(cfg) {
  return async (req, res, next) => {
    const token = req.cookies?.[USER_COOKIE];
    const payload = token && verifyUserToken(cfg, token);
    if (!payload) return res.status(401).json({ error: "Log in to continue." });

    const user = await User.findById(payload.sub);
    if (!user || user.tokenVersion !== payload.tv) {
      return res.status(401).json({ error: "Your session has ended. Log in again." });
    }
    if (user.status !== "active") {
      return res.status(403).json({ error: "This account is suspended." });
    }
    req.user = user;
    next();
  };
}

/**
 * Who is asking? Every visitor gets a random id cookie, which owns their saves.
 * With accounts off (the default) that is all that's needed. With REQUIRE_ACCOUNTS=true
 * the visitor must also be logged in, and the account becomes the owner.
 * Sets req.actor = { key, userId, visitor, ipHash }.
 */
export function access(cfg) {
  const needUser = requireUser(cfg);
  return (req, res, next) => {
    // The site on Vercel sends its own id in a header (no cookies across domains); same-site pages use the cookie.
    const fromHeader = String(req.headers["x-visitor-id"] || "");
    let id = /^[a-f0-9]{32}$/.test(fromHeader) ? fromHeader : req.cookies?.[VISITOR_COOKIE];
    if (!/^[a-f0-9]{32}$/.test(id || "")) {
      id = crypto.randomBytes(16).toString("hex");
      res.cookie(VISITOR_COOKIE, id, cookieOptions(cfg, { maxAge: VISITOR_MAX_AGE_MS }));
    }
    const actor = { key: id, userId: null, visitor: id, ipHash: ipHash(cfg, req.ip) };
    req.actor = actor;
    if (!cfg.requireAccounts) return next();

    Promise.resolve(
      needUser(req, res, () => {
        actor.key = String(req.user._id);
        actor.userId = req.user._id;
        next();
      })
    ).catch(next);
  };
}

export function requireAdmin(cfg) {
  return (req, res, next) => {
    const token = req.cookies?.[ADMIN_COOKIE];
    if (!token || !verifyAdminToken(cfg, token)) {
      return res.status(401).json({ error: "Admin sign-in required." });
    }
    res.set("Cache-Control", "no-store");
    next();
  };
}

export function notFoundApi(_req, res) {
  res.status(404).json({ error: "Not found." });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "The request body isn't valid JSON." });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "The request is too large." });
  }
  console.error(`[error] ${req.method} ${req.originalUrl}:`, err?.stack || err);
  res.status(500).json({ error: "Something went wrong on our side. Try again in a moment." });
}
