import test, { after, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { viaOpenGraph } from "../src/downloader/fallbacks.js";
import { isVideoUrl } from "../src/downloader/utils.js";
import { friendlyError } from "../src/downloader/download.js";

const realFetch = globalThis.fetch;
const realLookup = dns.lookup;
let dir;

const MP4 = Buffer.from("00000018667479706d703432", "hex");
const JPG = Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9", "hex");

// Pretend the network: `routes` maps a URL to { type, body, status }.
function fakeNetwork(routes) {
  globalThis.fetch = async (url) => {
    const r = routes[String(url)];
    if (!r) return new Response("not found", { status: 404 });
    return new Response(r.body, { status: r.status || 200, headers: { "content-type": r.type } });
  };
}

const page = (metaTags) =>
  ({ type: "text/html", body: `<html><head>${metaTags}</head><body></body></html>` });

before(async () => {
  dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "clipsave-og-"));
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
after(async () => {
  dns.lookup = realLookup;
  await fs.rm(dir, { recursive: true, force: true });
});

test("video page whose video is blocked: fails instead of saving the cover image", async () => {
  fakeNetwork({
    "https://www.tiktok.com/@a/video/1": page(
      '<meta property="og:video" content="https://cdn.example.net/v.mp4">' +
        '<meta property="og:image" content="https://cdn.example.net/cover.jpg">'
    ),
    "https://cdn.example.net/v.mp4": { status: 403, type: "text/plain", body: "denied" },
    "https://cdn.example.net/cover.jpg": { type: "image/jpeg", body: JPG },
  });
  await assert.rejects(
    () => viaOpenGraph("https://www.tiktok.com/@a/video/1", path.join(dir, "a")),
    /preview image/
  );
});

test("video link with only an og:image (no og:video tag) also fails", async () => {
  fakeNetwork({
    "https://www.instagram.com/reel/abc/": page('<meta property="og:image" content="https://cdn.example.net/cover.jpg">'),
    "https://cdn.example.net/cover.jpg": { type: "image/jpeg", body: JPG },
  });
  await assert.rejects(() => viaOpenGraph("https://www.instagram.com/reel/abc/", path.join(dir, "b")), /preview image/);
});

test("when the video can be fetched, the video is saved (not the cover)", async () => {
  fakeNetwork({
    "https://www.tiktok.com/@a/video/2": page(
      '<meta property="og:video" content="https://cdn.example.net/v.mp4">' +
        '<meta property="og:image" content="https://cdn.example.net/cover.jpg">'
    ),
    "https://cdn.example.net/v.mp4": { type: "video/mp4", body: MP4 },
    "https://cdn.example.net/cover.jpg": { type: "image/jpeg", body: JPG },
  });
  const result = await viaOpenGraph("https://www.tiktok.com/@a/video/2", path.join(dir, "c"));
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0].ext, "mp4");
});

test("a genuine photo page still saves its image", async () => {
  fakeNetwork({
    "https://example.com/photo-post": page('<meta property="og:image" content="https://cdn.example.net/pic.jpg">'),
    "https://cdn.example.net/pic.jpg": { type: "image/jpeg", body: JPG },
  });
  const result = await viaOpenGraph("https://example.com/photo-post", path.join(dir, "d"));
  assert.equal(result.files[0].ext, "jpg");
});

test("og:type video marks a page as video even on an unfamiliar site", async () => {
  fakeNetwork({
    "https://videos.example.org/watch-me": page(
      '<meta property="og:type" content="video.other"><meta property="og:image" content="https://cdn.example.net/cover.jpg">'
    ),
    "https://cdn.example.net/cover.jpg": { type: "image/jpeg", body: JPG },
  });
  await assert.rejects(() => viaOpenGraph("https://videos.example.org/watch-me", path.join(dir, "e")), /preview image/);
});

test("isVideoUrl recognises video links and leaves photo links alone", () => {
  for (const u of [
    "https://www.tiktok.com/@user/video/7300000000000000001",
    "https://vm.tiktok.com/ZMabc123/",
    "https://www.instagram.com/reel/Cabc123/",
    "https://www.facebook.com/reel/123456",
    "https://www.facebook.com/somepage/videos/123456/",
    "https://fb.watch/abc/",
    "https://youtu.be/dQw4w9WgXcQ",
  ]) assert.ok(isVideoUrl(u), u);
  for (const u of [
    "https://www.instagram.com/p/Cabc123/",
    "https://www.tiktok.com/@user/photo/7300000000000000001",
    "https://example.com/photo-post",
  ]) assert.ok(!isVideoUrl(u), u);
});

test("the user sees a clear message for the preview-only case", () => {
  assert.match(
    friendlyError(new Error("ytdlp: ERROR: login required | opengraph: Only a preview image is available for this video, so it was not saved.")),
    /couldn't get the video itself/
  );
});
