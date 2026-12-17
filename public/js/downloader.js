import { api, apiUrl } from "./api.js";
import { $, clear, formatBytes, formatDate, h } from "./ui.js";

const form = $("#paste-form");
const input = $("#url");
const saveBtn = $("#save-btn");
const errorEl = $("#paste-error");
const jobEl = $("#job");

// Check often at first (most saves finish in a few seconds), then back off.
const pollDelay = (elapsedMs) => (elapsedMs < 8000 ? 400 : elapsedMs < 30000 ? 800 : 1500);
const GIVE_UP_MS = 4 * 60 * 1000;

let running = false;

function setRunning(on) {
  running = on;
  saveBtn.disabled = on;
  saveBtn.textContent = on ? "Saving..." : "Save";
}

function showWorking(text) {
  clear(jobEl).append(
    h(
      "div",
      { class: "working", role: "status" },
      h("p", {}, text),
      h("div", { class: "bar-track", "aria-hidden": "true" }, h("div", { class: "bar-fill" }))
    )
  );
}

function showFailed(message) {
  clear(jobEl).append(
    h("div", { class: "failed", role: "alert" }, h("strong", {}, "That didn't work"), h("p", {}, message))
  );
}

const fileUrl = (job, file, query = "") => `${apiUrl(`/downloads/${job.id}/files/${file.index}`)}?k=${job.key}${query}`;

function filePreview(job, file) {
  const src = fileUrl(job, file);
  if (file.kind === "video") return h("video", { src, controls: true, playsInline: true, preload: "metadata" });
  if (file.kind === "image") return h("img", { src, alt: "Preview of the saved photo" });
  if (file.kind === "audio") return h("audio", { src, controls: true, preload: "metadata" });
  return h("p", { class: "file-size" }, "No preview for this file type.");
}

function showResult(job) {
  const { meta = {}, files } = job;
  const title = meta?.title || "Your file is ready";
  const byline = [meta?.uploader, meta?.site].filter(Boolean).join(" on ");

  clear(jobEl).append(
    h(
      "div",
      { class: "result" },
      h("div", { class: "result-head" }, h("h2", {}, title), byline && h("p", {}, byline)),
      h(
        "ul",
        { class: "files" },
        files.map((file) =>
          h(
            "li",
            { class: "file" },
            h("div", { class: "file-view" }, filePreview(job, file)),
            h(
              "div",
              { class: "file-info" },
              h("p", { class: "file-name" }, file.name),
              h("p", { class: "file-size" }, formatBytes(file.size)),
              h(
                "a",
                {
                  class: "btn btn-primary",
                  href: fileUrl(job, file, "&dl=1"),
                  download: file.name,
                },
                "Save to device"
              )
            )
          )
        )
      )
    )
  );
  jobEl.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

async function poll(jobId) {
  const started = Date.now();
  while (Date.now() - started < GIVE_UP_MS) {
    await new Promise((r) => setTimeout(r, pollDelay(Date.now() - started)));
    const { job } = await api(`/downloads/${jobId}`);
    if (job.status === "queued") showWorking("Waiting for a free slot...");
    else if (job.status === "running") showWorking("Fetching your file. This can take up to a minute.");
    else return job;
  }
  throw new Error("This is taking too long. Try again in a few minutes.");
}

export async function loadHistory() {
  const wrap = $("#history");
  try {
    const { history } = await api("/downloads/history");
    wrap.hidden = history.length === 0;
    if (history.length) $("#below").hidden = false;
    const list = clear($("#history-list"));
    for (const row of history) {
      list.append(
        h(
          "li",
          {},
          h("span", {}, row.host || "Unknown site", row.mode === "audio" ? " (audio)" : ""),
          h("span", { class: row.status === "ok" ? "ok" : "bad" }, row.status === "ok" ? "Saved" : "Failed"),
          h("span", { class: "when" }, formatDate(row.createdAt))
        )
      );
    }
  } catch {
    wrap.hidden = true;
  }
}

export function initDownloader() {
  $("#paste-btn").addEventListener("click", async () => {
    try {
      input.value = (await navigator.clipboard.readText()).trim();
    } catch {
      errorEl.textContent = "Your browser blocked the paste button. Press Ctrl+V (or long-press) in the box instead.";
    }
    input.focus();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (running) return;
    errorEl.textContent = "";

    const url = input.value.trim();
    if (!/^(https?:\/\/|www\.)\S+/i.test(url)) {
      errorEl.textContent = "Paste a link that starts with http:// or https://.";
      input.focus();
      return;
    }

    const mode = form.elements.mode?.value || $("input[name='mode']:checked").value;
    $("#below").hidden = false;
    setRunning(true);
    showWorking("Starting...");

    try {
      const { job: started } = await api("/downloads", { method: "POST", body: { url, mode } });
      const job = await poll(started.id);
      if (job.status === "done") showResult(job);
      else showFailed(job.error || "We couldn't save that link.");
    } catch (err) {
      showFailed(err.message);
    } finally {
      setRunning(false);
      loadHistory();
    }
  });
}

export function resetDownloader() {
  clear(jobEl);
  input.value = "";
  errorEl.textContent = "";
  setRunning(false);
}
