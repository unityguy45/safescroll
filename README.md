# SafeScroll: teen feed shield (Chrome extension + Android app)

## Why I made this

It's almost impossible to stay off social media, especially when you're young. The main problem is that the algorithm isn't really built for younger audiences. There are safeguards in place, but a lot of the time they don't do much.

So I made SafeScroll to counter that. It blocks anything that could be inappropriate before it reaches your feed, without taking away the feel of the app. As a kid, I don't like tools that feel too restrictive. SafeScroll keeps the same social media experience, just without the shackles.

## What it does

Keeps Instagram and TikTok familiar for teens while it filters explicit and risky posts. Filtering uses Oriane (transcripts, on-screen text, hashtags and visual similarity) plus a built-in keyword filter. Parents get a PIN-protected dashboard with per-theme **Allow / Flag / Blur / Block** controls, their own blocked words, screen time per app and high-level trend alerts. Alerts include counts only, never post history.

**Live demo:** https://unityguy45.github.io/safescroll/ (mock Instagram and TikTok feeds already filtered the way SafeScroll filters them, plus a download link for the Chrome extension). Redeploy with `./scripts/build-site.sh` and push `dist/site` to the `gh-pages` branch.

## Screenshots

All feed screenshots come from the local mock feeds in `test-feed/` (public posts from Oriane's index plus a few sample posts). No real account is shown.

| Instagram feed (mock) | Flagged post |
|---|---|
| ![Instagram mock feed](docs/screenshots/instagram-feed.png) | ![Flagged post](docs/screenshots/instagram-flag.png) |

| TikTok For You (mock) | TikTok Explore: hidden and flagged videos |
|---|---|
| ![TikTok For You](docs/screenshots/tiktok-foryou.png) | ![TikTok Explore](docs/screenshots/tiktok-explore.png) |

### Parent dashboard

| PIN | Overview |
|---|---|
| ![PIN](docs/screenshots/parent-pin.png) | ![Overview](docs/screenshots/parent-overview.png) |

| Screen time | Trend alerts |
|---|---|
| ![Screen time](docs/screenshots/parent-screen-time.png) | ![Alerts](docs/screenshots/parent-alerts.png) |

| Content filters and blocked words | Teen pop-up |
|---|---|
| ![Filters](docs/screenshots/parent-filters.png) | ![Teen pop-up](docs/screenshots/teen-popup.png) |

### Android app

| Feed with a hidden post swapped for a safe one | Dashboard |
|---|---|
| <img src="docs/screenshots/android-feed.png" width="270"> | <img src="docs/screenshots/android-dashboard.png" width="270"> |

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
   The TikTok mock (For You items and an Explore grid) is at http://localhost:8787/tiktok/. Rebuild its thumbnails with `node scripts/build-tiktok-feed.mjs`.

To refresh the mock feed with current posts from Oriane, run `node scripts/build-test-feed.mjs`. Instagram image links expire after a few days.

## Real Instagram

With the extension loaded, open https://www.instagram.com. The same filter runs on feed posts (`<article>` elements).

## Firefox

Same code as the Chrome extension, repackaged by `node scripts/build-firefox.mjs` into `dist/firefox/` and `dist/safescroll-firefox.zip`. Needs Firefox 128 or newer.

1. `./scripts/serve-test-feed.sh`
2. In Firefox open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** and pick `dist/safescroll-firefox.zip` (or `dist/firefox/manifest.json`).
3. The parent dashboard opens. Set a PIN and paste your Oriane key in **Oriane AI**.
4. Open http://localhost:8787, http://localhost:8787/tiktok/, instagram.com or tiktok.com.

Temporary add-ons are removed when Firefox restarts. A permanent install needs the add-on signed through addons.mozilla.org. If the feed isn't filtered, check `about:addons` → SafeScroll → **Permissions** and allow the sites.

Differences from the Chrome build, all applied by the build script: an event-page background instead of a service worker, a gecko add-on ID, `chrome` aliased to Firefox's `browser` API (`firefox/compat-firefox.js`), and the test feed matched as `http://localhost/*` because Firefox match patterns can't include a port.

## Android app (Safe-Web Client)

`mobile/android` is an Android app that wraps Instagram's mobile site in a WebView. It runs the **same** extension code: `themes.js`, `background.js`, `content.js`/`content.css` and `dashboard.html` are copied from `extension/` at build time. `mobile/shared/android-shim.js` provides the `chrome.*` APIs they need.

- The scripts are injected with `addDocumentStartJavaScript`, so posts stay blurred until they are checked.
- Storage, trend-alert notifications and Oriane HTTP calls go through a native bridge (`SafeBridge.kt`). A key set in `local.properties` stays native; page JS only sees a placeholder.
- The top bar switches between **Test feed** (the mock feed) and **Instagram**. The shield icon opens the PIN-protected parent dashboard.
- `intent://` "open in app" redirects are blocked.

Build and run (Android SDK 34, JDK 17):

```bash
cd mobile/android
echo "sdk.dir=$HOME/Android/Sdk" > local.properties
echo "oriane.apiKey=..." >> local.properties          # optional, gitignored
./gradlew installDebug                                 # emulator or USB phone
```

The test feed defaults to `http://10.0.2.2:8787/` (the emulator's address for your computer). On a real phone, run `BIND=0.0.0.0 ./scripts/serve-test-feed.sh` and build with `-PtestFeed.url=http://<laptop-ip>:8787/`. Then add that host to `res/xml/network_security_config.xml`, which only allows cleartext for the emulator.

Limits: the teen can still open the native Instagram app, so pair this with Android parental controls (Family Link) to block it. Any key built into the APK can be extracted from it, so use a backend proxy before you ship.

## How it works

| Part | File |
|---|---|
| Theme catalogue + keyword classifier | `extension/src/themes.js` |
| Content script (pending/blur/block/flag UI) | `extension/src/content.js`, `content.css` |
| Oriane lookups, verdict cache, stats, alerts, PIN | `extension/src/background.js` |
| Parent dashboard | `extension/dashboard.html`, `ui/dashboard.*` |
| Screen-time timer (Instagram, TikTok, YouTube) | `extension/src/usage.js` |
| Teen-facing popup | `extension/popup.html`, `ui/popup.*` |

- Each post's shortcode is looked up in batches with `POST /rest/contents/search`, filtered by `platformId`. Each theme is a set of named queries over caption, transcript, on-screen text and hashtags.
- Visual similarity runs as a second pass. It uses one Oriane text asset per theme, and posts it matches are upgraded in place.
- Posts Oriane hasn't indexed fall back to the local keyword classifier.
- Stats store only daily counts per theme. They never store post IDs or captions.
- **Blocked words:** parents add words in **Content filters**. They're matched locally against captions and hashtags, and through Oriane against captions, transcripts and on-screen text. They act as one extra theme with its own Allow/Flag/Blur/Block mode.
- **Screen time:** each site tab sends a 15-second heartbeat while it's visible and in use: focused on desktop, scrolled or tapped within the last 2 minutes, or playing a video. Only daily seconds, session counts and late-night seconds (10pm–6am) are stored. A new session starts after a 5-minute gap.

## Secrets

`extension/config.local.json`, `*.local.json` and `.env` are gitignored. Never commit an API key. Rotate any key that has been shared in plain text.
