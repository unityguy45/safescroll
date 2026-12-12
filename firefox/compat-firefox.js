// Firefox: point the shared code's `chrome` at the promise-based `browser` API.
if (typeof browser !== 'undefined' && globalThis.chrome !== browser) {
  try {
    globalThis.chrome = browser;
  } catch (e) {
    console.warn('[SafeScroll] could not alias chrome to browser', e);
  }
}
