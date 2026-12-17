// Search-engine pages for ClipSave. One module, used by both the Heroku server (renders on request)
// and the Vercel build (writes static files), so the two always match. No dependencies.

export const SITE_NAME = "ClipSave";

const SAFE_NOTE =
  "Only save videos that are yours or that you have permission to download. Creators own their videos.";

const HOW = (site, copyStep) => [
  copyStep,
  "Paste it into the box at the top of this page and press Save.",
  "Wait a few seconds, check the preview, then press Save to device.",
];

export const PAGES = [
  {
    slug: "",
    title: "ClipSave: Free Video Downloader for TikTok, X, Instagram",
    description:
      "Paste a link and save the video, photo or audio from TikTok, X (Twitter), Instagram, Facebook and more. Free, no sign-up, no app to install.",
    h1: "Paste a link.<br>Keep the video.",
    lede: "Save videos, photos and audio from TikTok, X, Instagram, Facebook and many other sites. It's free, and there's nothing to sign up for.",
    heading: "How to download a video with ClipSave",
    intro:
      "ClipSave saves videos, photos and audio from a link. It works in any browser on a phone or a computer, and there is nothing to install.",
    steps: HOW(null, "Copy the link to the video from the app or the address bar (look for Share, then Copy link)."),
    faq: [
      ["Is ClipSave free?", "Yes. There's no account, no sign-up and no payment."],
      ["Which sites does it work with?", "TikTok, X (Twitter), Instagram, Facebook, YouTube, Reddit, Pinterest, Threads, Vimeo, Twitch, SoundCloud and many more. If a site is public, it's worth a try."],
      ["Can I save only the audio?", "Yes. Choose Audio only (MP3) under the box before you press Save."],
      ["Will the video have a watermark?", "ClipSave asks the site for the original video file. Where the site provides a version without a watermark, that is the one you get."],
      ["How long are my files kept?", "Files are deleted from our server 15 minutes after they're ready. Save them to your device before then."],
      ["Can I download private videos?", "No. Private accounts, groups and videos that need a login can't be saved."],
    ],
  },
  {
    slug: "tiktok-video-downloader",
    label: "TikTok video downloader",
    title: "TikTok Video Downloader Without Watermark | ClipSave",
    description:
      "Download TikTok videos without the watermark, or save just the sound as MP3. Paste the TikTok link, press Save. Free, no sign-up.",
    h1: "Download TikTok videos<br>without the watermark",
    lede: "Paste a TikTok link and save the video to your phone or computer. You can also save just the sound as an MP3. Free, with no sign-up.",
    heading: "How to download a TikTok video",
    intro: "This works for tiktok.com links and the short links TikTok shares, such as vm.tiktok.com and vt.tiktok.com.",
    steps: HOW(null, "In TikTok, tap Share on the video, then Copy link."),
    faq: [
      ["How do I download a TikTok video without the watermark?", "Paste the link above and press Save. ClipSave asks TikTok for the original video file, which normally has no watermark. If TikTok only offers a watermarked version for a particular video, that's what you'll get."],
      ["Can I save just the sound from a TikTok?", "Yes. Choose Audio only (MP3) under the box, then press Save."],
      ["Do short links like vt.tiktok.com work?", "Yes. Paste the link exactly as TikTok gave it to you."],
      ["Do I need a TikTok account or an app?", "No. ClipSave works in your browser and doesn't ask you to log in to anything."],
      ["Why did my TikTok link fail?", "Private videos, deleted videos and videos from private accounts can't be saved. If a public video fails, wait a minute and try again."],
    ],
  },
  {
    slug: "twitter-video-downloader",
    label: "X (Twitter) video downloader",
    title: "X (Twitter) Video Downloader: Save Videos and GIFs | ClipSave",
    description:
      "Download videos and GIFs from X (Twitter) posts. Paste the post link, press Save. Free, no sign-up, works on phone and computer.",
    h1: "Download X (Twitter)<br>videos and GIFs",
    lede: "Paste the link to a post on X (formerly Twitter) and save its video or GIF to your device. Free, with no sign-up.",
    heading: "How to download a video from X (Twitter)",
    intro: "This works for x.com and twitter.com post links, including posts with several photos.",
    steps: HOW(null, "On the post, tap the Share icon, then Copy link."),
    faq: [
      ["How do I save a video from X?", "Copy the post's link, paste it into the box above and press Save. When the preview appears, press Save to device."],
      ["Can I download GIFs from X?", "Yes. X stores GIFs as short videos, so they are saved as a video file."],
      ["Does it work with twitter.com links?", "Yes. Both x.com and twitter.com links work."],
      ["Can I save a video from a protected account?", "No. Posts from protected (private) accounts and posts that need a login can't be saved."],
      ["Can I save photos from a post?", "Yes. Choose Video or photo under the box, and ClipSave saves the photos in the post."],
    ],
  },
  {
    slug: "instagram-video-downloader",
    label: "Instagram video downloader",
    title: "Instagram Reels and Video Downloader | ClipSave",
    description:
      "Download Instagram Reels, videos and photos by pasting the link. Free, no sign-up, nothing to install.",
    h1: "Download Instagram<br>Reels, videos and photos",
    lede: "Paste the link to an Instagram Reel, video or photo post and save it to your device. Free, with no sign-up.",
    heading: "How to download an Instagram Reel or video",
    intro: "This works for public Reels, videos and photo posts, including posts with several photos.",
    steps: HOW(null, "In Instagram, tap the paper plane or the three dots on the post, then Copy link."),
    faq: [
      ["How do I download an Instagram Reel?", "Copy the Reel's link, paste it into the box above and press Save. Then press Save to device."],
      ["Can I download photos or carousel posts?", "Yes. For a post with several photos or videos, ClipSave saves up to 10 items."],
      ["Why can't I save a private account's post?", "Private accounts, Stories and posts that need a login can't be saved. Only public posts work."],
      ["Can I save just the audio of a Reel?", "Yes. Choose Audio only (MP3) under the box, then press Save."],
      ["Why did my Instagram link fail?", "Instagram limits automated requests, so a public post may sometimes fail. Wait a minute and try again."],
    ],
  },
  {
    slug: "facebook-video-downloader",
    label: "Facebook video downloader",
    title: "Facebook Video Downloader: Save Videos and Reels | ClipSave",
    description:
      "Download public Facebook videos and Reels by pasting the link. Free, no sign-up, works on phone and computer.",
    h1: "Download Facebook<br>videos and Reels",
    lede: "Paste the link to a public Facebook video or Reel and save it to your device. Free, with no sign-up.",
    heading: "How to download a Facebook video",
    intro: "This works for public videos and Reels, including links shared as fb.watch.",
    steps: HOW(null, "On the video, tap Share, then Copy link."),
    faq: [
      ["How do I download a Facebook video?", "Copy the video's link, paste it into the box above and press Save. When the preview appears, press Save to device."],
      ["Does it work with fb.watch links?", "Yes. Paste the link as it was shared."],
      ["Can I download a video from a private group?", "No. Videos in private groups, on private profiles or that need a login can't be saved."],
      ["Can I save a Facebook video as MP3?", "Yes. Choose Audio only (MP3) under the box, then press Save."],
    ],
  },
];

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plain = (s) => String(s).replace(/<br>/g, " ");

export const pagePath = (page) => (page.slug ? `/${page.slug}` : "/");

function bodyFor(page) {
  const others = PAGES.filter((p) => p.slug && p.slug !== page.slug);
  return `
  <section class="seo" aria-labelledby="seo-h">
    <div class="seo-inner">
      <h2 id="seo-h">${esc(page.heading)}</h2>
      <p>${esc(page.intro)}</p>
      <ol class="seo-steps">
        ${page.steps.map((s) => `<li>${esc(s)}</li>`).join("\n        ")}
      </ol>
      <h2>Questions people ask</h2>
      <div class="seo-faq">
        ${page.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("\n        ")}
      </div>
      <p class="seo-note">${esc(SAFE_NOTE)}</p>
      <nav class="seo-links" aria-label="Downloaders">
        ${page.slug ? `<a href="/">Download from any site</a>` : ""}
        ${others.map((p) => `<a href="${pagePath(p)}">${esc(p.label)}</a>`).join("\n        ")}
      </nav>
    </div>
  </section>
`;
}

function headFor(page, site) {
  const url = `${site}${pagePath(page)}`;
  const title = esc(page.title);
  const desc = esc(page.description);
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: SITE_NAME,
      url,
      description: plain(page.description),
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: page.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
    },
  ];
  // "<" is escaped so the JSON can never close the script tag early.
  const json = JSON.stringify(ld).replace(/</g, "\\u003c");
  return `  <link rel="canonical" href="${esc(url)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${desc}">
  <meta property="og:url" content="${esc(url)}">
  <meta name="twitter:card" content="summary">
  <script type="application/ld+json">${json}</script>
`;
}

/** Turns public/index.html into the page for `page`. */
export function renderPage(template, page, site) {
  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(page.title)}</title>`);
  html = html.replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(page.description)}">`);
  html = html.replace("</head>", `${headFor(page, site)}</head>`);
  html = html.replace(/(<span class="when-public">)[\s\S]*?(<\/span>)/, `$1${page.h1}$2`);
  html = html.replace(/(<p class="lede when-public">)[\s\S]*?(<\/p>)/, `$1${esc(page.lede)}$2`);
  if (page.slug) html = html.replace('class="display display-app"', 'class="display display-app is-long"');
  html = html.replace('<footer class="foot">', `${bodyFor(page)}\n  <footer class="foot">`);
  return html;
}

export function sitemapXml(site, lastmod) {
  const urls = PAGES.map(
    (p) => `  <url><loc>${esc(site + pagePath(p))}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
