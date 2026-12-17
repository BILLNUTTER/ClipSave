import { api, setUnauthorizedHandler } from "./api.js";
import { $, clear, formatBytes, formatDate, h, toast } from "./ui.js";

const root = $("#admin-root");

const state = {
  view: "overview", // overview | saves | users
  accounts: false,
  saves: { page: 1, status: "all", q: "" },
  users: { page: 1, q: "" },
};

setUnauthorizedHandler(() => renderLogin("Your admin session ended. Sign in again."));

/* ------------------------------ Helpers ------------------------------ */

const SVG_NS = "http://www.w3.org/2000/svg";
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

const ICONS = {
  overview: "M3 13h7V3H3v10Zm0 8h7v-6H3v6Zm11 0h7V11h-7v10Zm0-18v6h7V3h-7Z",
  saves: "M12 3v12m0 0-4-4m4 4 4-4M5 21h14",
  users: "M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0Zm-12 9c0-3.3 3.6-5 8-5s8 1.7 8 5",
  ok: "m5 12 5 5 9-10",
  fail: "M6 6l12 12M18 6 6 18",
  warn: "M12 8v5m0 4h.01",
};
const icon = (name) =>
  s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, s("path", { d: ICONS[name] }));

const nf = new Intl.NumberFormat();
const TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
})();

function relTime(value) {
  const sec = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (!Number.isFinite(sec)) return "";
  if (sec < 45) return "just now";
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const d = Math.round(hr / 24);
  return d < 7 ? `${d} day${d === 1 ? "" : "s"} ago` : new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const when = (value) => h("span", { title: formatDate(value) }, relTime(value));

/* ------------------------------- Sign-in ------------------------------ */

function renderLogin(notice = "") {
  const error = h("p", { class: "form-error", role: "alert" }, notice);
  const key = h("input", { id: "ak", type: "password", autocomplete: "off", required: true });
  const pw = h("input", { id: "ap", type: "password", autocomplete: "current-password", required: true });
  const submit = h("button", { class: "btn btn-primary btn-wide", type: "submit" }, "Sign in");

  const form = h(
    "form",
    {
      class: "form",
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        error.textContent = "";
        submit.disabled = true;
        try {
          await api("/admin/login", { method: "POST", body: { key: key.value, password: pw.value }, quiet401: true });
          renderShell();
        } catch (err) {
          error.textContent = err.message;
          pw.value = "";
        } finally {
          submit.disabled = false;
        }
      },
    },
    h("div", { class: "field-row" }, h("label", { for: "ak" }, "Admin key"), key),
    h("div", { class: "field-row" }, h("label", { for: "ap" }, "Password"), pw),
    error,
    submit
  );

  clear(root).append(
    h(
      "div",
      { class: "admin-login" },
      h(
        "div",
        { class: "sheet" },
        h("div", { class: "login-brand" }, h("span", { class: "brand-mark", "aria-hidden": "true" }), "ClipSave"),
        h("h1", {}, "Admin sign-in"),
        h("p", { class: "login-sub" }, "Enter the admin key and password from your server settings."),
        form
      )
    )
  );
  key.focus();
}

/* -------------------------------- Shell ------------------------------- */

const main = h("main", { class: "ad-main", id: "ad-main" });

async function renderShell() {
  // Whether accounts are on decides which pages exist, so ask first.
  try {
    const cfg = await api("/config", { quiet401: true });
    state.accounts = !!cfg.accounts;
  } catch {
    state.accounts = false;
  }
  if (!state.accounts && state.view === "users") state.view = "overview";

  const nav = h("nav", { class: "ad-nav", "aria-label": "Admin" });
  const items = [
    ["overview", "Overview"],
    ["saves", "Saves"],
    ...(state.accounts ? [["users", "Users"]] : []),
  ];
  const paint = () => {
    clear(nav).append(
      ...items.map(([id, label]) => {
        const b = h("button", { type: "button", "data-view": id, "aria-current": state.view === id ? "page" : null, onclick: () => go(id) }, label);
        b.prepend(icon(id));
        return b;
      })
    );
  };
  const go = (id) => {
    state.view = id;
    paint();
    renderView();
    window.scrollTo({ top: 0 });
  };
  state.go = go;
  paint();

  const side = h(
    "aside",
    { class: "ad-side" },
    h("span", { class: "brand" }, h("span", { class: "brand-mark", "aria-hidden": "true" }), "ClipSave"),
    nav,
    h(
      "div",
      { class: "ad-foot" },
      h("span", { class: "ad-who" }, "Signed in as admin"),
      h(
        "button",
        {
          type: "button",
          onclick: async () => {
            await api("/admin/logout", { method: "POST", quiet401: true }).catch(() => {});
            renderLogin();
          },
        },
        "Sign out"
      )
    )
  );

  clear(root).append(h("div", { class: "ad-shell" }, side, main));
  renderView();
}

function renderView() {
  clear(main);
  if (state.view === "saves") return renderSaves();
  if (state.view === "users") return renderUsers();
  return renderOverview();
}

function pageHead(title, sub, extra) {
  return h("div", { class: "ad-head" }, h("div", {}, h("h1", {}, title), sub ? h("p", {}, sub) : null), extra || null);
}

/* ------------------------------- Overview ------------------------------ */

async function renderOverview() {
  const refresh = h("button", { class: "ad-btn", type: "button", onclick: () => renderOverview() }, "Refresh");
  const body = h("div", {}, h("p", { class: "ad-skeleton" }, "Loading..."));
  clear(main).append(
    pageHead("Overview", `Updated ${new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}. Days follow your time zone (${TZ}).`, refresh),
    body
  );

  let stats;
  let recent = null;
  try {
    [stats, recent] = await Promise.all([
      api(`/admin/stats?tz=${encodeURIComponent(TZ)}`),
      api("/admin/downloads?page=1").catch(() => null),
    ]);
  } catch (err) {
    clear(body).append(h("p", { class: "ad-error", role: "alert" }, err.message));
    return;
  }

  const d = stats.downloads;
  const successRate = d.today ? Math.round(((d.today - d.failedToday) / d.today) * 100) : null;

  let delta;
  if (!d.previousDay && !d.today) delta = h("span", {}, "No saves yet today");
  else if (!d.previousDay) delta = h("span", {}, "No saves in the 24 hours before");
  else {
    const pct = Math.round(((d.today - d.previousDay) / d.previousDay) * 100);
    delta = h("span", {}, h("span", { class: pct >= 0 ? "k-up" : "k-down" }, `${pct >= 0 ? "+" : ""}${pct}%`), " vs the 24 hours before");
  }

  const kpi = (label, value, note) =>
    h("div", { class: "ad-card ad-kpi" }, h("p", { class: "k-label" }, label), h("p", { class: "k-value" }, value), h("p", { class: "k-note" }, note));

  const people = stats.accounts
    ? kpi("New users, 24 hours", nf.format(stats.users.today), `${nf.format(stats.users.total)} total, ${nf.format(stats.users.suspended)} suspended`)
    : kpi("Visitors, 24 hours", nf.format(stats.visitors.today), `${nf.format(stats.visitors.week)} in the last 7 days`);

  const kpis = h(
    "section",
    { class: "ad-kpis", "aria-label": "Key numbers" },
    kpi("Saves, 24 hours", nf.format(d.today), delta),
    kpi("Success rate, 24 hours", successRate === null ? "n/a" : `${successRate}%`, d.today ? `${nf.format(d.failedToday)} failed of ${nf.format(d.today)}` : "Nothing to measure yet"),
    people,
    kpi("Saves, all time", nf.format(d.total), "Includes failed attempts")
  );

  const chartCard = h("section", { class: "ad-card", "aria-labelledby": "ch-title" });
  buildChart(chartCard, stats.daily);

  const maxHost = Math.max(1, ...stats.topHosts.map((x) => x.count));
  const sites = h(
    "section",
    { class: "ad-card" },
    h("div", { class: "ad-card-head" }, h("div", {}, h("h2", {}, "Top sites"), h("p", { class: "ad-sub" }, "Saves in the last 7 days"))),
    stats.topHosts.length
      ? h(
          "ul",
          { class: "ad-rank" },
          stats.topHosts.map((x) =>
            h(
              "li",
              {},
              h("div", { class: "r-row" }, h("span", { class: "r-name" }, x.host), h("span", { class: "r-count" }, nf.format(x.count))),
              h("div", { class: "r-bar" }, h("b", { style: `width:${Math.max(3, (x.count / maxHost) * 100)}%` }))
            )
          )
        )
      : h("p", { class: "ad-empty" }, "No saves in the last 7 days.")
  );

  const maxErr = Math.max(1, ...stats.topErrors.map((x) => x.count));
  const failures = h(
    "section",
    { class: "ad-card" },
    h("div", { class: "ad-card-head" }, h("div", {}, h("h2", {}, "Common failures"), h("p", { class: "ad-sub" }, "Last 7 days, by error"))),
    stats.topErrors.length
      ? h(
          "ul",
          { class: "ad-rank is-fail" },
          stats.topErrors.map((x) =>
            h(
              "li",
              {},
              h("div", { class: "r-row" }, h("span", { class: "r-name", title: x.error }, x.error.replace(/^ERROR:\s*/, "").slice(0, 120)), h("span", { class: "r-count" }, nf.format(x.count))),
              h("div", { class: "r-bar" }, h("b", { style: `width:${Math.max(3, (x.count / maxErr) * 100)}%` }))
            )
          )
        )
      : h("p", { class: "ad-empty" }, "No failed saves in the last 7 days.")
  );

  const activity = h(
    "section",
    { class: "ad-card" },
    h(
      "div",
      { class: "ad-card-head" },
      h("div", {}, h("h2", {}, "Recent activity"), h("p", { class: "ad-sub" }, "The latest save attempts")),
      h("button", { class: "link-btn", type: "button", onclick: () => state.go("saves") }, "View all saves")
    ),
    recent ? savesTable(recent.downloads.slice(0, 6), { compact: true }) : h("p", { class: "ad-error" }, "Couldn't load recent saves.")
  );

  clear(body).append(kpis, h("div", { class: "ad-grid" }, chartCard, sites), h("div", { class: "ad-grid" }, activity, failures));
}

/* --------------------------------- Chart -------------------------------- */

function buildChart(card, daily) {
  let tableView = false;
  const box = h("div", { class: "chart-box" });
  const toggle = h(
    "button",
    {
      class: "link-btn",
      type: "button",
      onclick: () => {
        tableView = !tableView;
        toggle.textContent = tableView ? "View as chart" : "View as table";
        draw();
      },
    },
    "View as table"
  );

  clear(card).append(
    h(
      "div",
      { class: "ad-card-head" },
      h("div", {}, h("h2", { id: "ch-title" }, "Saves per day"), h("p", { class: "ad-sub" }, "Last 14 days")),
      h(
        "div",
        { style: "display:grid;gap:6px;justify-items:end" },
        h("div", { class: "ad-legend" }, h("span", {}, h("i", { class: "i-good" }), "Saved"), h("span", {}, h("i", { class: "i-bad" }), "Failed")),
        toggle
      )
    ),
    box
  );

  // Fill in days with no saves so the axis is continuous.
  const days = fillDays(daily);
  const total = days.reduce((n, x) => n + x.ok + x.failed, 0);

  function draw() {
    clear(box);
    if (!total) {
      box.append(h("p", { class: "ad-empty" }, "No saves in the last 14 days. They'll appear here once people start using the site."));
      return;
    }
    if (tableView) {
      box.append(
        h(
          "div",
          { class: "ad-table-wrap" },
          h(
            "table",
            { class: "ad-table" },
            h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Day"), h("th", { class: "num", scope: "col" }, "Saved"), h("th", { class: "num", scope: "col" }, "Failed"))),
            h("tbody", {}, [...days].reverse().map((x) => h("tr", {}, h("td", {}, longDay(x.date)), h("td", { class: "num" }, nf.format(x.ok)), h("td", { class: "num" }, nf.format(x.failed)))))
          )
        )
      );
      return;
    }

    const W = Math.max(320, Math.floor(box.clientWidth || card.clientWidth - 40));
    const H = 230;
    const m = { t: 10, r: 6, b: 30, l: 34 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const rawMax = Math.max(...days.map((x) => x.ok + x.failed));
    const step = niceStep(rawMax);
    const max = Math.max(step * 2, Math.ceil(rawMax / step) * step);
    const y = (v) => m.t + ih - (v / max) * ih;
    const slot = iw / days.length;
    const bw = Math.min(24, slot - 6);

    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Saves per day for the last 14 days. ${total} in total.` });
    for (let v = 0; v <= max; v += step) {
      svg.append(s("line", { class: "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }), s("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, nf.format(v)));
    }
    const tip = h("div", { class: "chart-tip", hidden: true });
    const every = slot < 44 ? 2 : 1;

    days.forEach((x, i) => {
      const cx = m.l + slot * i + slot / 2;
      const x0 = cx - bw / 2;
      const okH = (x.ok / max) * ih;
      const badH = (x.failed / max) * ih;
      const base = m.t + ih;
      // Saved sits on the baseline, failed stacks above it with a 2px gap; only the free end is rounded.
      if (x.ok) svg.append(segment(x0, base - okH, bw, okH, "#0aac23", !x.failed));
      if (x.failed) svg.append(segment(x0, base - okH - badH - (x.ok ? 2 : 0), bw, badH, "#dc3c3d", true));
      if ((days.length - 1 - i) % every === 0) svg.append(s("text", { x: cx, y: H - 8, "text-anchor": "middle" }, shortDay(x.date)));

      const hit = s("rect", { class: "hit", x: m.l + slot * i, y: m.t, width: slot, height: ih, tabindex: 0, "aria-label": `${longDay(x.date)}: ${x.ok} saved, ${x.failed} failed` });
      const show = () => {
        clear(tip).append(
          h("strong", {}, longDay(x.date)),
          h("div", {}, h("span", {}, "Saved"), h("span", {}, nf.format(x.ok))),
          h("div", {}, h("span", {}, "Failed"), h("span", {}, nf.format(x.failed)))
        );
        tip.hidden = false;
        tip.style.left = `${Math.min(Math.max(cx - 75, 0), W - 160)}px`;
        tip.style.top = `${Math.max(0, y(x.ok + x.failed) - 86)}px`;
      };
      hit.addEventListener("pointerenter", show);
      hit.addEventListener("focus", show);
      hit.addEventListener("pointerleave", () => (tip.hidden = true));
      hit.addEventListener("blur", () => (tip.hidden = true));
      svg.append(hit);
    });
    box.append(svg, tip);
  }

  draw();
  let last = 0;
  new ResizeObserver(() => {
    const w = box.clientWidth;
    if (w && Math.abs(w - last) > 8 && !tableView) {
      last = w;
      draw();
    }
  }).observe(box);
}

/** A bar segment, square at the bottom and rounded (4px) at the top when it is the free end. */
function segment(x, yTop, w, hgt, fill, roundTop) {
  if (hgt <= 0) return s("g");
  const r = roundTop ? Math.min(4, w / 2, hgt) : 0;
  const d = `M${x},${yTop + r}` + (r ? `Q${x},${yTop} ${x + r},${yTop}` : `L${x},${yTop}`) + `H${x + w - r}` + (r ? `Q${x + w},${yTop} ${x + w},${yTop + r}` : `L${x + w},${yTop}`) + `V${yTop + hgt}H${x}Z`;
  return s("path", { d, fill });
}

function niceStep(max) {
  if (max <= 4) return 1;
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

function ymd(date) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}

function fillDays(daily) {
  const map = new Map(daily.map((x) => [x.date, x]));
  const out = [];
  for (let i = 13; i >= 0; i--) {
    const date = ymd(new Date(Date.now() - i * 86400000));
    out.push(map.get(date) || { date, ok: 0, failed: 0 });
  }
  return out;
}

const asDate = (v) => new Date(`${v}T12:00:00`);
const shortDay = (v) => asDate(v).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const longDay = (v) => asDate(v).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/* --------------------------------- Saves -------------------------------- */

function pillFor(status, error) {
  return status === "ok"
    ? h("span", { class: "ad-pill ok" }, icon("ok"), "Saved")
    : h("span", { class: "ad-pill fail", title: error || "" }, icon("fail"), "Failed");
}

function savesTable(rows, { compact = false } = {}) {
  if (!rows.length) return h("p", { class: "ad-empty" }, "No saves match.");
  const cols = compact ? ["When", "Visitor", "Site", "Result"] : ["When", state.accounts ? "User" : "Visitor", "Site", "Link", "Result", "Files", "Method", "Time"];

  const body = rows.map((r) => {
    const who = r.user || (r.visitor ? `Visitor ${r.visitor}` : "Unknown");
    const cells = [h("td", { class: "dim" }, when(r.createdAt)), h("td", { class: compact ? "dim hide-sm" : "dim" }, who), h("td", { class: "site" }, r.host || "unknown")];
    if (!compact) cells.push(h("td", { class: "link", title: r.url || "" }, r.url || ""));
    cells.push(h("td", {}, pillFor(r.status, r.error)));
    if (!compact) {
      cells.push(
        h("td", { class: "dim" }, r.status === "ok" ? `${r.files} file${r.files === 1 ? "" : "s"}, ${formatBytes(r.bytes)}` : ""),
        h("td", { class: "dim" }, r.source || ""),
        h("td", { class: "dim num" }, r.durationMs ? `${(r.durationMs / 1000).toFixed(1)} s` : "")
      );
    }
    return h("tr", {}, cells);
  });

  return h(
    "div",
    { class: "ad-table-wrap" },
    h(
      "table",
      { class: "ad-table" },
      h("thead", {}, h("tr", {}, cols.map((c) => h("th", { scope: "col", class: c === "Time" ? "num" : compact && c === "Visitor" ? "hide-sm" : null }, c)))),
      h("tbody", {}, body)
    )
  );
}

function pager(st, data, reload) {
  return h(
    "div",
    { class: "ad-pager" },
    h("button", { class: "ad-btn", type: "button", disabled: data.page <= 1, onclick: () => { st.page--; reload(); } }, "Previous"),
    h("span", {}, `Page ${data.page} of ${data.pages} (${nf.format(data.total)} total)`),
    h("button", { class: "ad-btn", type: "button", disabled: data.page >= data.pages, onclick: () => { st.page++; reload(); } }, "Next")
  );
}

function renderSaves() {
  const st = state.saves;
  const results = h("div", {});
  const seg = h("div", { class: "ad-seg", role: "group", "aria-label": "Filter by result" });
  const paintSeg = () =>
    clear(seg).append(
      ...[["all", "All"], ["ok", "Saved"], ["failed", "Failed"]].map(([v, label]) =>
        h("button", { type: "button", "aria-pressed": String(st.status === v), onclick: () => { st.status = v; st.page = 1; paintSeg(); load(); } }, label)
      )
    );
  paintSeg();

  const search = h("input", {
    type: "search",
    placeholder: "Search site or link",
    "aria-label": "Search saves",
    value: st.q,
    onkeydown: (e) => {
      if (e.key === "Enter") {
        st.q = search.value.trim();
        st.page = 1;
        load();
      }
    },
  });

  clear(main).append(
    pageHead("Saves", "Every save attempt, newest first. Links are kept as pasted; files are not stored."),
    h("section", { class: "ad-card" }, h("div", { class: "ad-bar" }, seg, h("div", { class: "ad-search" }, search)), results)
  );

  async function load() {
    clear(results).append(h("p", { class: "ad-skeleton" }, "Loading..."));
    try {
      const qs = new URLSearchParams({ page: st.page });
      if (st.status !== "all") qs.set("status", st.status);
      if (st.q) qs.set("q", st.q);
      const data = await api(`/admin/downloads?${qs}`);
      clear(results).append(savesTable(data.downloads), pager(st, data, load));
    } catch (err) {
      clear(results).append(h("p", { class: "ad-error", role: "alert" }, err.message));
    }
  }
  load();
}

/* --------------------------------- Users -------------------------------- */

function renderUsers() {
  const st = state.users;
  const results = h("div", {});
  const search = h("input", {
    type: "search",
    placeholder: "Search email or phone",
    "aria-label": "Search users",
    value: st.q,
    onkeydown: (e) => {
      if (e.key === "Enter") {
        st.q = search.value.trim();
        st.page = 1;
        load();
      }
    },
  });

  clear(main).append(
    pageHead("Users", "Accounts are switched on, so people sign up before saving."),
    h("section", { class: "ad-card" }, h("div", { class: "ad-bar" }, h("div", { class: "ad-search", style: "margin-left:0" }, search)), results)
  );

  async function load() {
    clear(results).append(h("p", { class: "ad-skeleton" }, "Loading..."));
    try {
      const qs = new URLSearchParams({ page: st.page });
      if (st.q) qs.set("q", st.q);
      const data = await api(`/admin/users?${qs}`);
      clear(results).append(usersTable(data, load), pager(st, data, load));
    } catch (err) {
      clear(results).append(h("p", { class: "ad-error", role: "alert" }, err.message));
    }
  }
  load();
}

function usersTable(data, reload) {
  if (!data.users.length) return h("p", { class: "ad-empty" }, state.users.q ? "No users match that search." : "No users yet.");

  const rows = data.users.map((u) => {
    const suspended = u.status === "suspended";
    return h(
      "tr",
      {},
      h("td", { class: "site" }, u.email),
      h("td", { class: "dim" }, u.phone),
      h("td", { class: "dim" }, formatDate(u.createdAt)),
      h("td", { class: "dim" }, u.lastLoginAt ? when(u.lastLoginAt) : "Never"),
      h("td", { class: "num" }, nf.format(u.downloads)),
      h("td", {}, suspended ? h("span", { class: "ad-pill warn" }, icon("warn"), "Suspended") : h("span", { class: "ad-pill ok" }, icon("ok"), "Active")),
      h(
        "td",
        {},
        h(
          "div",
          { class: "ad-actions" },
          h(
            "button",
            {
              class: "ad-btn",
              type: "button",
              onclick: async () => {
                try {
                  await api(`/admin/users/${u.id}`, { method: "PATCH", body: { status: suspended ? "active" : "suspended" } });
                  toast(suspended ? "Account reactivated." : "Account suspended.");
                  reload();
                } catch (err) {
                  toast(err.message);
                }
              },
            },
            suspended ? "Reactivate" : "Suspend"
          ),
          h(
            "button",
            {
              class: "ad-btn danger",
              type: "button",
              onclick: async () => {
                if (!confirm(`Delete ${u.email} and their save history? This can't be undone.`)) return;
                try {
                  await api(`/admin/users/${u.id}`, { method: "DELETE" });
                  toast("Account deleted.");
                  reload();
                } catch (err) {
                  toast(err.message);
                }
              },
            },
            "Delete"
          )
        )
      )
    );
  });

  return h(
    "div",
    { class: "ad-table-wrap" },
    h(
      "table",
      { class: "ad-table" },
      h("thead", {}, h("tr", {}, ["Email", "Phone", "Joined", "Last login", "Saves", "Status", ""].map((t) => h("th", { scope: "col", class: t === "Saves" ? "num" : null }, t)))),
      h("tbody", {}, rows)
    )
  );
}

/* --------------------------------- Start -------------------------------- */

try {
  await api("/admin/me", { quiet401: true });
  renderShell();
} catch {
  renderLogin();
}
