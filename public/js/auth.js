import { api, ApiError } from "./api.js";
import { $, $$ } from "./ui.js";

const registerForm = $("#panel-register");
const loginForm = $("#panel-login");
const tabs = { register: $("#tab-register"), login: $("#tab-login") };

function showErrors(form, fields = {}, message = "") {
  for (const el of $$("[data-error]", form)) {
    const name = el.dataset.error;
    el.textContent = name === "form" ? message : fields[name] || "";
  }
  for (const input of $$("input, select", form)) {
    input.removeAttribute("aria-invalid");
    if (fields[input.name]) input.setAttribute("aria-invalid", "true");
  }
  // Move focus to the first problem so keyboard and screen-reader users land on it.
  const firstBad = $("[aria-invalid='true']", form);
  if (firstBad) firstBad.focus();
}

function busy(form, isBusy, label) {
  const btn = $("button[type='submit']", form);
  btn.disabled = isBusy;
  btn.textContent = isBusy ? "One moment..." : label;
}

export function selectTab(name) {
  const isRegister = name === "register";
  tabs.register.setAttribute("aria-selected", String(isRegister));
  tabs.login.setAttribute("aria-selected", String(!isRegister));
  tabs.register.tabIndex = isRegister ? 0 : -1;
  tabs.login.tabIndex = isRegister ? -1 : 0;
  registerForm.hidden = !isRegister;
  loginForm.hidden = isRegister;
}

async function loadCountries() {
  const select = $("#reg-country");
  try {
    const { countries } = await api("/countries", { quiet401: true });
    const frag = document.createDocumentFragment();
    for (const c of countries) {
      const opt = document.createElement("option");
      opt.value = c.code;
      opt.textContent = `${c.name} (+${c.dial})`;
      frag.append(opt);
    }
    select.append(frag);
  } catch {
    $("[data-error='phone']", registerForm).textContent = "Couldn't load the country list. Refresh the page.";
  }
}

export function initAuth({ onAuthed }) {
  loadCountries();

  tabs.register.addEventListener("click", () => selectTab("register"));
  tabs.login.addEventListener("click", () => selectTab("login"));
  for (const [name, el] of Object.entries(tabs)) {
    el.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const next = name === "register" ? "login" : "register";
        selectTab(next);
        tabs[next].focus();
      }
    });
  }

  $("#reg-show").addEventListener("change", (e) => {
    for (const id of ["#reg-password", "#reg-confirm"]) {
      $(id).type = e.target.checked ? "text" : "password";
    }
  });

  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(registerForm));
    const body = {
      email: data.email,
      country: data.country,
      phone: data.phone,
      password: data.password,
      confirmPassword: data.confirmPassword,
      acceptTerms: $("#reg-terms").checked,
    };

    if (body.password !== body.confirmPassword) {
      return showErrors(registerForm, { confirmPassword: "The two passwords don't match." });
    }

    showErrors(registerForm);
    busy(registerForm, true, "Create account");
    try {
      const { user } = await api("/auth/register", { method: "POST", body, quiet401: true });
      registerForm.reset();
      onAuthed(user);
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : {};
      showErrors(registerForm, fields, Object.keys(fields).length ? "" : err.message);
    } finally {
      busy(registerForm, false, "Create account");
    }
  });

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(loginForm));
    showErrors(loginForm);
    busy(loginForm, true, "Log in");
    try {
      const { user } = await api("/auth/login", { method: "POST", body, quiet401: true });
      loginForm.reset();
      onAuthed(user);
    } catch (err) {
      showErrors(loginForm, {}, err.message);
    } finally {
      busy(loginForm, false, "Log in");
    }
  });
}
