import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeFakeYtDlp } from "../test-support/fake-ytdlp.js";

const skip = process.platform === "win32" ? "uses a shell-script stand-in for yt-dlp" : false;

test("403 from the site: retries as a browser and succeeds", { skip }, async () => {
  const fake = await writeFakeYtDlp({
    targets: "Client       OS        Source\n----\nChrome-136   Macos-15  curl_cffi\nSafari-18    Ios-18    (unavailable)",
  });
  process.env.YT_DLP_PATH = fake.file;
  const { viaYtDlp } = await import("../src/downloader/ytdlp.js");

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "clipsave-out-"));
  const messages = [];
  const result = await viaYtDlp("https://vt.tiktok.com/ZSabc/", "video", dir, { log: (m) => messages.push(m) });

  assert.equal(result.files.length, 1);
  assert.equal(result.files[0].ext, "mp4");

  const downloads = (await fake.calls()).filter((c) => c.includes("--output"));
  assert.equal(downloads.length, 2, "one plain attempt, one impersonated attempt");
  assert.ok(!downloads[0].includes("--impersonate"));
  assert.deepEqual(downloads[1].slice(downloads[1].indexOf("--impersonate"), downloads[1].indexOf("--impersonate") + 2), ["--impersonate", "chrome"]);
  assert.ok(messages.some((m) => /403/.test(m)));

  // Next save on the same site goes straight to browser mode: no request that is bound to fail.
  const again = await viaYtDlp("https://www.tiktok.com/@a/video/2", "video", dir, { log: (m) => messages.push(m) });
  assert.equal(again.files.length, 1);
  const all = (await fake.calls()).filter((c) => c.includes("--output"));
  assert.equal(all.length, 3, "the second save needed only one yt-dlp run, not two");
  assert.ok(all[2].includes("--impersonate"));
  assert.ok(messages.some((m) => /browser mode for this site/i.test(m)));
});
