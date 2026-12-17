import os from "node:os";
import path from "node:path";

const env = process.env;
// CLIPSAVE_* names win. The old TOKSAVER_* names still work, so an existing .env keeps working.
const opt = (name) => env[`CLIPSAVE_${name}`] ?? env[`TOKSAVER_${name}`];

export const MAX_FILE_MB = Number(opt("MAX_MB")) || 100;
export const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
export const MAX_HEIGHT = Number(opt("MAX_HEIGHT")) || 1080;
export const MAX_ITEMS = 10; // carousels / multi-media posts

export const EXEC_TIMEOUT = 180_000;
export const HTTP_TIMEOUT = 120_000;
export const BINARY_TIMEOUT = 120_000;
export const BINARY_MAX_BYTES = 150 * 1024 * 1024;
export const BINARY_MAX_AGE_MS = 12 * 60 * 60 * 1000; // refresh twice a day

export const HOME_DIR = opt("HOME") || path.join(os.homedir(), ".clipsave");
// "stable" (default) or "nightly". Nightly gets site fixes (TikTok, Instagram...) sooner.
export const YTDLP_CHANNEL =
  String(opt("YTDLP_CHANNEL") || "stable").trim().toLowerCase() === "nightly" ? "nightly" : "stable";
export const BINARY_PATH =
  env.YT_DLP_PATH ||
  path.join(
    HOME_DIR,
    `yt-dlp${YTDLP_CHANNEL === "nightly" ? "-nightly" : ""}${process.platform === "win32" ? ".exe" : ""}`
  );
export const CACHE_DIR = path.join(HOME_DIR, "cache");

// Optional extras (all optional, none needed for public content)
export const PROXY = opt("PROXY") || "";
export const COOKIES_FILE = opt("COOKIES") || ""; // Netscape cookies.txt
export const EXTRA_ARGS = opt("EXTRA_ARGS") || "";

export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
export const FB_UA =
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";

export const AUDIO_HOSTS = ["soundcloud.com"];
