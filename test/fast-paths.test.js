import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeFakeYtDlp } from "../test-support/fake-ytdlp.js";

// NOTE: keep every import of ../src/downloader/* dynamic, so YT_DLP_PATH is set before the config is read.
const skip = process.platform === "win32" ? "uses a shell-script stand-in for yt-dlp" : false;
const MP4 = Buffer.from("00000018667479706d703432", "hex");

const TWEET = {
  text: "hello",
  user: { screen_name: "someone" },
  mediaDetails: [
    {
      type: "video",
      video_info: {
        variants: [
          { content_type: "video/mp4", bitrate: 832000, url: "https://video.twimg.com/low.mp4" },
          { content_type: "video/mp4", bitrate: 2176000, url: "https://video.twimg.com/high.mp4" },
          { content_type: "application/x-mpegURL", url: "https://video.twimg.com/playlist.m3u8" },
        ],
      },
    },
  ],
};

function fakeNetwork({ tweetOk }) {
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.startsWith("https://cdn.syndication.twimg.com/tweet-result")) {
      return tweetOk
        ? new Response(JSON.stringify(TWEET), { headers: { "content-type": "application/json" } })
        : new Response("gone", { status: 404 });
    }
    if (u === "https://video.twimg.com/high.mp4") return new Response(MP4, { headers: { "content-type": "video/mp4" } });
    return new Response("nope", { status: 404 });
  };
}

test("tweet: saved via X's embed endpoint, yt-dlp never started, files moved into place", { skip }, async () => {
  const fake = await writeFakeYtDlp({ targets: "Chrome-136  Macos-15  curl_cffi" });
  process.env.YT_DLP_PATH = fake.file;
  const dns = (await import("node:dns/promises")).default;
  dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const realFetch = globalThis.fetch;
  fakeNetwork({ tweetOk: true });
  try {
    const { download } = await import("../src/downloader/download.js");
    const out = await fs.mkdtemp(path.join(os.tmpdir(), "clipsave-out-"));
    const log = [];
    const result = await download("https://x.com/someone/status/1234567890123456789", { outDir: out, mode: "video", log: (m) => log.push(m) });

    assert.equal(result.source, "twitter-embed");
    assert.equal(result.files.length, 1);
    assert.equal(path.dirname(result.files[0].path), out);
    assert.ok((await fs.stat(result.files[0].path)).size > 0);
    assert.equal((await fake.calls()).filter((c) => c.includes("--output")).length, 0, "yt-dlp was not started");
    assert.ok(log.some((m) => /twitter worked in \d/.test(m)));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("tweet whose embed lookup fails: falls back to yt-dlp", { skip }, async () => {
  const fake = await writeFakeYtDlp({ targets: "Chrome-136  Macos-15  curl_cffi" });
  process.env.YT_DLP_PATH = fake.file;
  const dns = (await import("node:dns/promises")).default;
  dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const realFetch = globalThis.fetch;
  fakeNetwork({ tweetOk: false });
  try {
    const { download } = await import("../src/downloader/download.js");
    const out = await fs.mkdtemp(path.join(os.tmpdir(), "clipsave-out-"));
    const log = [];
    const result = await download("https://x.com/someone/status/1234567890123456789", { outDir: out, mode: "video", log: (m) => log.push(m) });
    assert.equal(result.source, "yt-dlp");
    assert.ok(log.findIndex((m) => /Trying twitter/.test(m)) < log.findIndex((m) => /Trying ytdlp/.test(m)));
  } finally {
    globalThis.fetch = realFetch;
  }
});
