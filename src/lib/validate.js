import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { isCountryCode } from "./countries.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function checkEmail(value) {
  const email = normalizeEmail(value);
  if (!email) return { error: "Enter your email address." };
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    return { error: "Enter a valid email address, like name@example.com." };
  }
  return { value: email };
}

/**
 * country: ISO code ("KE"). phone: the national number the user typed, or a
 * full international number starting with "+". Returns the E.164 form.
 */
export function checkPhone(country, phone) {
  const raw = String(phone ?? "").trim();
  if (!raw) return { error: "Enter your phone number." };
  if (!isCountryCode(country)) return { error: "Choose your country." };
  if (!/^[+\d\s().-]{5,25}$/.test(raw)) {
    return { error: "Use digits only for the phone number." };
  }

  const parsed = parsePhoneNumberFromString(raw, country);
  if (!parsed || !parsed.isValid()) {
    return { error: "That phone number isn't valid for the country you chose." };
  }
  return { value: parsed.number, country: parsed.country || country };
}

export function checkPassword(password, confirm, email = "") {
  const pw = String(password ?? "");
  if (pw.length < 8) return { error: "Use at least 8 characters." };
  // bcrypt only reads the first 72 bytes
  if (Buffer.byteLength(pw, "utf8") > 72) return { error: "Use 72 characters or fewer." };
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
    return { error: "Include at least one letter and one number." };
  }
  if (email && pw.toLowerCase() === email) return { error: "Don't use your email as your password." };
  if (pw !== String(confirm ?? "")) return { confirmError: "The two passwords don't match." };
  return { value: pw };
}

/** Validates the whole sign-up form. Returns { values } or { fields } (field -> message). */
export function validateRegistration(body = {}) {
  const fields = {};

  const email = checkEmail(body.email);
  if (email.error) fields.email = email.error;

  const phone = checkPhone(body.country, body.phone);
  if (phone.error) fields.phone = phone.error;

  const pw = checkPassword(body.password, body.confirmPassword, email.value);
  if (pw.error) fields.password = pw.error;
  if (pw.confirmError) fields.confirmPassword = pw.confirmError;

  if (body.acceptTerms !== true) {
    fields.acceptTerms = "Please confirm this to create an account.";
  }

  if (Object.keys(fields).length) return { fields };

  return {
    values: {
      email: email.value,
      phone: phone.value,
      phoneCountry: phone.country,
      password: pw.value,
    },
  };
}

export function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
