import { getCountries, getCountryCallingCode } from "libphonenumber-js/max";

const names = new Intl.DisplayNames(["en"], { type: "region" });

/** [{ code: "KE", name: "Kenya", dial: "254" }, ...] sorted by name. */
export const COUNTRIES = getCountries()
  .map((code) => ({
    code,
    name: names.of(code) || code,
    dial: getCountryCallingCode(code),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const CODES = new Set(COUNTRIES.map((c) => c.code));

export function isCountryCode(code) {
  return CODES.has(code);
}
