import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { authRoutes } from "./routes/auth.js";
import { downloadRoutes } from "./routes/downloads.js";
import { adminRoutes } from "./routes/admin.js";
import { cors, errorHandler, notFoundApi, originGuard } from "./middleware/security.js";
import { JobStore } from "./services/jobs.js";
import { download } from "./downloader/download.js";
import { PAGES, pagePath, renderPage, sitemapXml } from "../shared/seo.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const VIEWS_DIR = path.join(ROOT, "views");

/**
 * deps (optional, for tests): { jobs, downloadFn }
 */
export function createApp(cfg, deps = {}) {
  const app = express();
  app.disable("x-powered-by");
  if (cfg.trustProxy) app.set("trust proxy", cfg.trustProxy);

  const jobs =
    deps.jobs ||
    new JobStore({ ttlMs: cfg.jobTtlMinutes * 60 * 1000, maxParallel: cfg.maxParallelJobs });
  app.locals.jobs = jobs;

  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          "default-src": ["'self'"],
          "script-src": ["'self'"],
          "style-src": ["'self'", "https://fonts.googleapis.com"],
          "font-src": ["'self'", "https://fonts.gstatic.com"],
          "img-src": ["'self'", "data:", "blob:"],
          "media-src": ["'self'", "blob:"],
          "connect-src": ["'self'"],
          "object-src": ["'none'"],
          "frame-ancestors": ["'none'"],
          "base-uri": ["'self'"],
          "form-action": ["'self'"],
          "upgrade-insecure-requests": cfg.isProd ? [] : null,
        },
      },
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "10kb" }));

  app.get("/healthz", (_req, res) => res.json({ ok: true }));

  // Search engines: a sitemap for the site, and no indexing of a backend-only address.
  app.get("/robots.txt", (req, res) => {
    const own = `${req.protocol}://${req.get("host")}`;
    const site = cfg.siteUrl || own;
    const isBackendOnly = site !== own; // the real site lives elsewhere (e.g. Vercel), so don't index this address
    res.type("text/plain").send(
      isBackendOnly ? "User-agent: *\nDisallow: /\n" : `User-agent: *\nDisallow: /api/\n\nSitemap: ${site}/sitemap.xml\n`
    );
  });

  app.get("/sitemap.xml", (req, res) => {
    const site = cfg.siteUrl || `${req.protocol}://${req.get("host")}`;
    res.type("application/xml").send(sitemapXml(site));
  });

  const api = express.Router();
  api.use(cors(cfg));
  api.use(originGuard(cfg));
  api.get("/config", (_req, res) => res.json({ accounts: cfg.requireAccounts }));
  if (cfg.requireAccounts) api.use(authRoutes(cfg)); // sign-up / log-in only exist when switched on
  api.use(
    downloadRoutes(cfg, jobs, {
      downloadFn: deps.downloadFn || ((url, opts) => download(url, opts)),
    })
  );
  api.use(adminRoutes(cfg));
  api.use(notFoundApi);
  app.use("/api", api);

  const template = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
  const sendPage = (req, res, page) => {
    const site = cfg.siteUrl || `${req.protocol}://${req.get("host")}`;
    res.type("html").send(renderPage(template, page, site));
  };

  // "/" is the site, unless the secret query opens the admin sign-in page.
  app.get("/", (req, res) => {
    if (cfg.adminParams.some((p) => typeof req.query[p] === "string" && req.query[p] === cfg.adminTrigger)) {
      res.set({
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      });
      return res.sendFile(path.join(VIEWS_DIR, "admin.html"));
    }
    sendPage(req, res, PAGES[0]);
  });

  // One page per platform (TikTok, X, Instagram, Facebook) so people searching for them can find the site.
  for (const page of PAGES.filter((p) => p.slug)) app.get(pagePath(page), (req, res) => sendPage(req, res, page));

  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      maxAge: cfg.isProd ? "1h" : 0,
    })
  );

  app.use(errorHandler);
  return app;
}
