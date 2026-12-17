import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeFakeYtDlp } from "../test-support/fake-ytdlp.js";

// NOTE: keep every import of ../src/downloader/* dynamic, so YT_DLP_PATH is set before the config is read.
const skip = process.platform === "win32" ? "uses a shell-script stand-in for yt-dlp" : false;

test("403 with no impersonation support: fails once, with a clear error", { skip }, async () => {
  const fake = await writeFakeYtDlp({ targets: "Client  OS  Source\n----\nChrome-136  Macos-15  (unavailable)" });
  process.env.YT_DLP_PATH = fake.file;
  const { viaYtDlp } = await import("../src/downloader/ytdlp.js");

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "clipsave-out-"));
  await assert.rejects(() => viaYtDlp("https://vt.tiktok.com/ZSabc/", "video", dir, {}), /403/);

  const downloads = (await fake.calls()).filter((c) => c.includes("--output"));
  assert.equal(downloads.length, 1, "no pointless retry when impersonation isn't available");
});

test("a 403 shows the user a blocking message, not 'broken or private'", async () => {
  const { friendlyError } = await import("../src/downloader/download.js");
  const msg = friendlyError(new Error("ytdlp: ERROR: [TikTok] 1: Unable to download webpage: HTTP Error 403: Forbidden"));
  assert.match(msg, /blocking our server/);
});
