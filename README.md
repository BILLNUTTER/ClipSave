# ClipSave v0.4.0

A website where anyone can paste a link from TikTok, X (Twitter), Instagram, Facebook and 1000+ other sites, and save the video, photo or audio. No third-party API keys: downloading is done by [yt-dlp](https://github.com/yt-dlp/yt-dlp), fetched straight from GitHub releases.

- **Frontend:** plain JavaScript (ES modules), HTML and CSS in `public/`. No build step.
- **Backend:** Node.js 20+ and Express 5.
- **Storage:** MongoDB (users and a log of download attempts). Downloaded files are never stored; they live in a temp folder for 15 minutes.
- **Admin:** a hidden page opened with `/?clipsave=nutterx`, protected by an admin key and password from your environment.

## Quick start

```bash
npm install
cp .env.example .env      # then fill it in (see below)
npm start                 # http://localhost:3000
```

You need a running MongoDB. The easiest way is Docker:

```bash
docker run -d --name clipsave-mongo -p 27017:27017 mongo:7
```

or use everything at once with `docker compose up --build` (see Docker below).

Install **ffmpeg** on the machine for MP3 extraction and for merging separate video and audio streams (Instagram, Facebook and YouTube often need it).

### Environment (`.env`)

| Variable | Required | What it does |
|---|---|---|
| `MONGODB_URI` | yes | MongoDB connection string. |
| `JWT_SECRET` | yes | 32+ random characters. Signs login cookies. |
| `ADMIN_KEY` | yes | Admin key (8+ characters). |
| `ADMIN_PASSWORD` | yes | Admin password (12+ characters). |
| `ADMIN_TRIGGER` | no | Secret query value that opens the admin page. Default `nutterx`. |
| `TRUST_PROXY` | no | Set `1` behind Heroku, Render, nginx, etc. |
| `APP_ORIGIN` | no | Your public URL, e.g. `https://clipsave.example.com`. Locks writes to that origin. |
| `SITE_URL` | no | Public address of the website, e.g. `https://clipsave-gamma.vercel.app`. Used for `sitemap.xml`/`robots.txt`; on Heroku it also stops the backend address being indexed. |
| `CORS_ORIGINS` | no | Websites allowed to call the API from another domain, e.g. your Vercel site. Comma separated; `*.` wildcards allowed. |
| `REQUIRE_ACCOUNTS` | no | `false` (default): open access, no sign-up. `true`: bring back sign-up and log-in. |
| `DOWNLOADS_PER_HOUR` | no | Per visitor connection (per account when accounts are on). Default 30. |
| `MAX_ACTIVE_PER_IP` | no | Saves one connection can run at once. Default 2. |
| `MAX_QUEUE` | no | Saves allowed to wait for a free slot, site-wide. Default 20; beyond that visitors see "busy". |
| `MAX_PARALLEL_JOBS` | no | Downloads running at once. Default 2. |
| `JOB_TTL_MINUTES` | no | How long saved files stay on the server. Default 15. |
| `CLIPSAVE_MAX_MB` | no | Max file size. Default 100. |
| `CLIPSAVE_PROXY` | no | Proxy URL. Many sites block datacenter IPs. |
| `CLIPSAVE_COOKIES` | no | Path to a Netscape `cookies.txt` for login-gated content. |
| `CLIPSAVE_YTDLP_CHANNEL` | no | `stable` (default) or `nightly`. Nightly gets site fixes (TikTok, Instagram) sooner. |

Generate a secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

The server refuses to start if a required value is missing, so you can't accidentally run without an admin password.

## How it works

**Open access (default):** visitors paste a link and save, with no account. Each browser gets a random `cs_visitor` cookie that owns its saves and its "recent saves" list, so one visitor can't see another's files. Abuse is limited per connection (hourly cap, saves at once, a site-wide queue cap). Because limits use the visitor's IP address, set `TRUST_PROXY=1` behind a proxy or every visitor will look like one address.

**Sign-up (only with `REQUIRE_ACCOUNTS=true`):** email, phone number with country code (a country picker plus the number, validated and stored in international format such as `+254712345678`), password and confirm password. Email and phone must each be unique. Passwords are hashed with bcrypt (cost 12). Sessions use signed, `HttpOnly`, `SameSite` cookies (7 days).

**Saving a link:** the browser posts the link, the server starts a background job and the page checks its progress. The server tries, in order: a direct file link, yt-dlp, X's public embed endpoint (tweets), and Open Graph tags. Results can be previewed and saved from the page, then are deleted after 15 minutes. Each attempt is logged (user, site, link, result, time) for the admin page.

**Admin page:** a dashboard with an Overview (saves in 24 hours with change vs the day before, success rate, visitors, a 14-day chart with a table view, top sites, common failures, recent activity) and a Saves page you can filter by result and search by site or link. A Users page appears when accounts are on. Open `/?clipsave=nutterx` (or your `ADMIN_TRIGGER`). The older `/?toksaver=` link also still works. Sign in with `ADMIN_KEY` and `ADMIN_PASSWORD`. You can see totals and top sites, search users, suspend or reactivate them (suspending signs them out), delete them, and browse recent saves. The admin session lasts 2 hours and is separate from user sessions.

## Security notes

- Admin sign-in is rate limited (5 tries per 15 minutes), compares in constant time and lives only in the environment. The `?clipsave=` link only reveals the sign-in page; it is not the security.
- (Accounts mode) Sign-up and log-in are rate limited. Unknown email and wrong password give the same message.
- Links to localhost and private networks are refused (including hostnames that resolve to them).
- Saved files are served with a locked-down content policy and only to the user who made them.
- Helmet sets a strict Content Security Policy. Cross-site writes are rejected.

## Docker

```bash
cp .env.example .env     # fill JWT_SECRET, ADMIN_KEY, ADMIN_PASSWORD
docker compose up --build
```

`docker-compose.yml` starts MongoDB and the app (with ffmpeg) and overrides `MONGODB_URI` for you.

## Deploying

ClipSave is a server (it runs yt-dlp and keeps files for 15 minutes), so the backend must run on a host that stays on: Heroku, Render, Railway, Fly or a VPS. The website itself is static and can live on the same server or on Vercel.

### Option 1: everything on Heroku (simplest)

Heroku serves both the site and the API. Skip the Vercel part.

### Option 2: website on Vercel, backend on Heroku

**1. Heroku (the backend)**

```bash
heroku create your-clipsave-api
heroku stack:set heroku-24
heroku buildpacks:add heroku/nodejs
heroku buildpacks:add https://github.com/jonathanong/heroku-buildpack-ffmpeg-latest   # needed for MP3 / merging
heroku config:set NODE_ENV=production \
  MONGODB_URI="mongodb+srv://..." \
  JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")" \
  ADMIN_KEY="..." ADMIN_PASSWORD="..." \
  CORS_ORIGINS="https://your-site.vercel.app"
git push heroku main
heroku ps:scale web=1
```

- `CORS_ORIGINS` lists the websites allowed to use the API (comma separated). `https://*.vercel.app` also matches Vercel preview URLs.
- Run exactly **one** web dyno. Job state is in memory.
- `TRUST_PROXY` is turned on automatically on Heroku.
- There's also an `app.json` if you prefer the "Deploy to Heroku" flow.
- Use MongoDB Atlas, and allow Heroku to connect (Network Access: allow `0.0.0.0/0`, since Heroku IPs change).
- The admin page lives on the Heroku address: `https://your-clipsave-api.herokuapp.com/?clipsave=nutterx`.

**2. Vercel (the website)**

1. Import the repo into Vercel. `vercel.json` already sets the build (`node scripts/build-vercel.js`) and the output folder (`dist`). Leave the framework as "Other".
2. Add one environment variable: **`BACKEND_URL`** = `https://your-clipsave-api.herokuapp.com`
3. Deploy. If you change `BACKEND_URL` later, redeploy so the site picks it up.

Visitors on the Vercel site are identified by a random id kept in the browser (sent as an `X-Visitor-Id` header), so this works even in browsers that block third-party cookies. Saved files are fetched with a per-job key in the link. The key is only given to the visitor who started the job.

Accounts mode (`REQUIRE_ACCOUNTS=true`) uses cookies and needs the site and API on the same domain, so use Option 1 for it.

### Search engines (Google Search Console)

The home page plus a page each for TikTok, X (Twitter), Instagram and Facebook (`/tiktok-video-downloader`, `/twitter-video-downloader`, `/instagram-video-downloader`, `/facebook-video-downloader`) are generated with their own titles, how-to steps, FAQs and structured data. Edit the text in `shared/seo.js`. `sitemap.xml` and `robots.txt` are generated for you. On Vercel the build writes them using `SITE_URL` (or Vercel's production domain). On Heroku set `SITE_URL=https://your-site.vercel.app`, so the Heroku address tells search engines not to index it. In Search Console, submit `sitemap.xml` under Sitemaps.

### Docker, Render or a VPS

Set the env vars above, plus `NODE_ENV=production` and `TRUST_PROXY=1`, with ffmpeg installed. The `Dockerfile` does this.

## Speed

- yt-dlp and its one-off checks run at server start (look for `[yt-dlp] ready.` in the console), so the first save isn't slower than the rest.
- Tweets are fetched through X's embed endpoint first (one request, no yt-dlp process), with yt-dlp as the fallback.
- A site that answers 403 to a plain request is remembered for 6 hours and goes straight to browser mode next time.
- Finished files are moved into place rather than copied, and the page checks job progress every 0.4 s at first.
- The server console prints how long each step took (`ytdlp worked in 3.2s`). Use that to see where time goes. Most of the time for TikTok, Instagram and Facebook is spent on the site's own response, which ClipSave can't speed up.

## Troubleshooting a link that won't save

Test the downloader alone, with every step printed:

```bash
npm run try -- "https://www.tiktok.com/@user/video/123"
```

It shows what yt-dlp said and what a user would see. The server console also prints a `[download site] ...` line for each step of every job. If a video link fails, you now get a clear error instead of a cover picture. The usual causes are a blocked server IP (set `CLIPSAVE_PROXY`), a login-gated post (set `CLIPSAVE_COOKIES`), or yt-dlp being out of date (restart the server; it refreshes every 12 hours).

### TikTok says "HTTP Error 403: Forbidden"

TikTok is refusing the request, usually because it doesn't look like a real browser or because of the network it comes from. ClipSave already retries once as Chrome (yt-dlp "impersonation"). If it still fails, try these in order:

1. Set `CLIPSAVE_YTDLP_CHANNEL=nightly` in `.env` and restart (downloads the newest yt-dlp from GitHub).
2. Run it from a different network, or set `CLIPSAVE_PROXY`. Home, office and datacenter IPs are treated differently, which is why the same link can work on one machine and fail on another.
3. Supply logged-in cookies with `CLIPSAVE_COOKIES`.

## Honest limits

- **Instagram and Facebook** often block server IPs or ask for a login. Expect to need `CLIPSAVE_PROXY` and/or `CLIPSAVE_COOKIES` in production. Private posts, stories and age-gated content need cookies from an account that can see them.
- **Sites change.** yt-dlp is refreshed twice a day, and a weekly GitHub Action checks it still runs. When a site breaks, the usual fix is waiting for the next yt-dlp release.
- **Watermarks:** the clean stream is used where the site offers one. It isn't guaranteed for every video.
- **Fonts** load from Google Fonts. To self-host, download Bricolage Grotesque, put it in `public/`, and remove the Google URLs and CSP entries in `src/app.js`.
- Tests cover the validation, auth, admin and download logic with the database models stubbed. They don't run against a live MongoDB or download from real sites, so do a real sign-up and a real download once after deploying.

## Legal and privacy

Videos belong to their creators, and sites' terms usually limit downloading. The sign-up form asks users to confirm they'll only save content they own or have permission to download. You, as the operator, are responsible for complying with the laws and site terms that apply to you, and for publishing a privacy policy. In open mode ClipSave stores the links people save, a random visitor id and a keyed hash of the IP address (never the raw address), all visible to the admin. With accounts on it also stores emails and phone numbers. Decide how long you'll keep them.

## Roadmap (not in v0.2)

Email verification, phone OTP, password reset, change password, social login, Redis for job state so several servers can run, per-user quotas and plans, cookie-pool management.

## Tests

```bash
npm test
```

## Credits

[yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense) and [FFmpeg](https://ffmpeg.org). MIT licensed.
