import net from "node:net";
import dns from "node:dns/promises";
import path from "node:path";
import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { EXEC_TIMEOUT } from "./config.js";

export class UserError extends Error {}

export function errorMessage(error) {
  return String(error?.message || error || "Unknown error");
}

export function cleanText(value, maxLength = 200) {
  return String(value || "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function withTimeout(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

export function extractUrl(text) {
  const match = String(text || "").match(/(?:https?:\/\/|www\.)[^\s<>"'`]+/i);
  if (!match) return null;
  let url = match[0].replace(/[)\]},.!?;:*_~]+$/, "");
  if (/^www\./i.test(url)) url = `https://${url}`;
  return url;
}

export function hostOf(raw) {
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function hostMatches(host, list) {
  return list.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

/* ---------- SSRF guard: never fetch localhost / private networks ---------- */

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("::ffff:")) {
      const tail = v.slice(7);
      return net.isIPv4(tail) ? isPrivateIp(tail) : true;
    }
    return /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
  }
  return true;
}

export async function assertPublicUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new UserError("That doesn't look like a valid link.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new UserError("That doesn't look like a web link.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new UserError("I can't open that link.");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new UserError("I can't open that link.");
    return url;
  }
  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new UserError("Couldn't resolve that link. Check it and try again.");
  }
  if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) {
    throw new UserError("I can't open that link.");
  }
  return url;
}

/* ---------------------------- file type helpers --------------------------- */

export const MIME_BY_EXT = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  flac: "audio/flac",
};

export const EXT_BY_TYPE = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/x-matroska": "mkv",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/flac": "flac",
};

export function extFromUrl(rawUrl) {
  try {
    return path.extname(new URL(rawUrl).pathname).slice(1).toLowerCase();
  } catch {
    return "";
  }
}

/* ------------------------------ run a process ----------------------------- */

export function runProcess(bin, args, { timeout = EXEC_TIMEOUT } = {}) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const child = spawn(bin, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONUNBUFFERED: "1" },
    });

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done(new Error("The download timed out."));
    }, timeout);

    function done(error, result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    }

    child.stdout.on("data", (c) => {
      stdout += c.toString();
      if (stdout.length > 4_000_000) stdout = stdout.slice(-2_000_000);
    });
    child.stderr.on("data", (c) => {
      stderr += c.toString();
      if (stderr.length > 2_000_000) stderr = stderr.slice(-1_000_000);
    });
    child.on("error", (e) => done(e));
    child.on("close", (code) => done(null, { code, stdout, stderr }));
  });
}

export async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/** Links that point at a video post. For these, a cover image is never an acceptable result. */
const VIDEO_URL_PATTERNS = [
  /tiktok\.com\/.+\/video\//i,
  /(?:vm|vt)\.tiktok\.com\//i,
  /tiktok\.com\/t\//i,
  /instagram\.com\/(?:[\w.]+\/)?(?:reels?|tv)\//i,
  /facebook\.com\/(?:reel|watch|share\/[rv])\b/i,
  /facebook\.com\/[^/]+\/videos\//i,
  /fb\.watch\//i,
  /youtube\.com\/(?:watch|shorts|live)|youtu\.be\//i,
  /vimeo\.com\//i,
  /twitch\.tv\//i,
  /dailymotion\.com\/video|dai\.ly\//i,
  /bilibili\.com\/video|b23\.tv\//i,
  /streamable\.com\//i,
];

export function isVideoUrl(raw) {
  return VIDEO_URL_PATTERNS.some((re) => re.test(String(raw)));
}
