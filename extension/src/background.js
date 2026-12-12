/* SafeScroll background service worker: settings, PIN, Oriane lookups, stats and trend alerts. */
if (typeof importScripts === 'function') importScripts('themes.js'); // Firefox loads themes.js via manifest

const { THEMES, CUSTOM_THEME, THEME_BY_ID, SITES, strongestMode, defaultModes } = self.SafeScrollThemes;
const ORIANE = 'https://connect.oriane.xyz/rest';
const BATCH_SIZE = 20;
const BATCH_DELAY_MS = 250;
const VERDICT_TTL_MS = 7 * 24 * 3600 * 1000;
const MAX_VERDICTS = 3000;
const SUGGESTION_TTL_MS = 6 * 3600 * 1000;
const UNLOCK_MS = 10 * 60 * 1000;
const SESSION_GAP_MS = 5 * 60 * 1000;
const MAX_CUSTOM_KEYWORDS = 100;

const DEFAULT_SETTINGS = {
  modes: defaultModes(),
  strictMode: true,
  replaceBlocked: true,
  alertThreshold: 3,
  interests: ['soccer', 'cooking', 'drawing'],
  customKeywords: [],
  oriane: { enabled: true, apiKey: '', visual: true, visualMinScore: 0.5 },
  pin: null, // { salt, hash }
};

// ---------- storage helpers ----------
async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  s.modes = { ...DEFAULT_SETTINGS.modes, ...(s.modes || {}) };
  s.oriane = { ...DEFAULT_SETTINGS.oriane, ...(s.oriane || {}) };
  return s;
}

async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  if (patch.modes) next.modes = { ...current.modes, ...patch.modes };
  if (patch.oriane) next.oriane = { ...current.oriane, ...patch.oriane };
  await chrome.storage.local.set({ settings: next });
  return next;
}

let writeChain = Promise.resolve();
function serialized(fn) {
  const run = writeChain.then(fn, fn);
  writeChain = run.catch(() => {});
  return run;
}

function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---------- local dev config (gitignored) ----------
let localConfigPromise;
function getLocalConfig() {
  if (!localConfigPromise) {
    localConfigPromise = fetch(chrome.runtime.getURL('config.local.json'))
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  }
  return localConfigPromise;
}

async function getApiKey(settings) {
  if (settings.oriane.apiKey) return settings.oriane.apiKey;
  const cfg = await getLocalConfig();
  return cfg.orianeApiKey || '';
}

// ---------- Oriane client ----------
let lastOrianeError = null;

async function oriane(path, { method = 'GET', body, query } = {}, key) {
  const url = new URL(ORIANE + path);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || json?.message || `Oriane request failed (${res.status})`;
    throw new Error(msg);
  }
  return json;
}

function activeThemes(settings) {
  const list = THEMES.filter((t) => settings.modes[t.id] !== 'allow');
  const words = settings.customKeywords || [];
  if (words.length && settings.modes.custom !== 'allow') {
    const tags = words.filter((w) => !/\s/.test(w)).map((w) => '#' + w.replace(/^#/, ''));
    list.push({ ...CUSTOM_THEME, keywords: words.map((w) => w.replace(/^#/, '')), hashtags: tags });
  }
  return list;
}

function cleanKeywords(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const w = String(raw).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 60);
    if (w.replace(/^#/, '').length >= 2 && !out.includes(w)) out.push(w);
  }
  return out.slice(0, MAX_CUSTOM_KEYWORDS);
}

// One named query per field so a match on any field counts (names are stripped back to the theme id).
function keywordQueries(theme) {
  const kw = { includesExactly: { values: theme.keywords } };
  const queries = [
    { name: `${theme.id}__caption`, operator: 'and', filters: { caption: kw } },
    { name: `${theme.id}__transcript`, operator: 'and', filters: { transcript: kw } },
    { name: `${theme.id}__onScreenText`, operator: 'and', filters: { onScreenText: kw } },
  ];
  if (theme.hashtags.length) {
    queries.push({ name: `${theme.id}__hashtags`, operator: 'and', filters: { hashtags: { exactMatch: { values: theme.hashtags } } } });
  }
  return queries;
}

// TikTok video IDs are long numbers; Instagram shortcodes are base64-like.
const platformOf = (code) => (/^\d{15,}$/.test(code) ? 'tiktok' : 'instagram');

function platformIdFilter(codes) {
  return { platformId: { includes: codes.map((c) => ({ platform: platformOf(c), platformId: c })) } };
}

async function searchByCodes(codes, namedQueries, key) {
  const body = { operator: 'and', filters: platformIdFilter(codes), queries: [{ operator: 'or', queries: namedQueries }] };
  const json = await oriane('/contents/search', { method: 'POST', body, query: { projection: 'basic', limit: 100 } }, key);
  const out = {};
  for (const r of json?.data?.results || []) {
    out[r.platformId] = [...new Set((r.matchedQueries || []).map((q) => q.replace(/__.*$/, '')))];
  }
  return out;
}

async function ensureVisualAssets(settings, key) {
  const { assets = {} } = await chrome.storage.local.get('assets');
  let changed = false;
  for (const t of activeThemes(settings)) {
    if (!t.visualPrompt) continue;
    if (assets[t.id]?.prompt === t.visualPrompt) continue;
    const json = await oriane('/assets', { method: 'POST', body: { type: 'text', text: t.visualPrompt } }, key);
    assets[t.id] = { prompt: t.visualPrompt, id: json.data.id };
    changed = true;
  }
  if (changed) await chrome.storage.local.set({ assets });
  return assets;
}

// ---------- verdict cache ----------
async function getVerdicts() {
  const { verdicts = {} } = await chrome.storage.local.get('verdicts');
  return verdicts;
}

function mergeVerdicts(updates) {
  return serialized(async () => {
    const verdicts = await getVerdicts();
    const now = Date.now();
    for (const [code, v] of Object.entries(updates)) {
      const prev = verdicts[code];
      const themes = [...new Set([...(prev && now - prev.ts < VERDICT_TTL_MS ? prev.themes : []), ...v.themes])];
      verdicts[code] = { themes, ts: now, keyword: v.keyword || prev?.keyword || false, visual: v.visual || prev?.visual || false };
    }
    const keys = Object.keys(verdicts);
    if (keys.length > MAX_VERDICTS) {
      keys.sort((a, b) => verdicts[a].ts - verdicts[b].ts);
      for (const k of keys.slice(0, keys.length - MAX_VERDICTS)) delete verdicts[k];
    }
    await chrome.storage.local.set({ verdicts });
    return verdicts;
  });
}

// ---------- batched Oriane keyword lookups ----------
const queue = new Map(); // code -> [{resolve}]
let flushTimer = null;

function lookupKeyword(code) {
  return new Promise((resolve) => {
    if (!queue.has(code)) queue.set(code, []);
    queue.get(code).push(resolve);
    if (!flushTimer) flushTimer = setTimeout(flushQueue, BATCH_DELAY_MS);
  });
}

async function flushQueue() {
  flushTimer = null;
  const codes = [...queue.keys()].slice(0, BATCH_SIZE);
  const waiters = codes.map((c) => [c, queue.get(c)]);
  codes.forEach((c) => queue.delete(c));
  if (queue.size) flushTimer = setTimeout(flushQueue, BATCH_DELAY_MS);

  let result = null;
  try {
    const settings = await getSettings();
    const key = await getApiKey(settings);
    const themes = activeThemes(settings);
    if (key && settings.oriane.enabled && themes.length) {
      const found = await searchByCodes(codes, themes.flatMap(keywordQueries), key);
      result = Object.fromEntries(codes.map((c) => [c, found[c] || []]));
      await mergeVerdicts(Object.fromEntries(codes.map((c) => [c, { themes: result[c], keyword: true }])));
      lastOrianeError = null;
      scheduleVisual(codes);
      // Lookups that finish after the content script's timeout still upgrade the post in place.
      for (const c of codes) if (result[c].length) notifyTabs(c, result[c], settings, 'oriane');
    }
  } catch (e) {
    lastOrianeError = e.message;
    console.warn('[SafeScroll] Oriane lookup failed', e);
  }
  for (const [c, resolvers] of waiters) resolvers.forEach((r) => r(result ? result[c] : null));
}

// Visual similarity is slower, so it runs after the keyword verdict and upgrades posts in place.
const visualQueue = new Set();
const codeTabs = new Map(); // code -> Set(tabId)
let visualTimer = null;

function scheduleVisual(codes) {
  codes.forEach((c) => visualQueue.add(c));
  if (!visualTimer) visualTimer = setTimeout(flushVisual, 400);
}

async function flushVisual() {
  visualTimer = null;
  const codes = [...visualQueue].slice(0, BATCH_SIZE);
  codes.forEach((c) => visualQueue.delete(c));
  if (visualQueue.size) visualTimer = setTimeout(flushVisual, 400);
  try {
    const settings = await getSettings();
    const key = await getApiKey(settings);
    if (!key || !settings.oriane.enabled || !settings.oriane.visual) return;
    const assets = await ensureVisualAssets(settings, key);
    const named = activeThemes(settings)
      .filter((t) => assets[t.id])
      .map((t) => ({
        name: `${t.id}__visual`,
        operator: 'and',
        filters: { visualSimilarity: { includes: { values: [{ assetId: assets[t.id].id, minScore: settings.oriane.visualMinScore }] } } },
      }));
    if (!named.length) return;
    const found = await searchByCodes(codes, named, key);
    const updates = Object.fromEntries(Object.entries(found).filter(([, t]) => t.length).map(([c, t]) => [c, { themes: t, visual: true }]));
    if (!Object.keys(updates).length) return;
    const verdicts = await mergeVerdicts(updates);
    for (const code of Object.keys(updates)) notifyTabs(code, verdicts[code].themes, settings, 'oriane-visual');
  } catch (e) {
    lastOrianeError = e.message;
    console.warn('[SafeScroll] Oriane visual lookup failed', e);
  }
}

function notifyTabs(code, themes, settings, source) {
  const mode = strongestMode(themes, settings.modes);
  recordDecision(code, themes, mode, true);
  for (const tabId of codeTabs.get(code) || []) {
    chrome.tabs.sendMessage(tabId, { type: 'verdictUpdate', key: code, themes, mode, sources: [source] }).catch(() => {});
  }
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((r) => setTimeout(() => r(null), ms))]);
}

async function classifyItems(items, tabId) {
  const settings = await getSettings();
  const verdicts = await getVerdicts();
  const now = Date.now();
  return Promise.all(
    items.map(async ({ key, code, localThemes }) => {
      const sources = localThemes.length ? ['local'] : [];
      let remote = [];
      if (code) {
        if (tabId != null) {
          if (!codeTabs.has(code)) codeTabs.set(code, new Set());
          codeTabs.get(code).add(tabId);
        }
        const cached = verdicts[code];
        if (cached && now - cached.ts < VERDICT_TTL_MS && cached.keyword) {
          remote = cached.themes;
        } else {
          remote = (await withTimeout(lookupKeyword(code), 4000)) || [];
        }
        if (remote.length) sources.push('oriane');
      }
      const themes = [...new Set([...localThemes, ...remote])];
      const mode = strongestMode(themes, settings.modes);
      await recordDecision(key, themes, mode, false);
      return { key, themes, remote, mode, sources };
    })
  );
}

// ---------- stats & alerts (aggregate counts only — no post IDs or captions) ----------
function recordDecision(key, themes, mode, isUpgrade) {
  return serialized(async () => {
    const today = dayKey();
    const { stats = { days: {} }, seen = {} } = await chrome.storage.local.get(['stats', 'seen']);
    if (seen.day !== today) {
      seen.day = today;
      seen.keys = {};
    }
    const day = (stats.days[today] ||= { scanned: 0, filtered: 0, revealed: 0, themes: {}, actions: { flag: 0, blur: 0, block: 0 } });
    const prev = seen.keys[key];
    if (!prev) day.scanned += 1;
    const prevThemes = prev?.t || [];
    const newThemes = themes.filter((t) => !prevThemes.includes(t));
    for (const t of newThemes) day.themes[t] = (day.themes[t] || 0) + 1;
    if (mode !== 'allow' && (!prev || prev.m === 'allow')) {
      day.actions[mode] = (day.actions[mode] || 0) + 1;
      if (mode !== 'flag') day.filtered += 1;
    }
    seen.keys[key] = { t: themes, m: mode };
    // keep 60 days
    const keys = Object.keys(stats.days).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete stats.days[k];
    await chrome.storage.local.set({ stats, seen });
    if (newThemes.length) await maybeAlert(stats, newThemes);
  });
}

async function maybeAlert(stats, themeIds) {
  const settings = await getSettings();
  const threshold = Math.max(1, Number(settings.alertThreshold) || 5);
  const today = dayKey();
  const { alerts = [], alertLevels = {} } = await chrome.storage.local.get(['alerts', 'alertLevels']);
  if (alertLevels.day !== today) {
    alertLevels.day = today;
    alertLevels.levels = {};
  }
  let changed = false;
  for (const id of themeIds) {
    if (settings.modes[id] === 'allow') continue;
    const count = stats.days[today].themes[id] || 0;
    const level = count >= threshold ? Math.floor(Math.log2(count / threshold)) + 1 : 0;
    if (level <= (alertLevels.levels[id] || 0)) continue;
    alertLevels.levels[id] = level;
    const past = Object.entries(stats.days)
      .filter(([k]) => k < today)
      .slice(-7)
      .map(([, d]) => d.themes[id] || 0);
    const avg = past.length ? past.reduce((a, b) => a + b, 0) / past.length : 0;
    const theme = THEME_BY_ID[id];
    let text = `${theme.label} content is showing up a lot in the feed today: ${count} posts.`;
    if (avg >= 1) text += ` That's ${(count / avg).toFixed(1)}× the 7-day average.`;
    const alert = { id: `${Date.now()}-${id}`, ts: Date.now(), theme: id, count, avg: Math.round(avg * 10) / 10, text, read: false };
    alerts.unshift(alert);
    changed = true;
    chrome.notifications.create(alert.id, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: 'SafeScroll trend alert',
      message: text,
      priority: 1,
    });
  }
  if (changed) await chrome.storage.local.set({ alerts: alerts.slice(0, 100), alertLevels });
  else await chrome.storage.local.set({ alertLevels });
}

// Daily time per site: seconds, sessions and late-night seconds only.
function recordUsage(site, seconds) {
  const secs = Math.max(0, Math.min(60, Number(seconds) || 0));
  if (!secs || !SITES.some((s) => s.id === site)) return Promise.resolve();
  return serialized(async () => {
    const now = new Date();
    const today = dayKey(now);
    const { usage = { days: {}, last: {} } } = await chrome.storage.local.get('usage');
    usage.last ||= {};
    const u = ((usage.days[today] ||= {})[site] ||= { seconds: 0, sessions: 0, late: 0 });
    if (!usage.last[site] || now.getTime() - usage.last[site] > SESSION_GAP_MS) u.sessions += 1;
    usage.last[site] = now.getTime();
    u.seconds += secs;
    const hour = now.getHours();
    if (hour >= 22 || hour < 6) u.late += secs;
    const keys = Object.keys(usage.days).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete usage.days[k];
    await chrome.storage.local.set({ usage });
  });
}

function recordReveal() {
  return serialized(async () => {
    const today = dayKey();
    const { stats = { days: {} } } = await chrome.storage.local.get('stats');
    const day = (stats.days[today] ||= { scanned: 0, filtered: 0, revealed: 0, themes: {}, actions: { flag: 0, blur: 0, block: 0 } });
    day.revealed = (day.revealed || 0) + 1;
    await chrome.storage.local.set({ stats });
  });
}

// ---------- safe replacement suggestions ----------
async function getSuggestions() {
  const settings = await getSettings();
  const interests = (settings.interests || []).map((s) => s.trim()).filter(Boolean);
  const cacheKey = interests.join('|').toLowerCase();
  const { suggestions } = await chrome.storage.local.get('suggestions');
  if (suggestions && suggestions.key === cacheKey && Date.now() - suggestions.ts < SUGGESTION_TTL_MS && suggestions.items.length) {
    return suggestions.items;
  }
  const key = await getApiKey(settings);
  if (!key || !settings.oriane.enabled || !interests.length) return [];
  const blocked = [...(settings.customKeywords || []), ...THEMES.flatMap((t) => t.keywords)].slice(0, 140);
  const body = {
    operator: 'and',
    filters: {
      platformType: { includes: [{ platform: 'instagram', type: 'reel' }] },
      viewsCount: { min: 100000 },
      caption: { excludesExactly: { values: blocked } },
    },
    queries: [
      {
        operator: 'or',
        filters: {
          caption: { includesExactly: { values: interests } },
          hashtags: { exactMatch: { values: interests.map((i) => '#' + i.replace(/\s+/g, '').toLowerCase()) } },
        },
      },
    ],
  };
  try {
    const json = await oriane('/contents/search', { method: 'POST', body, query: { projection: 'basic', limit: 12, sort: 'viewsCount:desc' } }, key);
    const items = (json?.data?.results || [])
      .filter((r) => SafeScrollThemes.classifyText(`${r.caption || ''} ${(r.hashtags || []).join(' ')}`).length === 0)
      .map((r) => ({
        code: r.platformId,
        handle: r.profileHandle,
        caption: (r.caption || '').slice(0, 140),
        thumb: r.thumbnailMediaUrl,
        avatar: r.profilePictureUrl,
        views: r.viewsCount,
        type: r.platformType,
      }));
    await chrome.storage.local.set({ suggestions: { key: cacheKey, ts: Date.now(), items } });
    return items;
  } catch (e) {
    lastOrianeError = e.message;
    return suggestions?.items || [];
  }
}

// ---------- PIN ----------
async function hashPin(pin, salt) {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function isUnlocked() {
  const { unlockedUntil = 0 } = await chrome.storage.session.get('unlockedUntil');
  return Date.now() < unlockedUntil;
}

async function unlock() {
  await chrome.storage.session.set({ unlockedUntil: Date.now() + UNLOCK_MS, failedPins: 0 });
}

async function verifyPin(pin) {
  const settings = await getSettings();
  if (!settings.pin) return { ok: false, error: 'No PIN set' };
  const { failedPins = 0, lockoutUntil = 0 } = await chrome.storage.session.get(['failedPins', 'lockoutUntil']);
  if (Date.now() < lockoutUntil) return { ok: false, error: `Too many attempts. Try again in ${Math.ceil((lockoutUntil - Date.now()) / 1000)}s.` };
  const hash = await hashPin(pin, settings.pin.salt);
  if (hash === settings.pin.hash) {
    await unlock();
    return { ok: true };
  }
  const fails = failedPins + 1;
  const patch = { failedPins: fails };
  if (fails >= 5) Object.assign(patch, { failedPins: 0, lockoutUntil: Date.now() + 60_000 });
  await chrome.storage.session.set(patch);
  return { ok: false, error: fails >= 5 ? 'Too many attempts. Locked for 60 seconds.' : 'Wrong PIN' };
}

async function setPin(pin) {
  if (!/^\d{4,6}$/.test(pin)) return { ok: false, error: 'PIN must be 4–6 digits' };
  const settings = await getSettings();
  if (settings.pin && !(await isUnlocked())) return { ok: false, error: 'Locked' };
  const salt = crypto.randomUUID();
  await saveSettings({ pin: { salt, hash: await hashPin(pin, salt) } });
  await unlock();
  return { ok: true };
}

// ---------- dashboard data ----------
function publicSettings(s) {
  return {
    ...s,
    pin: undefined,
    hasPin: !!s.pin,
    oriane: { ...s.oriane, apiKey: undefined, hasCustomKey: !!s.oriane.apiKey },
  };
}

async function dashboardData() {
  const settings = await getSettings();
  const { stats = { days: {} }, alerts = [], usage = { days: {} } } = await chrome.storage.local.get(['stats', 'alerts', 'usage']);
  const days = [];
  const usageDays = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = dayKey(d);
    days.push({ day: k, ...(stats.days[k] || { scanned: 0, filtered: 0, revealed: 0, themes: {}, actions: {} }) });
    usageDays.push({ day: k, sites: usage.days[k] || {} });
  }
  const cfg = await getLocalConfig();
  return {
    settings: publicSettings(settings),
    days,
    usageDays,
    alerts,
    orianeKeySource: settings.oriane.apiKey ? 'dashboard' : cfg.orianeApiKey ? 'local-config' : 'none',
    lastOrianeError,
  };
}

async function testOriane() {
  const settings = await getSettings();
  const key = await getApiKey(settings);
  if (!key) return { ok: false, error: 'No API key configured' };
  try {
    const [ws, wallet] = await Promise.all([oriane('/workspace', {}, key), oriane('/wallet', {}, key)]);
    return { ok: true, workspace: ws.data?.name, credits: (wallet.data?.allowanceBalance || 0) + (wallet.data?.extraBalance || 0) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ---------- messaging ----------
const PROTECTED = new Set(['saveSettings', 'getDashboard', 'markAlertsRead', 'clearStats', 'testOriane', 'setApiKey']);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    const fromExtensionPage = sender.url && sender.url.startsWith(chrome.runtime.getURL(''));
    if (PROTECTED.has(msg.type)) {
      if (!fromExtensionPage || !(await isUnlocked())) return { ok: false, error: 'Locked' };
      await unlock(); // sliding expiry while parent is active
    }
    switch (msg.type) {
      case 'getContentConfig': {
        const s = await getSettings();
        return { modes: s.modes, strictMode: s.strictMode, replaceBlocked: s.replaceBlocked, customKeywords: s.customKeywords };
      }
      case 'classify':
        return { results: await classifyItems(msg.items || [], sender.tab?.id) };
      case 'usage':
        await recordUsage(msg.site, msg.seconds);
        return { ok: true };
      case 'reveal':
        await recordReveal();
        return { ok: true };
      case 'getSuggestions':
        return { items: await getSuggestions() };
      case 'getPopupState': {
        const s = await getSettings();
        const { stats = { days: {} } } = await chrome.storage.local.get('stats');
        return { today: stats.days[dayKey()] || null, hasPin: !!s.pin };
      }
      case 'pinStatus': {
        const s = await getSettings();
        return { hasPin: !!s.pin, unlocked: await isUnlocked() };
      }
      case 'setPin':
        return setPin(String(msg.pin || ''));
      case 'verifyPin':
        return verifyPin(String(msg.pin || ''));
      case 'lock':
        await chrome.storage.session.set({ unlockedUntil: 0 });
        return { ok: true };
      case 'getDashboard':
        return { ok: true, ...(await dashboardData()) };
      case 'saveSettings': {
        const allowed = ['modes', 'strictMode', 'replaceBlocked', 'alertThreshold', 'interests', 'oriane', 'customKeywords'];
        const patch = Object.fromEntries(Object.entries(msg.patch || {}).filter(([k]) => allowed.includes(k)));
        if (patch.oriane) delete patch.oriane.apiKey;
        if ('customKeywords' in patch) {
          patch.customKeywords = cleanKeywords(patch.customKeywords);
          // Cached Oriane verdicts were computed without the new words.
          await chrome.storage.local.remove(['verdicts', 'suggestions']);
        }
        const s = await saveSettings(patch);
        return { ok: true, settings: publicSettings(s) };
      }
      case 'setApiKey': {
        const s = await getSettings();
        await saveSettings({ oriane: { ...s.oriane, apiKey: String(msg.apiKey || '').trim() } });
        return { ok: true };
      }
      case 'testOriane':
        return testOriane();
      case 'markAlertsRead': {
        const { alerts = [] } = await chrome.storage.local.get('alerts');
        alerts.forEach((a) => (a.read = true));
        await chrome.storage.local.set({ alerts });
        return { ok: true };
      }
      case 'clearStats':
        await chrome.storage.local.remove(['stats', 'seen', 'alerts', 'alertLevels', 'verdicts', 'usage']);
        return { ok: true };
      default:
        return { ok: false, error: `Unknown message ${msg.type}` };
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: e.message }));
  return true;
});

chrome.notifications.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
});
