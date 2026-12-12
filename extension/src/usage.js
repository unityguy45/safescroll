/* SafeScroll usage timer: counts active time on supported sites. Sends only "site + seconds". */
(() => {
  if (window.__ssUsage || window.top !== window) return;
  window.__ssUsage = true;
  const site = window.SafeScrollThemes?.siteFor(location.host);
  if (!site) return;
  const TICK_S = 15;
  const IDLE_MS = 2 * 60 * 1000;
  let lastActive = Date.now();
  for (const e of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) {
    addEventListener(e, () => { lastActive = Date.now(); }, { capture: true, passive: true });
  }
  const playing = () => [...document.querySelectorAll('video')].some((v) => !v.paused && !v.ended && v.readyState > 2);
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (!window.__ssShim && !document.hasFocus()) return; // desktop: window must be focused
    if (Date.now() - lastActive > IDLE_MS && !playing()) return;
    chrome.runtime.sendMessage({ type: 'usage', site, seconds: TICK_S }).catch(() => {});
  }, TICK_S * 1000);
})();
