/* SafeScroll content script: classifies Instagram posts (feed, grids, Reels, post pages) and TikTok videos (For You, grids, video pages), then applies flag / blur / block. */
(() => {
  const T = window.SafeScrollThemes;
  const root = document.documentElement;
  root.classList.add('ss-on', 'ss-strict');

  const CODE_RE = /\/(?:p|reel|reels|tv)\/(?!audio\/)([A-Za-z0-9_-]{5,})/;
  const POST_SELECTOR = 'article';
  const PAGE_RE = /^\/(?:p|reel|tv)\/([A-Za-z0-9_-]{5,})/;
  const REELS_RE = /^\/reels\/([A-Za-z0-9_-]{5,})/;
  const HIDING = ['pending', 'blur', 'block'];
  const SITE =
    /(^|\.)tiktok\.com$/.test(location.hostname) || (!/(^|\.)instagram\.com$/.test(location.hostname) && /\/tiktok(\/|$)/.test(location.pathname))
      ? 'tiktok'
      : 'instagram';
  const TT_CODE_RE = /\/(?:video|photo)\/(\d{8,})/;
  const TT_PAGE_RE = /^\/@[^/]+\/(?:video|photo)\/(\d{8,})/;
  const TT_TILE = '[data-e2e="explore-item"], [data-e2e="user-post-item"], [data-e2e="search_top-item"], [data-e2e="search_video-item"]';
  const state = new WeakMap(); // el -> { key, themes, mode, revealed }
  const byKey = new Map(); // key -> Set(el)
  let config = { modes: T.defaultModes(), strictMode: true, replaceBlocked: true, customKeywords: [] };
  let suggestions = null;
  let suggestionIndex = 0;
  let pending = [];
  let sendTimer = null;

  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);

  async function loadConfig() {
    const c = await send({ type: 'getContentConfig' });
    if (c) config = c;
    root.classList.toggle('ss-strict', !!config.strictMode);
  }

  function hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return 'h' + (h >>> 0).toString(36);
  }

  const OURS = '.ss-overlay, .ss-flag';

  // The tallest box around a Reels video that holds only that video and isn't much wider than it.
  function reelBox(v) {
    let e = v.parentElement;
    const w = v.getBoundingClientRect().width || 1;
    while (
      e.parentElement &&
      e.parentElement.tagName !== 'MAIN' &&
      e.parentElement.querySelectorAll('video').length === 1 &&
      e.parentElement.getBoundingClientRect().width <= w * 1.3
    ) {
      e = e.parentElement;
    }
    return e;
  }

  function candidates() {
    return SITE === 'tiktok' ? ttCandidates() : igCandidates();
  }

  // TikTok: For You items are <article>s; grid cards (Explore, profiles, search) wrap a /video/ link.
  function ttCandidates() {
    const out = [...document.querySelectorAll('article')].map((el) => [el, 'reel']);
    if (TT_PAGE_RE.test(location.pathname)) {
      const v = [...document.querySelectorAll('video')].find((x) => !x.closest(`article, ${OURS}`));
      if (v) out.push([reelBox(v), 'page']);
    }
    const tiles = new Set();
    for (const a of document.querySelectorAll('a[href*="/video/"], a[href*="/photo/"]')) {
      if (a.closest(`article, ${OURS}`) || !TT_CODE_RE.test(a.getAttribute('href'))) continue;
      const r = a.getBoundingClientRect();
      if (r.width < 100 || r.height < 100) continue;
      tiles.add(a.closest(TT_TILE) || a);
    }
    for (const c of document.querySelectorAll('[data-e2e^="explore-hero-card"]')) {
      if (!c.closest(OURS) && c.getBoundingClientRect().width >= 100) tiles.add(c);
    }
    for (const t of tiles) out.push([t, 'tile']);
    return out;
  }

  function igCandidates() {
    const out = [...document.querySelectorAll(POST_SELECTOR)].map((el) => [el, 'feed']);
    const main = document.querySelector('main');
    if (!main) return out;
    const path = location.pathname;
    if (PAGE_RE.test(path) && !main.querySelector(POST_SELECTOR)) return [...out, [main, 'page']];
    const reels = [];
    if (REELS_RE.test(path)) {
      for (const v of main.querySelectorAll('video')) {
        if (!v.closest(`${POST_SELECTOR}, ${OURS}`)) reels.push(reelBox(v));
      }
      out.push(...[...new Set(reels)].map((el) => [el, 'reel']));
    }
    for (const a of main.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]')) {
      if (a.closest(`${POST_SELECTOR}, ${OURS}`) || reels.some((r) => r.contains(a))) continue;
      const r = a.getBoundingClientRect();
      if (r.width < 100 || r.height < 100) continue;
      out.push([a, 'tile']);
    }
    return out;
  }

  function visibleText(el) {
    const parts = [...el.children].filter((c) => !c.matches(OURS)).map((c) => c.innerText || c.textContent || '');
    const alts = [...el.querySelectorAll('img[alt]')].filter((i) => !i.closest(OURS)).map((i) => i.alt);
    return [...parts, ...alts].join(' ').replace(/\s+/g, ' ').trim().slice(0, 3000);
  }

  // TikTok shows the playing video's caption in one shared layer outside the <article>. It is only trusted once
  // the same article has been on screen for a second, so the previous video's caption is not attributed to it.
  const activeReel = { el: null, since: 0 };
  function activeCaption(el) {
    const r = el.getBoundingClientRect();
    if (Math.abs(r.top) > r.height / 2) return '';
    if (activeReel.el !== el) {
      activeReel.el = el;
      activeReel.since = Date.now();
      setTimeout(scan, 1100);
      return '';
    }
    if (Date.now() - activeReel.since < 1000) return '';
    const layer = document.querySelector('[data-e2e="anchoring-description-layer"]');
    return layer && !el.contains(layer) ? layer.innerText || '' : '';
  }

  function extractTikTok(el, kind) {
    let code = kind === 'page' ? location.pathname.match(TT_PAGE_RE)?.[1] || null : null;
    for (const a of code ? [] : el.matches('a[href]') ? [el] : el.querySelectorAll('a[href]')) {
      const m = !a.closest(OURS) && a.getAttribute('href').match(TT_CODE_RE);
      if (m) {
        code = m[1];
        break;
      }
    }
    if (!code) code = el.querySelector('[id^="xgwrapper-"]')?.id.match(/-(\d{8,})$/)?.[1] || null;
    let text = visibleText(el);
    if (kind === 'reel') text = `${text} ${activeCaption(el)}`.replace(/\s+/g, ' ').trim().slice(0, 3000);
    return { code, text, key: code || hash(text.slice(0, 400)) };
  }

  function extract(el, kind = 'feed') {
    if (SITE === 'tiktok') return extractTikTok(el, kind);
    let code = null;
    if (kind === 'page') code = location.pathname.match(PAGE_RE)?.[1] || null;
    if (kind === 'tile') code = el.getAttribute('href').match(CODE_RE)?.[1] || null;
    for (const a of code ? [] : el.querySelectorAll('a[href]')) {
      if (a.closest(OURS)) continue;
      const m = a.getAttribute('href').match(CODE_RE);
      if (m) {
        code = m[1];
        break;
      }
    }
    if (!code && kind === 'feed') {
      const m = location.pathname.match(CODE_RE);
      if (m && document.querySelectorAll(POST_SELECTOR).length === 1) code = m[1];
    }
    if (!code && kind === 'reel' && Math.abs(el.getBoundingClientRect().top) < 120) {
      code = location.pathname.match(REELS_RE)?.[1] || null;
    }
    const text = visibleText(el);
    return { code, text, key: code || hash(text.slice(0, 400)) };
  }

  function labels(themes) {
    return themes.map((id) => T.THEME_BY_ID[id]?.label).filter(Boolean);
  }

  function joinLabels(list) {
    const l = list.map((s) => s.toLowerCase());
    if (l.length <= 1) return l[0] || 'sensitive content';
    return `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
  }

  function shieldSvg() {
    return '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path fill="currentColor" d="M12 2 4 5v6c0 5.25 3.4 10.15 8 11 4.6-.85 8-5.75 8-11V5l-8-3Zm0 2.1 6 2.25V11c0 4.2-2.6 8.2-6 8.95C8.6 19.2 6 15.2 6 11V6.35l6-2.25Z"/></svg>';
  }

  function removeOverlay(el) {
    el.querySelectorAll(':scope > .ss-overlay, :scope > .ss-flag').forEach((n) => n.remove());
  }

  function makeEl(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function renderPending(el) {
    removeOverlay(el);
    const o = makeEl('div', 'ss-overlay ss-overlay--pending');
    o.innerHTML = `<div class="ss-pill"><span class="ss-spinner"></span>Checking post…</div>`;
    el.prepend(o);
  }

  function renderBlur(el, s) {
    removeOverlay(el);
    const o = makeEl('div', 'ss-overlay ss-overlay--blur');
    const card = makeEl('div', 'ss-card');
    const icon = makeEl('div', 'ss-icon');
    icon.innerHTML = shieldSvg();
    card.append(icon, makeEl('div', 'ss-title', 'Sensitive content'));
    card.append(makeEl('div', 'ss-text', `This post may include ${joinLabels(labels(s.themes))}. SafeScroll blurred it based on your family's settings.`));
    const btn = makeEl('button', 'ss-btn ss-btn--ghost', 'Show post');
    btn.type = 'button';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      s.revealed = true;
      send({ type: 'reveal' });
      apply(el);
    });
    card.append(btn);
    o.append(card);
    o.addEventListener('click', swallow);
    el.prepend(o);
  }

  function swallow(e) {
    e.preventDefault();
    e.stopPropagation();
  }

  // Grids, Reels and post pages keep their layout: the post is covered instead of collapsed.
  function renderCover(el, s) {
    removeOverlay(el);
    const o = makeEl('div', 'ss-overlay ss-overlay--cover');
    const card = makeEl('div', el.dataset.ssKind === 'tile' ? 'ss-card ss-card--sm' : 'ss-card');
    const icon = makeEl('div', 'ss-icon');
    icon.innerHTML = shieldSvg();
    card.append(icon, makeEl('div', 'ss-title', 'Post hidden'), makeEl('div', 'ss-text', `Filtered for ${joinLabels(labels(s.themes))}.`));
    o.append(card);
    o.addEventListener('click', swallow);
    el.prepend(o);
  }

  // Hidden or blurred videos must not keep playing sound behind the overlay.
  function syncVideos(el) {
    const hide = HIDING.includes(el.dataset.ssState);
    for (const v of el.querySelectorAll('video')) {
      if (hide && !v.paused) {
        v.dataset.ssPaused = '1';
        v.pause();
      } else if (!hide && v.dataset.ssPaused) {
        delete v.dataset.ssPaused;
        v.play().catch(() => {});
      }
    }
  }

  document.addEventListener(
    'play',
    (e) => {
      const box = e.target.closest?.('[data-ss-state]');
      if (box && HIDING.includes(box.dataset.ssState)) {
        e.target.dataset.ssPaused = '1';
        e.target.pause();
      }
    },
    true
  );

  function renderFlag(el, s) {
    removeOverlay(el);
    const f = makeEl('div', 'ss-flag');
    const dot = makeEl('span', 'ss-flag-dot');
    dot.style.background = T.THEME_BY_ID[s.themes[0]]?.color || '#888';
    f.append(dot, makeEl('span', '', `Heads up: ${joinLabels(labels(s.themes))}`));
    el.prepend(f);
  }

  function suggestionCard() {
    if (!suggestions || !suggestions.length) return null;
    const item = suggestions[suggestionIndex++ % suggestions.length];
    const a = makeEl('a', 'ss-suggest');
    a.href = `https://www.instagram.com/reel/${item.code}/`;
    a.target = '_blank';
    a.rel = 'noopener';
    if (item.thumb) {
      const img = makeEl('img', 'ss-suggest-thumb');
      img.src = item.thumb;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.remove());
      a.append(img);
    }
    const meta = makeEl('div', 'ss-suggest-meta');
    meta.append(makeEl('div', 'ss-suggest-handle', `@${item.handle}`), makeEl('div', 'ss-suggest-caption', item.caption || ''));
    a.append(meta);
    return a;
  }

  function renderBlock(el, s) {
    removeOverlay(el);
    const o = makeEl('div', 'ss-overlay ss-overlay--block');
    const head = makeEl('div', 'ss-block-head');
    const icon = makeEl('div', 'ss-icon ss-icon--sm');
    icon.innerHTML = shieldSvg();
    const txt = makeEl('div');
    txt.append(makeEl('div', 'ss-title', 'Post hidden'), makeEl('div', 'ss-text', `Filtered for ${joinLabels(labels(s.themes))}.`));
    head.append(icon, txt);
    o.append(head);
    if (config.replaceBlocked) {
      const card = suggestionCard();
      if (card) {
        o.append(makeEl('div', 'ss-suggest-label', 'Something you might like instead'), card);
      }
    }
    el.prepend(o);
  }

  function apply(el) {
    const s = state.get(el);
    if (!s) return;
    if (!s.themes) {
      el.dataset.ssState = 'pending';
      if (config.strictMode) renderPending(el);
      syncVideos(el);
      return;
    }
    let mode = T.strongestMode(s.themes, config.modes);
    if (mode === 'blur' && s.revealed) mode = 'flag';
    el.dataset.ssState = mode === 'allow' ? 'clear' : mode;
    el.dataset.ssThemes = s.themes.join(' ');
    if (mode === 'allow') removeOverlay(el);
    else if (mode === 'flag') renderFlag(el, s);
    else if (mode === 'blur') renderBlur(el, s);
    else if (el.dataset.ssKind === 'feed') renderBlock(el, s);
    else renderCover(el, s);
    syncVideos(el);
  }

  function track(el, key) {
    if (!byKey.has(key)) byKey.set(key, new Set());
    byKey.get(key).add(el);
  }

  const tracked = new Set();

  // Instagram reuses elements across navigations (e.g. <main>), so drop SafeScroll state from anything no longer a post.
  function release(el) {
    removeOverlay(el);
    delete el.dataset.ssState;
    delete el.dataset.ssThemes;
    delete el.dataset.ssKind;
    syncVideos(el);
    state.delete(el);
    tracked.delete(el);
  }

  function scan() {
    const found = candidates();
    const current = new Set(found.map(([el]) => el));
    for (const el of [...tracked]) if (!current.has(el)) release(el);
    for (const [el, kind] of found) {
      tracked.add(el);
      if (el.closest('.ss-overlay')) continue;
      el.dataset.ssKind = kind;
      const prev = state.get(el);
      const info = extract(el, kind);
      if (prev && (prev.key === info.key || !info.code)) {
        // Captions often render after the media; re-check the words when more text appears.
        if (prev.key === info.key && info.text.length > prev.text.length) {
          prev.text = info.text;
          const before = String(prev.themes);
          if (prev.themes) recompute(prev);
          if (prev.themes && String(prev.themes) !== before) apply(el);
        }
        // Re-attach overlays React may have removed.
        const needs = ['blur', 'block', 'flag'].includes(el.dataset.ssState) || (el.dataset.ssState === 'pending' && config.strictMode);
        if (needs && !el.querySelector(':scope > .ss-overlay, :scope > .ss-flag')) apply(el);
        continue;
      }
      if (!info.text && !info.code) continue;
      const s = { key: info.key, text: info.text, themes: null, remote: [], revealed: false };
      state.set(el, s);
      track(el, info.key);
      apply(el);
      pending.push({ key: info.key, code: info.code, localThemes: localThemes(s) });
    }
    if (pending.length && !sendTimer) sendTimer = setTimeout(flush, 60);
  }

  async function flush() {
    sendTimer = null;
    const items = pending.splice(0, 25);
    if (pending.length) sendTimer = setTimeout(flush, 60);
    const res = await send({ type: 'classify', items });
    const results = res?.results || items.map((i) => ({ key: i.key, themes: i.localThemes, remote: [] }));
    if (results.some((r) => T.strongestMode(r.themes, config.modes) === 'block') && config.replaceBlocked && !suggestions) {
      const sres = await send({ type: 'getSuggestions' });
      suggestions = sres?.items || [];
    }
    for (const r of results) setRemote(r.key, r.remote || []);
  }

  function localThemes(s) {
    return [...T.classifyText(s.text), ...T.classifyCustom(s.text, config.customKeywords)];
  }

  function recompute(s) {
    s.themes = [...new Set([...localThemes(s), ...s.remote])];
  }

  function setRemote(key, themes) {
    for (const el of byKey.get(key) || []) {
      const s = state.get(el);
      if (!s || s.key !== key) continue;
      s.remote = [...new Set([...s.remote, ...themes])];
      recompute(s);
      apply(el);
    }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'verdictUpdate') setRemote(msg.key, msg.themes);
  });

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    await loadConfig();
    suggestions = null;
    for (const set of byKey.values()) {
      for (const el of set) {
        const s = state.get(el);
        if (s && s.themes) recompute(s);
        apply(el);
      }
    }
  });

  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      scan();
    });
  });

  loadConfig().then(scan);
  const start = () => {
    observer.observe(document.documentElement, { childList: true, subtree: true });
    scan();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
