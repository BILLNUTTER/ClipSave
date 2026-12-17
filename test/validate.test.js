import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { COUNTRIES } from "../src/lib/countries.js";
import { checkEmail, checkPassword, checkPhone, validateRegistration } from "../src/lib/validate.js";
import { TEST_ENV, BASE_BODY } from "../test-support/helpers.js";

test("config: fails fast without secrets, accepts a full set", () => {
  assert.throws(() => loadConfig({}), /MONGODB_URI is required[\s\S]*ADMIN_KEY is required/);
  assert.throws(() => loadConfig({ ...TEST_ENV, JWT_SECRET: "short" }), /JWT_SECRET must be at least 32/);
  const cfg = loadConfig(TEST_ENV);
  assert.equal(cfg.adminTrigger, "nutterx");
  assert.equal(loadConfig({ ...TEST_ENV, ADMIN_TRIGGER: "other" }).adminTrigger, "other");
});

test("countries: full list with dial codes", () => {
  const ke = COUNTRIES.find((c) => c.code === "KE");
  assert.equal(ke.name, "Kenya");
  assert.equal(ke.dial, "254");
  assert.ok(COUNTRIES.length > 200);
});

test("email checks", () => {
  assert.equal(checkEmail("  Jane@Example.COM ").value, "jane@example.com");
  for (const bad of ["", "nope", "a@b", "a b@c.com"]) assert.ok(checkEmail(bad).error, bad);
});

test("phone checks use the chosen country and return E.164", () => {
  assert.equal(checkPhone("KE", "0712 345 678").value, "+254712345678");
  assert.equal(checkPhone("KE", "712345678").value, "+254712345678");
  assert.equal(checkPhone("US", "415 555 2671").value, "+14155552671");
  assert.equal(checkPhone("US", "+254712345678").value, "+254712345678");
  assert.ok(checkPhone("KE", "123").error);
  assert.ok(checkPhone("KE", "abcdefghij").error);
  assert.ok(checkPhone("", "712345678").error);
  assert.ok(checkPhone("ZZ", "712345678").error);
});

test("password rules and confirmation", () => {
  assert.ok(checkPassword("short1", "short1").error);
  assert.ok(checkPassword("onlyletters", "onlyletters").error);
  assert.ok(checkPassword("12345678", "12345678").error);
  assert.ok(checkPassword("a".repeat(80) + "1", "a".repeat(80) + "1").error);
  assert.ok(checkPassword("goodpass1", "goodpass2").confirmError);
  assert.equal(checkPassword("goodpass1", "goodpass1").value, "goodpass1");
});

test("registration: collects every field error at once", () => {
  const r = validateRegistration({ email: "x", country: "", phone: "", password: "a", confirmPassword: "b", acceptTerms: false });
  assert.deepEqual(Object.keys(r.fields).sort(), ["acceptTerms", "email", "password", "phone"].sort());
  const ok = validateRegistration(BASE_BODY);
  assert.equal(ok.values.email, "jane@example.com");
  assert.equal(ok.values.phone, "+254712345678");
  assert.equal(ok.values.phoneCountry, "KE");
});
