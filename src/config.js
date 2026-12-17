/**
 * Reads and validates environment variables. Fails fast with a clear message
 * so a half-configured server (e.g. no admin password) never starts.
 */
export function loadConfig(env = process.env) {
  const errors = [];

  const need = (name, minLength = 1) => {
    const value = String(env[name] ?? "").trim();
    if (!value) errors.push(`${name} is required`);
    else if (value.length < minLength) errors.push(`${name} must be at least ${minLength} characters`);
    return value;
  };

  const num = (name, fallback) => {
    const n = Number(env[name]);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };

  const nodeEnv = env.NODE_ENV || "development";

  const trustRaw = String(env.TRUST_PROXY ?? "").trim().toLowerCase();
  // Heroku (the DYNO variable is always set there) sits behind a router, so trust it unless told otherwise.
  const trustProxy = /^\d+$/.test(trustRaw)
    ? Number(trustRaw)
    : trustRaw === "true" || (trustRaw === "" && env.DYNO)
      ? 1
      : false;

  const config = {
    nodeEnv,
    isProd: nodeEnv === "production",
    port: num("PORT", 3000),
    trustProxy,

    mongoUri: need("MONGODB_URI"),
    jwtSecret: need("JWT_SECRET", 32),

    // Admin sign-in: both values live only in the environment.
    adminKey: need("ADMIN_KEY", 8),
    adminPassword: need("ADMIN_PASSWORD", 12),
    // Visiting /?clipsave=<trigger> (or the older /?toksaver=<trigger>) shows the admin sign-in page.
    adminTrigger: String(env.ADMIN_TRIGGER || "nutterx").trim(),
    adminParams: ["clipsave", "toksaver"],

    // Visitors can save without an account. Set REQUIRE_ACCOUNTS=true to bring sign-up / log-in back.
    requireAccounts: /^(1|true|yes|on)$/i.test(String(env.REQUIRE_ACCOUNTS ?? "").trim()),

    // If set (e.g. https://clipsave.example.com) requests must come from it.
    appOrigin: String(env.APP_ORIGIN || "").trim().replace(/\/$/, ""),

    // The public address of the website, e.g. https://clipsave-gamma.vercel.app (used in sitemap.xml / robots.txt).
    siteUrl: String(env.SITE_URL || "").trim().replace(/\/$/, ""),

    // Websites allowed to call this API from another domain, e.g. the Vercel site:
    //   CORS_ORIGINS=https://clipsave.vercel.app,https://*.vercel.app   (comma separated, * allowed in the host)
    corsOrigins: String(env.CORS_ORIGINS || "")
      .split(",")
      .map((s) => s.trim().replace(/\/$/, ""))
      .filter(Boolean),

    // Download limits
    downloadsPerHour: num("DOWNLOADS_PER_HOUR", 30), // per visitor network address
    maxActivePerIp: num("MAX_ACTIVE_PER_IP", 2), // saves running at once from one address
    maxQueue: num("MAX_QUEUE", 20), // saves waiting for a free slot, site-wide
    maxParallelJobs: num("MAX_PARALLEL_JOBS", 2),
    jobTtlMinutes: num("JOB_TTL_MINUTES", 15),
  };

  if (config.appOrigin) {
    try {
      new URL(config.appOrigin);
    } catch {
      errors.push("APP_ORIGIN must be a full URL such as https://example.com");
    }
  }

  if (errors.length) {
    throw new Error(
      "Invalid configuration:\n - " + errors.join("\n - ") + "\n(see .env.example)"
    );
  }

  return config;
}
