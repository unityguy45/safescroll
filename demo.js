// "Download the real thing" card and install steps, shown on the mock feeds.
(() => {
  const BASE = 'https://unityguy45.github.io/safescroll/';
  const ZIP = BASE + 'safescroll-chrome.zip';
  const REPO = 'https://github.com/unityguy45/safescroll';
  const LOGO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="10" fill="#5b4dd8"/><path d="M18 7l9 3.5v6.8c0 5.6-3.8 9.9-9 11.7-5.2-1.8-9-6.1-9-11.7v-6.8z" fill="#fff"/><path d="M14 18l3 3 5.5-6" stroke="#5b4dd8" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>');

  const cta = document.createElement('div');
  cta.className = 'ss-demo-cta';
  cta.innerHTML = `<img class="ss-demo-logo" alt="" src="${LOGO}"><div><b>Like what you see?</b><small id="ssDemoStatus">This demo shows what SafeScroll hides. Get it for your real feeds.</small></div><button class="ss-demo-btn" type="button">Download the real thing</button>`;

  const dlg = document.createElement('dialog');
  dlg.className = 'ss-demo-dialog';
  dlg.innerHTML = `<button class="ss-demo-close" aria-label="Close">×</button>
    <h2>Get SafeScroll</h2>
    <p>A Chrome extension that keeps Instagram and TikTok familiar while it hides explicit and risky posts. Parents set the rules behind a PIN.</p>
    <ol>
      <li>Download the zip and unzip it.</li>
      <li>Open <code>chrome://extensions</code> and turn on <b>Developer mode</b>.</li>
      <li>Click <b>Load unpacked</b> and pick the unzipped folder.</li>
      <li>Set a parent PIN. Add an Oriane API key in <b>Oriane AI</b> for full filtering, or use the built-in keyword filter.</li>
      <li>Open instagram.com or tiktok.com. Posts get filtered as you scroll.</li>
    </ol>
    <div class="ss-demo-row"><a class="ss-demo-btn" href="${ZIP}" download>Download for Chrome</a><a class="link" href="${REPO}" target="_blank" rel="noopener">Source on GitHub</a></div>`;

  cta.querySelector('button').onclick = () => dlg.showModal();

  // "See it without SafeScroll": two confirmations, then reload with ?unfiltered.
  const url = new URL(location.href);
  const unfiltered = url.searchParams.has('unfiltered');
  const raw = document.createElement('dialog');
  raw.className = 'ss-demo-dialog';
  const steps = [
    { h: 'Want to see what it looks like without SafeScroll?', p: 'This shows the same feed with nothing hidden.', yes: 'Yes, show me' },
    { h: 'Are you sure?', p: 'Some of these posts are oversexualized or promote vaping and gambling. That is exactly what SafeScroll hides.', yes: 'Yes, I’m sure' },
    { h: 'Before you continue', p: 'The posts and images on this page were sourced by Devin (an AI agent) from public posts in Oriane’s index, not by the creator of SafeScroll.', yes: 'Show the unfiltered feed' },
  ];
  let step = 0;
  const showStep = () => {
    const st = steps[step];
    raw.innerHTML = `<h2>${st.h}</h2><p>${st.p}</p><div class="ss-demo-row"><button class="ss-demo-btn" type="button" data-yes>${st.yes}</button><button class="ss-demo-no" type="button" data-no>No, keep it filtered</button></div>`;
    raw.querySelector('[data-no]').onclick = () => raw.close();
    raw.querySelector('[data-yes]').onclick = () => {
      if (++step < steps.length) return showStep();
      url.searchParams.set('unfiltered', '1');
      location.href = url;
    };
  };
  const rawLink = document.createElement('button');
  rawLink.type = 'button';
  rawLink.className = 'ss-demo-raw';
  if (unfiltered) {
    cta.querySelector('b').textContent = 'SafeScroll is off';
    cta.querySelector('#ssDemoStatus').textContent = 'You’re seeing this feed with nothing hidden.';
    rawLink.textContent = 'Turn SafeScroll back on';
    rawLink.onclick = () => {
      url.searchParams.delete('unfiltered');
      location.href = url;
    };
    const bar = document.createElement('div');
    bar.className = 'ss-demo-unfiltered';
    bar.textContent = 'Unfiltered view: this is the feed without SafeScroll. Images sourced by Devin (an AI agent), not by the creator of SafeScroll. ';
    const back = rawLink.cloneNode(true);
    back.onclick = rawLink.onclick;
    bar.append(back);
    document.querySelector('.banner')?.after(bar);
  } else {
    rawLink.textContent = 'See it without SafeScroll';
    rawLink.onclick = () => {
      step = 0;
      showStep();
      raw.showModal();
    };
  }
  cta.querySelector('div').append(rawLink);
  document.body.append(raw);
  dlg.querySelector('.ss-demo-close').onclick = () => dlg.close();
  dlg.addEventListener('click', (e) => e.target === dlg && dlg.close());
  document.body.append(cta, dlg);

  const status = cta.querySelector('#ssDemoStatus');
  const timer = setInterval(() => {
    if (!document.querySelector('[data-ss-state]')) return;
    clearInterval(timer);
    if (unfiltered) return;
    status.textContent = 'SafeScroll is on and filtering this feed.';
    status.classList.add('on');
    cta.querySelector('b').textContent = 'SafeScroll is running';
  }, 1000);
})();
