import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AUDIO_HOSTS, MAX_FILE_MB } from "./config.js";
import { getTweetId, viaDirect, viaOpenGraph, viaTwitter } from "./fallbacks.js";
import { viaYtDlp } from "./ytdlp.js";
import {
  MIME_BY_EXT,
  UserError,
  assertPublicUrl,
  errorMessage,
  extFromUrl,
  hostMatches,
  hostOf,
} from "./utils.js";

/**
 * Tries each method in order until one produces files:
 *   1. direct file link   (only for .mp4/.jpg/... URLs)
 *   2. yt-dlp             (TikTok, Instagram, Facebook, X, YouTube, 1000+ sites)
 *   3. X embed endpoint   (tweets only)
 *   4. Open Graph tags    (last resort for any page with a preview)
 */
async function fetchMedia(url, mode, workDir, opts) {
  const errors = [];
  const log = opts.log;

  const attempt = async (name, fn) => {
    const dir = path.join(workDir, name);
    await fs.mkdir(dir, { recursive: true });
    try {
      log?.(`Trying ${name}...`);
      const began = Date.now();
      const result = await fn(dir);
      if (result?.files?.length) {
        log?.(`${name} worked in ${((Date.now() - began) / 1000).toFixed(1)}s`);
        return result;
      }
      errors.push(`${name}: no media`);
    } catch (error) {
      const reason = errorMessage(error);
      errors.push(`${name}: ${reason}`);
      log?.(`${name} failed: ${reason.slice(0, 200)}`);
    }
    return null;
  };

  let result;

  if (MIME_BY_EXT[extFromUrl(url)]) {
    result = await attempt("direct", (dir) => viaDirect(url, dir));
    if (result) return result;
  }

  // Tweets: X's own embed endpoint is a single request, much quicker than starting yt-dlp.
  if (mode === "video" && getTweetId(url)) {
    result = await attempt("twitter", (dir) => viaTwitter(url, dir));
    if (result) return result;
  }

  result = await attempt("ytdlp", (dir) => viaYtDlp(url, mode, dir, opts));
  if (result) return result;

  if (mode === "video") {
    result = await attempt("opengraph", (dir) => viaOpenGraph(url, dir));
    if (result) return result;
  }

  throw new Error(errors.join(" | "));
}

export function friendlyError(error) {
  if (error instanceof UserError) return error.message;
  const reason = errorMessage(error);

  if (/exceeds|larger than max-?filesize|too large/i.test(reason)) {
    return `That file is too big to save (the limit is ${MAX_FILE_MB} MB).`;
  }
  if (/only a preview image/i.test(reason)) {
    return "We found the post but couldn't get the video itself. It may be private, or the site is blocking us. Try again later.";
  }
  if (/\b403\b|forbidden/i.test(reason)) {
    return "That site is blocking our server right now. Try again in a little while.";
  }
  if (/sign in to confirm|not a bot/i.test(reason)) {
    return "That site blocked the request. Try again later or try a different link.";
  }
  if (/private|login|log in|sign in|rate-limit reached|cookies|age.?restrict|members-only|authenticat|not available/i.test(reason)) {
    return "We can't get that one. It may be private or need a login. Try a public link.";
  }
  if (/429|too many requests/i.test(reason)) return "That site is busy right now. Try again in a few minutes.";
  if (/timed out|timeout|abort/i.test(reason)) return "That took too long. Try again.";
  if (/ENOENT|EACCES|spawn|not supported/i.test(reason)) {
    return "Saving isn't working right now. Try again in a little while.";
  }
  if (/unsupported url|no media|no downloadable|not a media|no video|empty/i.test(reason)) {
    return "No video, photo or audio found at that link.";
  }
  return "We couldn't save that link. It may be broken or private. Try another one.";
}

/**
 * Download `url` into `outDir`. Returns { files: [{path,name,size,ext}], meta, source }.
 * mode: "video" | "audio" | "auto" (auto = audio for audio-only sites)
 */
export async function download(url, { outDir = "downloads", mode = "auto", log } = {}) {
  await assertPublicUrl(url);

  const host = hostOf(url);
  const resolvedMode = mode === "auto" ? (hostMatches(host, AUDIO_HOSTS) ? "audio" : "video") : mode;
  const noPlaylist = /(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(host);

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "clipsave-"));
  try {
    const result = await fetchMedia(url, resolvedMode, workDir, { noPlaylist, log });

    await fs.mkdir(outDir, { recursive: true });
    const moved = [];
    for (const file of result.files) {
      const clean = file.name.replace(/^\d+_/, "");
      let target = path.join(outDir, clean);
      for (let n = 1; await fs.access(target).then(() => true, () => false); n++) {
        const { name, ext } = path.parse(clean);
        target = path.join(outDir, `${name}_${n}${ext}`);
      }
      try {
        await fs.rename(file.path, target);
      } catch (err) {
        if (err.code !== "EXDEV") throw err; // different disk: fall back to a copy
        await fs.copyFile(file.path, target);
      }
      moved.push({ ...file, path: path.resolve(target), name: path.basename(target) });
    }
    return { ...result, files: moved };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
