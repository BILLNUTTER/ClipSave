import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  BINARY_MAX_AGE_MS,
  BINARY_MAX_BYTES,
  BINARY_PATH,
  BINARY_TIMEOUT,
  CACHE_DIR,
  COOKIES_FILE,
  EXTRA_ARGS,
  HOME_DIR,
  MAX_FILE_BYTES,
  MAX_FILE_MB,
  MAX_HEIGHT,
  MAX_ITEMS,
  PROXY,
  YTDLP_CHANNEL,
} from "./config.js";
import { cleanText, errorMessage, runProcess, withTimeout } from "./utils.js";

/* ---------- yt-dlp binary: downloaded straight from GitHub releases ------- */

function binaryUrl() {
  const base =
    YTDLP_CHANNEL === "nightly"
      ? "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download"
      : "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
  if (process.platform === "win32") return `${base}/yt-dlp.exe`;
  if (process.platform === "darwin") return `${base}/yt-dlp_macos`;
  if (process.platform === "linux") {
    if (process.arch === "x64") return `${base}/yt-dlp_linux`;
    if (process.arch === "arm64") return `${base}/yt-dlp_linux_aarch64`;
  }
  throw new Error("This platform is not supported by the yt-dlp binary.");
}

async function downloadBinary(log) {
  await fs.mkdir(HOME_DIR, { recursive: true });
  const tmpPath = `${BINARY_PATH}.${process.pid}.tmp`;
  const timeout = withTimeout(BINARY_TIMEOUT);
  log?.("Downloading yt-dlp from GitHub...");

  try {
    const response = await fetch(binaryUrl(), {
      redirect: "follow",
      signal: timeout.signal,
      headers: { "User-Agent": "ClipSave" },
    });

    const finalUrl = new URL(response.url);
    const okHost =
      finalUrl.protocol === "https:" &&
      (finalUrl.hostname === "github.com" ||
        finalUrl.hostname.endsWith(".githubusercontent.com"));
    if (!okHost) throw new Error("Unexpected yt-dlp download destination.");
    if (!response.ok || !response.body) {
      throw new Error(`yt-dlp download failed (HTTP ${response.status}).`);
    }

    let total = 0;
    const limiter = new Transform({
      transform(chunk, _enc, cb) {
        total += chunk.length;
        if (total > BINARY_MAX_BYTES) return cb(new Error("yt-dlp file too large."));
        cb(null, chunk);
      },
    });

    await pipeline(
      Readable.fromWeb(response.body),
      limiter,
      createWriteStream(tmpPath, { mode: 0o755 })
    );
    if (!total) throw new Error("yt-dlp download was empty.");
    if (process.platform !== "win32") await fs.chmod(tmpPath, 0o755);
    await fs.rename(tmpPath, BINARY_PATH);
    log?.(`yt-dlp ready (${(total / 1048576).toFixed(1)} MB).`);
  } catch (error) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw error;
  } finally {
    timeout.clear();
  }
}

let binaryPromise = null;

export function getBinary(log) {
  if (!binaryPromise) {
    binaryPromise = (async () => {
      if (process.env.YT_DLP_PATH) {
        await fs.access(BINARY_PATH);
        return BINARY_PATH;
      }
      let stat = null;
      try {
        stat = await fs.stat(BINARY_PATH);
      } catch {
        /* not downloaded yet */
      }
      const fresh = stat && Date.now() - stat.mtimeMs < BINARY_MAX_AGE_MS;
      if (!fresh) {
        try {
          await downloadBinary(log);
        } catch (error) {
          if (!stat) throw error; // keep using the old binary if refresh fails
          log?.(`Could not refresh yt-dlp: ${errorMessage(error)}`);
        }
      }
      return BINARY_PATH;
    })().catch((error) => {
      binaryPromise = null;
      throw error;
    });
  }
  return binaryPromise;
}

let capsPromise = null;
async function getCaps(log) {
  if (!capsPromise) {
    capsPromise = (async () => {
      try {
        const bin = await getBinary(log);
        const { stdout } = await runProcess(bin, ["--help"], { timeout: 30_000 });

        let impersonate = false;
        if (stdout.includes("--impersonate")) {
          const t = await runProcess(bin, ["--list-impersonate-targets"], { timeout: 30_000 });
          impersonate = `${t.stdout}\n${t.stderr}`
            .split(/\r?\n/)
            .some((line) => /^\s*chrome/i.test(line) && !/unavailable/i.test(line));
        }

        return {
          jsRuntimes: stdout.includes("--js-runtimes"),
          remoteComponents: stdout.includes("--remote-components"),
          impersonate,
        };
      } catch {
        return { jsRuntimes: false, remoteComponents: false, impersonate: false };
      }
    })();
  }
  return capsPromise;
}

let ffmpegPromise = null;
function hasFfmpeg() {
  if (!ffmpegPromise) {
    ffmpegPromise = runProcess("ffmpeg", ["-version"], { timeout: 10_000 })
      .then((r) => r.code === 0)
      .catch(() => false);
  }
  return ffmpegPromise;
}

export async function ffmpegAvailable() {
  return hasFfmpeg();
}

/** Run the one-off checks at server start so the first user doesn't wait for them. */
export async function warmUp(log) {
  await getBinary(log);
  const [caps, ffmpeg] = await Promise.all([getCaps(log), hasFfmpeg()]);
  return { browserMode: !!caps.impersonate, ffmpeg };
}

/* Sites that answered 403 to a plain request but accepted a browser-like one.
 * Remembered for a while so the next save skips the request that is bound to fail. */
const NEEDS_BROWSER = new Map(); // site -> expiry timestamp
const BROWSER_MEMORY_MS = 6 * 60 * 60 * 1000;

function siteKey(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase().split(".").slice(-2).join(".");
  } catch {
    return "";
  }
}

function needsBrowser(rawUrl) {
  const key = siteKey(rawUrl);
  const until = NEEDS_BROWSER.get(key);
  if (!until) return false;
  if (until < Date.now()) {
    NEEDS_BROWSER.delete(key);
    return false;
  }
  return true;
}

/* ------------------------------- the download ----------------------------- */

async function buildPlan(mode, dir, opts, log) {
  const caps = await getCaps(log);
  const ffmpeg = await hasFfmpeg();

  const base = [
    "--ignore-config",
    "--no-warnings",
    "--no-progress",
    "--no-part",
    "--restrict-filenames",
    "--playlist-end",
    String(MAX_ITEMS),
    "--max-filesize",
    `${MAX_FILE_MB}M`,
    "--socket-timeout",
    "20",
    "--retries",
    "2",
    "--fragment-retries",
    "2",
    "--concurrent-fragments",
    "8",
    "--write-info-json",
    "--no-write-playlist-metafiles",
    "--cache-dir",
    CACHE_DIR,
    "--output",
    path.join(dir, "%(autonumber)s_%(id).60s.%(ext)s"),
  ];

  if (opts.noPlaylist) base.push("--no-playlist");
  if (PROXY) base.push("--proxy", PROXY);
  if (COOKIES_FILE) base.push("--cookies", COOKIES_FILE);
  if (EXTRA_ARGS) base.push(...EXTRA_ARGS.split(/\s+/).filter(Boolean));

  // Newer yt-dlp needs a JS runtime for YouTube; Node is already here.
  const optional = [];
  if (caps.jsRuntimes) optional.push("--js-runtimes", "node");
  if (caps.remoteComponents) optional.push("--remote-components", "ejs:github");

  const h = MAX_HEIGHT;
  let format;
  if (mode === "audio") {
    format = ["-f", "bestaudio[ext=m4a]/bestaudio/best"];
    if (ffmpeg) format.push("-x", "--audio-format", "mp3", "--audio-quality", "5");
  } else if (ffmpeg) {
    format = [
      "-f",
      `bv*[vcodec^=avc1][height<=?${h}]+ba[acodec^=mp4a]/` +
        `b[ext=mp4][height<=?${h}]/bv*[height<=?${h}]+ba/b[height<=?${h}]/b`,
      "--merge-output-format",
      "mp4",
    ];
  } else {
    format = ["-f", `b[ext=mp4][height<=?${h}]/b[height<=?${h}]/b[ext=mp4]/b`];
  }

  return { base, optional, format, caps };
}

async function collectFiles(dir) {
  const names = (await fs.readdir(dir)).sort();
  let info = null;
  const files = [];

  for (const name of names) {
    const full = path.join(dir, name);
    if (name.endsWith(".info.json")) {
      if (!info) {
        try {
          info = JSON.parse(await fs.readFile(full, "utf8"));
        } catch {
          /* ignore unreadable metadata */
        }
      }
      continue;
    }
    if (/\.(part|ytdl|tmp|temp|json)$/i.test(name)) continue;
    const stat = await fs.stat(full).catch(() => null);
    if (!stat?.isFile() || !stat.size) continue;
    files.push({
      path: full,
      name,
      size: stat.size,
      ext: path.extname(name).slice(1).toLowerCase(),
    });
  }
  return { files, info };
}

export async function viaYtDlp(url, mode, dir, opts = {}) {
  const bin = await getBinary(opts.log);
  const plan = await buildPlan(mode, dir, opts, opts.log);

  let useOptional = true;
  let format = plan.format;
  const BROWSER = ["--impersonate", "chrome"];
  let browser = plan.caps.impersonate && needsBrowser(url) ? BROWSER : [];
  if (browser.length) opts.log?.("Using browser mode for this site (it refused plain requests before).");

  const exec = () =>
    runProcess(bin, [
      ...plan.base,
      ...(useOptional ? plan.optional : []),
      ...browser,
      ...format,
      url,
    ]);

  let result = await exec();

  if (
    result.code !== 0 &&
    plan.optional.length &&
    /no such option|unrecognized (arguments|option)|unknown option/i.test(result.stderr)
  ) {
    useOptional = false;
    result = await exec();
  }

  // TikTok (and others) answer 403 when the request doesn't look like a real browser.
  // yt-dlp can mimic Chrome's TLS fingerprint, so try again that way.
  if (
    result.code !== 0 &&
    plan.caps.impersonate &&
    !browser.length &&
    /\b403\b|forbidden|impersonat/i.test(result.stderr)
  ) {
    opts.log?.("The site refused the request (403). Retrying as a browser...");
    browser = BROWSER;
    result = await exec();
    if (result.code === 0) NEEDS_BROWSER.set(siteKey(url), Date.now() + BROWSER_MEMORY_MS);
  }

  if (result.code !== 0 && /requested format is not available/i.test(result.stderr)) {
    format = ["-f", "b/best"];
    result = await exec();
  }

  const collected = await collectFiles(dir);
  const oversized = collected.files.filter((f) => f.size > MAX_FILE_BYTES);
  for (const f of oversized) await fs.rm(f.path, { force: true });

  const files = collected.files
    .filter((f) => f.size <= MAX_FILE_BYTES)
    .slice(0, MAX_ITEMS);

  if (!files.length) {
    const combined = `${result.stderr}\n${result.stdout}`;
    if (oversized.length || /larger than max-?filesize/i.test(combined)) {
      throw new Error(`File exceeds the ${MAX_FILE_MB} MB limit.`);
    }
    const errorLines = result.stderr
      .split(/\r?\n/)
      .filter((l) => /^ERROR/i.test(l.trim()));
    throw new Error(
      (errorLines.length
        ? errorLines.slice(-2).join(" ")
        : result.stderr.trim().slice(-500)) || `yt-dlp exited with code ${result.code}.`
    );
  }

  const info = collected.info || {};
  return {
    source: "yt-dlp",
    files,
    meta: {
      title: cleanText(info.title || info.description, 200),
      uploader: cleanText(info.uploader || info.channel || info.uploader_id, 80),
      site: cleanText(info.extractor_key || info.extractor, 40),
    },
  };
}
