# SafeScroll: teen feed shield (Chrome extension)

Keeps Instagram on the web familiar for teens while it filters explicit and risky posts. Filtering uses Oriane (transcripts, on-screen text, hashtags and visual similarity) plus a built-in keyword filter. Parents get a PIN-protected dashboard with per-theme **Allow / Flag / Blur / Block** controls and high-level trend alerts. Alerts include counts only, never post history.

## Try it safely (mock feed, no real account)

1. Add your Oriane key locally. The file is gitignored:
   ```bash
   ORIANE_API_KEY=... ./scripts/write-local-config.sh
   ```
   You can skip this and paste the key later in **Dashboard → Oriane AI** instead.
2. Start the mock Instagram feed: `./scripts/serve-test-feed.sh`. It serves http://localhost:8787.
3. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select `extension/`.
4. The dashboard opens. Create a parent PIN.
5. Open http://localhost:8787. Posts show as "Checking post…", then they are cleared, flagged, blurred or hidden.

To refresh the mock feed with current posts from Oriane, run `node scripts/build-test-feed.mjs`. Instagram image links expire after a few days.

## Real Instagram

With the extension loaded, open https://www.instagram.com. The same filter runs on feed posts (`<article>` elements).

## How it works

| Part | File |
|---|---|
| Theme catalogue + keyword classifier | `extension/src/themes.js` |
| Content script (pending/blur/block/flag UI) | `extension/src/content.js`, `content.css` |
| Oriane lookups, verdict cache, stats, alerts, PIN | `extension/src/background.js` |
| Parent dashboard | `extension/dashboard.html`, `ui/dashboard.*` |
| Teen-facing popup | `extension/popup.html`, `ui/popup.*` |

- Each post's shortcode is looked up in batches with `POST /rest/contents/search`, filtered by `platformId`. Each theme is a set of named queries over caption, transcript, on-screen text and hashtags.
- Visual similarity runs as a second pass. It uses one Oriane text asset per theme, and posts it matches are upgraded in place.
- Posts Oriane hasn't indexed fall back to the local keyword classifier.
- Stats store only daily counts per theme. They never store post IDs or captions.

## Secrets

`extension/config.local.json`, `*.local.json` and `.env` are gitignored. Never commit an API key. Rotate any key that has been shared in plain text.
