import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { makeApp } from "../test-support/helpers.js";

test("same-site setup: robots points to this site's sitemap and hides the API", async () => {
  const { app, cleanup } = await makeApp();
  const robots = await request(app).get("/robots.txt").set("Host", "clipsave.example.com");
  assert.match(robots.text, /Disallow: \/api\//);
  assert.match(robots.text, /Sitemap: http:\/\/clipsave\.example\.com\/sitemap\.xml/);
  const map = await request(app).get("/sitemap.xml").set("Host", "clipsave.example.com");
  assert.match(map.headers["content-type"], /xml/);
  assert.match(map.text, /<loc>http:\/\/clipsave\.example\.com\/<\/loc>/);
  await cleanup();
});

test("backend-only setup (SITE_URL is elsewhere): the backend address is not indexed", async () => {
  const { app, cleanup } = await makeApp({ env: { SITE_URL: "https://clipsave-gamma.vercel.app/" } });
  const robots = await request(app).get("/robots.txt").set("Host", "api.herokuapp.com");
  assert.equal(robots.text, "User-agent: *\nDisallow: /\n");
  const map = await request(app).get("/sitemap.xml").set("Host", "api.herokuapp.com");
  assert.match(map.text, /<loc>https:\/\/clipsave-gamma\.vercel\.app\/<\/loc>/);
  await cleanup();
});

import { PAGES } from "../shared/seo.js";

test("every platform page renders with its own title, heading, canonical link and valid FAQ data", async () => {
  const { app, cleanup } = await makeApp({ env: { SITE_URL: "https://clipsave-gamma.vercel.app" } });
  const titles = new Set();
  for (const page of PAGES) {
    const path = page.slug ? `/${page.slug}` : "/";
    const res = await request(app).get(path).set("Host", "api.herokuapp.com");
    assert.equal(res.status, 200, path);
    assert.ok(res.text.includes(`<title>${page.title.replace(/&/g, "&amp;")}</title>`), `${path} title`);
    titles.add(page.title);
    assert.ok(res.text.includes(page.h1), `${path} heading`);
    assert.ok(res.text.includes(`<link rel="canonical" href="https://clipsave-gamma.vercel.app${path}">`), `${path} canonical`);
    assert.equal((res.text.match(/<h1/g) || []).length, 1, `${path} has exactly one h1`);
    const ld = [...res.text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => JSON.parse(m[1]));
    const faq = ld.find((x) => x["@type"] === "FAQPage");
    assert.equal(faq.mainEntity.length, page.faq.length);
    assert.ok(res.text.includes('<script src="/config.js"></script>'));
  }
  assert.equal(titles.size, PAGES.length, "titles are unique");
  const map = await request(app).get("/sitemap.xml");
  for (const page of PAGES.filter((p) => p.slug)) assert.ok(map.text.includes(`https://clipsave-gamma.vercel.app/${page.slug}</loc>`));
  await cleanup();
});

test("the admin link still wins on the home page", async () => {
  const { app, cleanup } = await makeApp();
  const res = await request(app).get("/?clipsave=nutterx");
  assert.match(res.text, /ClipSave admin/);
  await cleanup();
});
