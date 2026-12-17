import { api, setUnauthorizedHandler } from "./api.js";
import { initDownloader, loadHistory, resetDownloader } from "./downloader.js";
import { $, clear, h } from "./ui.js";

const guestView = $("#view-guest");
const appView = $("#view-app");
const below = $("#below");
const barActions = $("#bar-actions");

let config = { accounts: false };
try {
  config = await api("/config", { quiet401: true });
} catch {
  /* keep the open-access default */
}

initDownloader();

if (!config.accounts) {
  /* Open access: no sign-up, no log-in. Show the paste box straight away. */
  document.body.classList.add("is-public");
  guestView.remove();
  appView.hidden = false;
  loadHistory(); // reveals the section if this visitor has earlier saves
} else {
  /* Accounts switched on (REQUIRE_ACCOUNTS=true): the sign-up / log-in flow. */
  const { initAuth, selectTab } = await import("./auth.js");

  const renderBar = (user) => {
    clear(barActions);
    if (user) {
      barActions.append(
        h("span", { class: "who", title: user.email }, user.email),
        h("button", { class: "btn btn-bar", type: "button", onclick: logout }, "Log out")
      );
    } else {
      barActions.append(
        h(
          "button",
          {
            class: "btn btn-bar",
            type: "button",
            onclick: () => {
              selectTab("login");
              $("#login-email").focus();
            },
          },
          "Log in"
        )
      );
    }
  };

  const show = (user) => {
    guestView.hidden = !!user;
    appView.hidden = !user;
    below.hidden = !user;
    renderBar(user);
    if (user) loadHistory();
    else resetDownloader();
  };

  async function logout() {
    try {
      await api("/auth/logout", { method: "POST", quiet401: true });
    } finally {
      show(null);
    }
  }

  setUnauthorizedHandler(() => show(null));
  initAuth({ onAuthed: (user) => show(user) });

  try {
    const { user } = await api("/auth/me", { quiet401: true });
    show(user);
  } catch {
    show(null);
  }
}
