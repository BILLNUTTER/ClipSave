import crypto from "node:crypto";
import jwt from "jsonwebtoken";

const ALG = "HS256";
export const USER_COOKIE = "cs_session";
export const ADMIN_COOKIE = "cs_admin";
export const VISITOR_COOKIE = "cs_visitor";

const USER_AUD = "clipsave-user";
const ADMIN_AUD = "clipsave-admin";

export const USER_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const ADMIN_MAX_AGE_MS = 2 * 60 * 60 * 1000;
export const VISITOR_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function signUserToken(cfg, user) {
  return jwt.sign({ tv: user.tokenVersion }, cfg.jwtSecret, {
    algorithm: ALG,
    audience: USER_AUD,
    subject: String(user._id),
    expiresIn: Math.floor(USER_MAX_AGE_MS / 1000),
  });
}

export function verifyUserToken(cfg, token) {
  try {
    return jwt.verify(token, cfg.jwtSecret, { algorithms: [ALG], audience: USER_AUD });
  } catch {
    return null;
  }
}

export function signAdminToken(cfg) {
  return jwt.sign({ role: "admin" }, cfg.jwtSecret, {
    algorithm: ALG,
    audience: ADMIN_AUD,
    expiresIn: Math.floor(ADMIN_MAX_AGE_MS / 1000),
  });
}

export function verifyAdminToken(cfg, token) {
  try {
    const p = jwt.verify(token, cfg.jwtSecret, { algorithms: [ALG], audience: ADMIN_AUD });
    return p.role === "admin" ? p : null;
  } catch {
    return null;
  }
}

export function cookieOptions(cfg, { maxAge, strict = false }) {
  return {
    httpOnly: true,
    secure: cfg.isProd,
    sameSite: strict ? "strict" : "lax",
    maxAge,
    path: "/",
  };
}

/** Constant-time string comparison (hashes first so lengths never leak). */
export function safeEqual(a, b) {
  const h = (s) => crypto.createHash("sha256").update(String(s ?? "")).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

/**
 * A keyed hash of the visitor's IP address. Lets the admin see "the same visitor again"
 * and spot abuse without the database holding anyone's raw IP address.
 */
export function ipHash(cfg, ip) {
  return crypto.createHmac("sha256", cfg.jwtSecret).update(String(ip || "")).digest("hex").slice(0, 16);
}
