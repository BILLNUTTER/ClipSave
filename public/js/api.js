export class ApiError extends Error {
  constructor(message, status, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}

/**
 * Where the API lives. Empty means "same site as this page" (the Heroku-only setup).
 * On Vercel, scripts/build-vercel.js writes the Heroku address into /config.js.
 */
const BASE = String(globalThis.CLIPSAVE?.api || "").replace(/\/$/, "");
const CROSS_SITE = BASE !== "";

export const apiUrl = (path) => `${BASE}/api${path}`;

/** A random id kept in this browser, sent with every request so saves belong to this visitor. */
let memoryId = "";
function visitorId() {
  try {
    let id = localStorage.getItem("cs_vid");
    if (!/^[a-f0-9]{32}$/.test(id || "")) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem("cs_vid", id);
    }
    return id;
  } catch {
    // Storage blocked (private mode): keep one id for this page visit.
    memoryId ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    return memoryId;
  }
}

let onUnauthorized = () => {};

/** Called when a protected request comes back 401 (session ended). */
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

export async function api(path, { method = "GET", body, quiet401 = false } = {}) {
  let res;
  try {
    res = await fetch(apiUrl(path), {
      method,
      credentials: CROSS_SITE ? "omit" : "same-origin",
      headers: { "X-Visitor-Id": visitorId(), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("Can't reach ClipSave. Check your connection and try again.", 0);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }

  if (!res.ok) {
    if (res.status === 401 && !quiet401) onUnauthorized();
    throw new ApiError(data?.error || `Something went wrong (${res.status}). Try again.`, res.status, data?.fields);
  }
  return data;
}
