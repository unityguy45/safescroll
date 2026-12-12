// Minimal chrome.* extension API shim so the Chrome extension's JS runs unchanged inside an Android WebView.
// Storage, notifications and Oriane HTTP calls go through the native SafeScrollNative bridge; the API key stays native.
(() => {
  if (window.__ssShim) return;
  window.__ssShim = true;
  const N = window.SafeScrollNative;
  const ASSET_BASE = 'https://appassets.androidplatform.net/assets/extension/';
  const pending = new Map();
  let seq = 0;
  const storageListeners = [];
  const bgListeners = [];
  const contentListeners = [];
  let phase = 'bg';

  const fire = (changes) => storageListeners.forEach((l) => { try { l(changes, 'local'); } catch (e) { console.warn(e); } });
  const decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));

  window.__ssNative = {
    resolve(id, payload) {
      const p = pending.get(id);
      if (p) { pending.delete(id); p(payload); }
    },
    settingsChanged() { fire({ settings: {} }); },
  };
  window.__ssSetPhase = (p) => { phase = p; };

  function nativeCall(method, arg) {
    return new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, resolve);
      N[method](id, JSON.stringify(arg));
    });
  }

  const keyList = (keys) => (keys == null ? null : Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys));
  const local = {
    async get(keys) { return JSON.parse(N.storageGet(JSON.stringify(keyList(keys)))); },
    async set(obj) {
      N.storageSet(JSON.stringify(Object.entries(obj).map(([k, v]) => [k, v === undefined ? null : JSON.stringify(v)])));
      fire(Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, { newValue: v }])));
    },
    async remove(keys) { N.storageRemove(JSON.stringify([].concat(keys))); },
  };
  const sessionData = {};
  const session = {
    async get(keys) {
      const ks = keyList(keys) || Object.keys(sessionData);
      return Object.fromEntries(ks.filter((k) => k in sessionData).map((k) => [k, sessionData[k]]));
    },
    async set(obj) { Object.assign(sessionData, obj); },
  };

  const sender = () => ({ url: location.href, tab: { id: 1 } });
  window.chrome = window.chrome || {};
  Object.assign(window.chrome, {
    runtime: {
      getURL: (p) => ASSET_BASE + p,
      sendMessage(msg) {
        return new Promise((resolve) => {
          let done = false;
          const respond = (v) => { if (!done) { done = true; resolve(v); } };
          bgListeners.forEach((l) => l(msg, sender(), respond));
          if (!bgListeners.length) respond(undefined);
        });
      },
      onMessage: { addListener(fn) { (phase === 'bg' ? bgListeners : contentListeners).push(fn); } },
      onInstalled: { addListener() {} },
      openOptionsPage() { N.openDashboard(); },
    },
    tabs: {
      sendMessage(_tabId, msg) {
        contentListeners.forEach((l) => l(msg, {}, () => {}));
        return Promise.resolve();
      },
    },
    notifications: {
      create(_id, opts) { N.notify(opts.title || '', opts.message || ''); },
      onClicked: { addListener() {} },
    },
    storage: { local, session, onChanged: { addListener(fn) { storageListeners.push(fn); } } },
  });
  window.importScripts = () => {};

  const origFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url ?? String(input);
    if (url === ASSET_BASE + 'config.local.json') {
      return new Response(JSON.stringify(N.hasNativeKey() ? { orianeApiKey: '__native__' } : {}), { status: 200 });
    }
    if (url.startsWith('https://connect.oriane.xyz/')) {
      const res = await nativeCall('http', { url, method: init.method || 'GET', headers: init.headers || {}, body: init.body || null });
      return new Response(res.status === 204 ? null : decode(res.body || ''), { status: res.status || 599, headers: { 'Content-Type': 'application/json' } });
    }
    return origFetch(input, init);
  };
})();
