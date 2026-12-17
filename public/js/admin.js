import { api, setUnauthorizedHandler } from "./api.js";
import { $, clear, formatBytes, formatDate, h, toast } from "./ui.js";

const root = $("#admin-root");

const state = { tab: "downloads", page: 1, q: "", accounts: false };

setUnauthorizedHandler(() => renderLogin("Your admin session ended. Sign in again."));

/* ------------------------------ Sign-in ------------------------------ */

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
          renderDashboard();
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
    h("div", { class: "admin-login" }, h("div", { class: "sheet" }, h("h1", {}, "ClipSave admin"), form))
  );
  key.focus();
}

/* ----------------------------- Dashboard ----------------------------- */

async function renderDashboard() {
  const stats = h("dl", { class: "stats" });
  const content = h("div", {});

  clear(root).append(
    h(
      "header",
      { class: "admin-bar" },
      h("span", { class: "brand" }, h("span", { class: "brand-mark", "aria-hidden": "true" }), "ClipSave admin"),
      h(
        "button",
        {
          class: "btn btn-bar",
          type: "button",
          onclick: async () => {
            await api("/admin/logout", { method: "POST", quiet401: true }).catch(() => {});
            renderLogin();
          },
        },
        "Sign out"
      )
    ),
    h("main", { class: "admin-wrap" }, stats, content)
  );

  // Stats first: they say whether accounts are on, which decides which tabs exist.
  await loadStats(stats);
  if (!state.accounts) state.tab = "downloads";
  loadTab(content);
}

async function loadStats(el) {
  try {
    const s = await api("/admin/stats");
    state.accounts = !!s.accounts;
    const item = (label, value) => h("div", { class: "stat" }, h("dt", {}, label), h("dd", {}, String(value)));
    const people = s.accounts
      ? [
          item("Users", s.users.total),
          item("New in 24 hours", s.users.today),
          item("New in 7 days", s.users.week),
          item("Suspended", s.users.suspended),
        ]
      : [item("Visitors in 24 hours", s.visitors.today), item("Visitors in 7 days", s.visitors.week)];
    clear(el).append(
      ...people,
      item("Saves in 24 hours", s.downloads.today),
      item("Failed in 24 hours", s.downloads.failedToday),
      item("Saves, all time", s.downloads.total)
    );
    if (s.topHosts.length) {
      el.after(
        $("#top-sites") ||
          h("p", { id: "top-sites", class: "sites-list" }, "Most saved from, last 7 days: ", s.topHosts.map((x) => `${x.host} (${x.count})`).join(", "))
      );
    }
  } catch (err) {
    clear(el).append(h("p", { class: "form-error" }, err.message));
  }
}

function tabsBar(content) {
  const mk = (name, label) =>
    h(
      "button",
      {
        class: "tab",
        type: "button",
        role: "tab",
        "aria-selected": String(state.tab === name),
        onclick: () => {
          state.tab = name;
          state.page = 1;
          state.q = "";
          loadTab(content);
        },
      },
      label
    );

  const bar = h(
    "div",
    { class: "toolbar" },
    h("div", { class: "tabs", role: "tablist" }, ...(state.accounts ? [mk("users", "Users")] : []), mk("downloads", "Recent saves"))
  );

  if (state.tab === "users") {
    const search = h("input", {
      type: "search",
      placeholder: "Search email or phone",
      "aria-label": "Search users",
      value: state.q,
      onkeydown: (e) => {
        if (e.key === "Enter") {
          state.q = search.value.trim();
          state.page = 1;
          loadTab(content);
        }
      },
    });
    bar.append(search);
  }
  return bar;
}

function pager(content, data) {
  return h(
    "div",
    { class: "pager" },
    h("button", { class: "btn btn-small", type: "button", disabled: data.page <= 1, onclick: () => { state.page--; loadTab(content); } }, "Previous"),
    h("span", {}, `Page ${data.page} of ${data.pages} (${data.total} total)`),
    h("button", { class: "btn btn-small", type: "button", disabled: data.page >= data.pages, onclick: () => { state.page++; loadTab(content); } }, "Next")
  );
}

async function loadTab(content) {
  clear(content).append(tabsBar(content), h("p", {}, "Loading..."));
  try {
    const qs = new URLSearchParams({ page: state.page });
    if (state.tab === "users" && state.q) qs.set("q", state.q);
    const data = await api(`/admin/${state.tab}?${qs}`);
    const body = state.tab === "users" ? usersTable(content, data) : downloadsTable(data);
    clear(content).append(tabsBar(content), body, pager(content, data));
  } catch (err) {
    clear(content).append(tabsBar(content), h("p", { class: "form-error", role: "alert" }, err.message));
  }
}

function usersTable(content, data) {
  if (!data.users.length) return h("p", {}, state.q ? "No users match that search." : "No users yet.");

  const rows = data.users.map((u) => {
    const suspended = u.status === "suspended";
    return h(
      "tr",
      {},
      h("td", {}, u.email),
      h("td", {}, u.phone),
      h("td", {}, formatDate(u.createdAt)),
      h("td", {}, formatDate(u.lastLoginAt)),
      h("td", {}, String(u.downloads)),
      h("td", { class: suspended ? "bad" : "ok" }, suspended ? "Suspended" : "Active"),
      h(
        "td",
        {},
        h(
          "div",
          { class: "actions" },
          h(
            "button",
            {
              class: "btn btn-small",
              type: "button",
              onclick: async () => {
                try {
                  await api(`/admin/users/${u.id}`, { method: "PATCH", body: { status: suspended ? "active" : "suspended" } });
                  toast(suspended ? "Account reactivated." : "Account suspended.");
                  loadTab(content);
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
              class: "btn btn-small btn-danger",
              type: "button",
              onclick: async () => {
                if (!confirm(`Delete ${u.email} and their save history? This can't be undone.`)) return;
                try {
                  await api(`/admin/users/${u.id}`, { method: "DELETE" });
                  toast("Account deleted.");
                  loadTab(content);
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
    { class: "table-wrap" },
    h(
      "table",
      {},
      h("thead", {}, h("tr", {}, ["Email", "Phone", "Joined", "Last login", "Saves", "Status", ""].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", {}, rows)
    )
  );
}

function downloadsTable(data) {
  if (!data.downloads.length) return h("p", {}, "No saves yet.");

  const rows = data.downloads.map((d) =>
    h(
      "tr",
      {},
      h("td", {}, formatDate(d.createdAt)),
      h("td", {}, d.user || (d.visitor ? `Visitor ${d.visitor}` : "Unknown")),
      h("td", {}, d.host || "unknown"),
      h("td", { class: "wrap" }, d.url || ""),
      h("td", { class: d.status === "ok" ? "ok" : "bad", title: d.error || "" }, d.status === "ok" ? "Saved" : "Failed"),
      h("td", {}, d.status === "ok" ? `${d.files} file${d.files === 1 ? "" : "s"}, ${formatBytes(d.bytes)}` : ""),
      h("td", {}, d.source || ""),
      h("td", {}, d.durationMs ? `${(d.durationMs / 1000).toFixed(1)} s` : "")
    )
  );

  return h(
    "div",
    { class: "table-wrap" },
    h(
      "table",
      {},
      h("thead", {}, h("tr", {}, ["When", state.accounts ? "User" : "Visitor", "Site", "Link", "Result", "Files", "Method", "Time"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", {}, rows)
    )
  );
}

/* ------------------------------- Start ------------------------------- */

try {
  await api("/admin/me", { quiet401: true });
  renderDashboard();
} catch {
  renderLogin();
}
