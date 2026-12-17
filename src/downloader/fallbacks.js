import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  BROWSER_UA,
  FB_UA,
  HTTP_TIMEOUT,
  MAX_FILE_BYTES,
  MAX_FILE_MB,
  MAX_ITEMS,
} from "./config.js";
import {
  EXT_BY_TYPE,
  MIME_BY_EXT,
  assertPublicUrl,
  cleanText,
  extFromUrl,
  isVideoUrl,
  withTimeout,
} from "./utils.js";

/* ------------- Direct HTTP download (plain fetch, no third party) --------- */

export async function downloadToFile(rawUrl, dir, { headers = {}, name = "media" } = {}) {
  await assertPublicUrl(rawUrl);
  await fs.mkdir(dir, { recursive: true });

  const timeout = withTimeout(HTTP_TIMEOUT);
  let target = null;

  try {
    const response = await fetch(rawUrl, {
      redirect: "follow",
      signal: timeout.signal,
      headers: { "User-Agent": BROWSER_UA, Accept: "*/*", ...headers },
    });
    await assertPublicUrl(response.url || rawUrl);

    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);

    const type = (response.headers.get("content-type") || "")
      .split(";")[0]
      .trim()
      .toLowerCase();

    let ext = EXT_BY_TYPE[type];
    if (!ext && (!type || type.endsWith("octet-stream"))) {
      const fromUrl = extFromUrl(response.url || rawUrl);
      if (MIME_BY_EXT[fromUrl]) ext = fromUrl;
    }
    if (!ext) throw new Error("That link is not a media file.");

    const length = Number(response.headers.get("content-length") || 0);
    if (length > MAX_FILE_BYTES) throw new Error(`File exceeds the ${MAX_FILE_MB} MB limit.`);

    target = path.join(dir, `${name}.${ext}`);

    let total = 0;
    const limiter = new Transform({
      transform(chunk, _e, cb) {
        total += chunk.length;
        if (total > MAX_FILE_BYTES) {
          return cb(new Error(`File exceeds the ${MAX_FILE_MB} MB limit.`));
        }
        cb(null, chunk);
      },
    });

    await pipeline(Readable.fromWeb(response.body), limiter, createWriteStream(target));
    if (!total) throw new Error("The downloaded file is empty.");

    return { path: target, name: path.basename(target), size: total, ext };
  } catch (error) {
    if (target) await fs.rm(target, { force: true }).catch(() => {});
    throw error;
  } finally {
    timeout.clear();
  }
}

export async function viaDirect(url, dir) {
  const file = await downloadToFile(url, dir, { name: "1_direct" });
  return {
    source: "direct",
    files: [file],
    meta: { title: "", uploader: "", site: new URL(url).hostname },
  };
}

/* --------------- X / Twitter: public syndication (embed) endpoint ---------- */

export function getTweetId(url) {
  const m = url.match(
    /^https?:\/\/(?:[\w-]+\.)?(?:twitter|x|fxtwitter|vxtwitter|fixupx)\.com\/[^/]+\/status(?:es)?\/(\d+)/i
  );
  return m ? m[1] : null;
}

export async function viaTwitter(url, dir) {
  const id = getTweetId(url);
  if (!id) throw new Error("Not a tweet link.");

  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
  const timeout = withTimeout(30_000);
  let data;

  try {
    const res = await fetch(
      `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${token}`,
      { signal: timeout.signal, headers: { "User-Agent": BROWSER_UA } }
    );
    if (!res.ok) throw new Error(`Tweet lookup failed (HTTP ${res.status}).`);
    data = await res.json();
  } finally {
    timeout.clear();
  }

  const sources = [];
  for (const media of data?.mediaDetails || []) {
    if (media.type === "photo" && media.media_url_https) {
      sources.push(`${media.media_url_https}?name=orig`);
      continue;
    }
    const best = (media.video_info?.variants || [])
      .filter((v) => v.content_type === "video/mp4")
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
    if (best?.url) sources.push(best.url);
  }
  if (!sources.length) throw new Error("No media found in that post.");

  const files = [];
  for (const [i, src] of sources.slice(0, MAX_ITEMS).entries()) {
    files.push(await downloadToFile(src, dir, { name: `${i + 1}_tweet` }));
  }

  return {
    source: "twitter-embed",
    files,
    meta: {
      title: cleanText(data?.text, 200),
      uploader: cleanText(data?.user?.screen_name ? `@${data.user.screen_name}` : "", 80),
      site: "X",
    },
  };
}

/* ----------- Open Graph tags: last resort for pages with previews --------- */

function decodeEntities(value) {
  return String(value)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x2F;/gi, "/");
}

export function parseMeta(html) {
  const map = new Map();
  for (const tag of html.match(/<meta\s[^>]*>/gi) || []) {
    const attrs = {};
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? "");
    }
    const key = (attrs.property || attrs.name || "").toLowerCase();
    if (key && attrs.content && !map.has(key)) map.set(key, attrs.content);
  }
  return map;
}

async function readTextCapped(response, cap) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let out = "";
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      out += decoder.decode(value, { stream: true });
      if (total >= cap) {
        await reader.cancel();
        break;
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* already released */
    }
  }
  return out;
}

export async function viaOpenGraph(url, dir) {
  await assertPublicUrl(url);
  const timeout = withTimeout(30_000);
  let html;
  let finalUrl = url;

  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: timeout.signal,
      headers: { "User-Agent": FB_UA, Accept: "text/html,*/*" },
    });
    await assertPublicUrl(res.url || url);
    finalUrl = res.url || url;
    if (!res.ok || !res.body) throw new Error(`Page request failed (HTTP ${res.status}).`);
    html = await readTextCapped(res, 2 * 1024 * 1024);
  } finally {
    timeout.clear();
  }

  const meta = parseMeta(html);

  const resolve = (values) =>
    [...new Set(values.filter(Boolean))]
      .map((v) => {
        try {
          return new URL(v, finalUrl).toString();
        } catch {
          return null;
        }
      })
      .filter(Boolean);

  const videoCandidates = resolve([
    meta.get("og:video:secure_url"),
    meta.get("og:video:url"),
    meta.get("og:video"),
    meta.get("twitter:player:stream"),
  ]);
  const imageCandidates = resolve([
    meta.get("og:image:secure_url"),
    meta.get("og:image"),
    meta.get("twitter:image"),
  ]);

  const info = {
    title: cleanText(meta.get("og:title"), 200),
    uploader: "",
    site: cleanText(meta.get("og:site_name") || new URL(finalUrl).hostname, 40),
  };

  const tryCandidates = async (list) => {
    for (const candidate of list) {
      try {
        const file = await downloadToFile(candidate, dir, {
          name: "1_og",
          headers: { Referer: finalUrl },
        });
        return { source: "opengraph", files: [file], meta: info };
      } catch {
        /* try the next candidate */
      }
    }
    return null;
  };

  const video = await tryCandidates(videoCandidates);
  if (video) return video;

  // A video post's og:image is only its cover picture. Saving that as if it were the
  // video is the bug users noticed, so for video pages we stop here instead.
  const isVideoPage =
    videoCandidates.length > 0 ||
    /^video/i.test(meta.get("og:type") || "") ||
    meta.get("twitter:card") === "player" ||
    isVideoUrl(url) ||
    isVideoUrl(finalUrl);
  if (isVideoPage) {
    throw new Error("Only a preview image is available for this video, so it was not saved.");
  }

  const image = await tryCandidates(imageCandidates);
  if (image) return image;

  throw new Error("No downloadable media found on that page.");
}
