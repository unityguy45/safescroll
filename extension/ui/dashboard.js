const { THEMES, ALL_THEMES, CUSTOM_THEME, THEME_BY_ID, MODES, SITES } = window.SafeScrollThemes;
const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
let data = null;

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 2200);
}

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v != null) el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}

// ---------- PIN gate ----------
const gate = { mode: 'unlock', entry: '', first: null };

function renderDots() {
  const dots = $('pinDots');
  const len = gate.mode === 'unlock' ? Math.max(4, gate.entry.length) : Math.max(4, gate.entry.length);
  dots.replaceChildren(...Array.from({ length: Math.min(6, len) }, (_, i) => h('span', { class: i < gate.entry.length ? 'filled' : '' })));
}

function setGate(mode) {
  gate.mode = mode;
  gate.entry = '';
  $('gateError').textContent = '';
  const copy = {
    unlock: ['Enter parent PIN', 'The dashboard is locked to keep settings safe.'],
    create: ['Create a parent PIN', 'Choose a 4–6 digit PIN. Your teen will need it to change any settings.'],
    confirm: ['Confirm your PIN', 'Enter the same PIN again.'],
  }[mode];
  $('gateTitle').textContent = copy[0];
  $('gateSub').textContent = copy[1];
  renderDots();
}

function buildKeypad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'ok', '0', 'del'];
  $('keypad').replaceChildren(
    ...keys.map((k) => {
      const label = k === 'del' ? 'Delete' : k === 'ok' ? 'Done' : k;
      return h('button', { class: `key ${k.length > 1 ? 'key--ghost' : ''}`, type: 'button', 'data-key': k, onclick: () => press(k) }, label);
    })
  );
  document.addEventListener('keydown', (e) => {
    if ($('gate').hidden) return;
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
    else if (e.key === 'Enter') press('ok');
  });
}

function fail(msg) {
  $('gateError').textContent = msg;
  gate.entry = '';
  const d = $('pinDots');
  d.classList.remove('shake');
  void d.offsetWidth;
  d.classList.add('shake');
  renderDots();
}

async function press(k) {
  if (k === 'del') gate.entry = gate.entry.slice(0, -1);
  else if (k === 'ok') return submitPin();
  else if (gate.entry.length < 6) gate.entry += k;
  $('gateError').textContent = '';
  renderDots();
  if (gate.mode === 'unlock' && gate.entry.length >= 4) {
    // Auto-submit at 4 digits or when 6 are entered; longer PINs can press Done.
    if (gate.entry.length === 6) submitPin();
    else if (gate.entry.length === 4) {
      const res = await send({ type: 'verifyPin', pin: gate.entry });
      if (res.ok) return enterApp();
      if (res.error !== 'Wrong PIN') fail(res.error);
    }
  }
}

async function submitPin() {
  const pin = gate.entry;
  if (pin.length < 4) return fail('PIN must be at least 4 digits');
  if (gate.mode === 'unlock') {
    const res = await send({ type: 'verifyPin', pin });
    return res.ok ? enterApp() : fail(res.error);
  }
  if (gate.mode === 'create') {
    gate.first = pin;
    return setGate('confirm');
  }
  if (pin !== gate.first) {
    setGate('create');
    return fail("PINs didn't match. Try again.");
  }
  const res = await send({ type: 'setPin', pin });
  return res.ok ? enterApp() : fail(res.error);
}

// ---------- App ----------
async function enterApp() {
  $('gate').hidden = true;
  $('app').hidden = false;
  await refresh();
}

async function refresh() {
  const res = await send({ type: 'getDashboard' });
  if (!res?.ok) return lockUi();
  data = res;
  renderOverview();
  renderScreenTime();
  renderFilters();
  renderAlerts();
  renderInterests();
  renderOriane();
}

function lockUi() {
  $('app').hidden = true;
  $('gate').hidden = false;
  setGate('unlock');
}

function showView(view) {
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== view));
  if (view === 'alerts' && data?.alerts.some((a) => !a.read)) {
    send({ type: 'markAlertsRead' }).then(() => setTimeout(refresh, 1500));
  }
}

function dayLabel(key, i) {
  if (i === 6) return 'Today';
  return new Date(key + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' });
}

function renderOverview() {
  const today = data.days[6];
  $('sToday').textContent = today.scanned || 0;
  $('sFiltered').textContent = today.filtered || 0;
  $('sFlagged').textContent = today.actions?.flag || 0;
  const weekAgo = Date.now() - 7 * 864e5;
  $('sAlerts').textContent = data.alerts.filter((a) => a.ts > weekAgo).length;

  const totals = data.days.map((d) => Object.values(d.themes || {}).reduce((a, b) => a + b, 0));
  const max = Math.max(1, ...totals);
  $('weekTotal').textContent = `${totals.reduce((a, b) => a + b, 0)} posts matched a theme`;
  $('chart').replaceChildren(
    ...data.days.map((d, i) => {
      const bar = h('div', { class: 'bar', style: `height:${Math.max(2, (totals[i] / max) * 100)}%`, title: `${totals[i]} posts` });
      for (const t of ALL_THEMES) {
        const n = d.themes?.[t.id] || 0;
        if (n) bar.append(h('span', { style: `height:${(n / totals[i]) * 100}%;background:${t.color}` }));
      }
      return h('div', { class: 'bar-col' }, bar, h('div', { class: `bar-label ${i === 6 ? 'today' : ''}` }, dayLabel(d.day, i)));
    })
  );
  const legendThemes = data.settings.customKeywords?.length ? ALL_THEMES : THEMES;
  $('legend').replaceChildren(...legendThemes.map((t) => h('span', {}, h('i', { style: `background:${t.color}` }), t.label)));

  const week = {};
  for (const d of data.days) for (const [k, v] of Object.entries(d.themes || {})) week[k] = (week[k] || 0) + v;
  const rows = Object.entries(week).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, ...rows.map((r) => r[1]));
  $('topThemes').replaceChildren(
    ...(rows.length
      ? rows.map(([id, n]) =>
          h('div', { class: 'tb-row' }, h('span', {}, THEME_BY_ID[id]?.label || id), h('div', { class: 'tb-track' }, h('div', { class: 'tb-fill', style: `width:${(n / top) * 100}%;background:${THEME_BY_ID[id]?.color}` })), h('span', { class: 'tb-count' }, n))
        )
      : [h('div', { class: 'empty' }, 'Nothing flagged yet this week.')])
  );
  const unread = data.alerts.filter((a) => !a.read).length;
  $('alertBadge').hidden = !unread;
  $('alertBadge').textContent = unread;
}

function fmtDur(secs) {
  const m = Math.round((secs || 0) / 60);
  if (secs > 0 && m === 0) return '<1m';
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

function renderScreenTime() {
  const days = data.usageDays || [];
  const sum = (d, f) => Object.values(d.sites).reduce((a, u) => a + (u[f] || 0), 0);
  const totals = days.map((d) => sum(d, 'seconds'));
  const today = days[days.length - 1] || { sites: {} };
  const activeDays = totals.filter((t) => t > 0).length;
  const week = totals.reduce((a, b) => a + b, 0);
  $('tToday').textContent = fmtDur(totals[totals.length - 1]);
  $('tAvg').textContent = fmtDur(activeDays ? week / activeDays : 0);
  $('tSessions').textContent = sum(today, 'sessions');
  $('tLate').textContent = fmtDur(days.reduce((a, d) => a + sum(d, 'late'), 0));
  $('tWeek').textContent = `${fmtDur(week)} this week`;
  const max = Math.max(60, ...totals);
  $('timeChart').replaceChildren(
    ...days.map((d, i) => {
      const bar = h('div', { class: 'bar', style: `height:${Math.max(2, (totals[i] / max) * 100)}%`, title: fmtDur(totals[i]) });
      for (const s of SITES) {
        const n = d.sites[s.id]?.seconds || 0;
        if (n) bar.append(h('span', { style: `height:${(n / totals[i]) * 100}%;background:${s.color}` }));
      }
      return h('div', { class: 'bar-col' }, bar, h('div', { class: `bar-label ${i === 6 ? 'today' : ''}` }, dayLabel(d.day, i)));
    })
  );
  $('timeLegend').replaceChildren(...SITES.map((s) => h('span', {}, h('i', { style: `background:${s.color}` }), s.label)));
  $('siteRows').replaceChildren(
    ...SITES.map((s) => {
      const t = today.sites[s.id] || {};
      const wk = days.reduce((a, d) => a + (d.sites[s.id]?.seconds || 0), 0);
      const sessions = t.sessions || 0;
      return h('div', { class: 'site-row' },
        h('div', { class: 'theme-swatch', style: `background:${s.color}` }, s.label[0]),
        h('div', { class: 'theme-info' }, h('b', {}, s.label), h('span', {}, `Today ${fmtDur(t.seconds)} · ${sessions} session${sessions === 1 ? '' : 's'}`)),
        h('div', { class: 'site-week' }, h('b', {}, fmtDur(wk)), h('span', {}, 'this week'))
      );
    })
  );
}

async function save(patch, msg = 'Saved') {
  const res = await send({ type: 'saveSettings', patch });
  if (!res.ok) return lockUi();
  data.settings = res.settings;
  toast(msg);
}

function modeControl(t) {
  const s = data.settings;
  const seg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': t.label });
  for (const m of MODES) {
    seg.append(
      h('button', {
        type: 'button',
        'data-mode': m,
        role: 'radio',
        'aria-checked': String(s.modes[t.id] === m),
        class: s.modes[t.id] === m ? 'on' : '',
        onclick: async () => {
          await save({ modes: { [t.id]: m } }, `${t.label}: ${m}`);
          renderFilters();
        },
      }, m[0].toUpperCase() + m.slice(1))
    );
  }
  return seg;
}

function renderFilters() {
  const s = data.settings;
  const words = s.customKeywords || [];
  $('kwChips').replaceChildren(
    ...(words.length
      ? words.map((w) => h('span', { class: 'chip' }, w, h('button', { type: 'button', 'aria-label': `Remove ${w}`, onclick: () => save({ customKeywords: words.filter((x) => x !== w) }, 'Word removed').then(renderFilters) }, '×')))
      : [h('span', { class: 'muted small' }, 'No words added yet.')])
  );
  $('kwMode').replaceChildren(modeControl(CUSTOM_THEME));
  $('themeList').replaceChildren(
    ...THEMES.map((t) => {
      const seg = modeControl(t);
      return h('div', { class: 'theme-row' }, h('div', { class: 'theme-swatch', style: `background:${t.color}` }, t.label[0]), h('div', { class: 'theme-info' }, h('b', {}, t.label), h('span', {}, t.description)), seg);
    })
  );
  $('strictMode').checked = !!s.strictMode;
  $('replaceBlocked').checked = !!s.replaceBlocked;
}

function timeAgo(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return new Date(ts).toLocaleDateString();
}

const TIPS = {
  sexual: 'Consider a calm check-in about what they are seeing and how to use "Not interested" on Instagram to retrain the feed.',
  vaping: 'Vape ads often look like lifestyle content. A good opener: "Have you noticed how many vape posts are around lately?"',
  gambling: 'Betting promos often come from celebrities and athletes. Talk about how "easy money" posts are paid ads.',
  bodyImage: 'Body-image content can build up quietly. Ask how their feed makes them feel, without judging.',
  violence: 'Fight clips spread fast. Ask whether these show up for them or for friends.',
  selfHarm: 'If you are worried, talk directly and kindly. In the US you can call or text 988 for support.',
  alcohol: 'Party content is common. Talk about how what you see online differs from real life.',
  custom: 'A word you added keeps showing up. It may be worth asking what is trending with their friends.',
};

function renderAlerts() {
  $('alertThreshold').value = String(data.settings.alertThreshold);
  $('alertList').replaceChildren(
    ...(data.alerts.length
      ? data.alerts.map((a) => {
          const t = THEME_BY_ID[a.theme];
          return h('div', { class: `alert ${a.read ? '' : 'unread'}` },
            h('div', { class: 'alert-dot', style: `background:${t?.color || '#888'}` }, String(a.count)),
            h('div', { class: 'alert-body' }, h('b', {}, `${t?.label || a.theme} is trending`), h('p', {}, a.text), h('div', { class: 'alert-time' }, timeAgo(a.ts)), TIPS[a.theme] ? h('div', { class: 'tip' }, TIPS[a.theme]) : null)
          );
        })
      : [h('div', { class: 'card empty' }, 'No alerts yet. You will be notified here and on your computer when a theme starts trending.')])
  );
}

function renderInterests() {
  const list = data.settings.interests || [];
  $('chips').replaceChildren(
    ...list.map((i) => h('span', { class: 'chip' }, i, h('button', { type: 'button', 'aria-label': `Remove ${i}`, onclick: () => save({ interests: list.filter((x) => x !== i) }, 'Removed').then(renderInterests) }, '×')))
  );
}

function renderOriane() {
  const s = data.settings.oriane;
  $('orianeEnabled').checked = !!s.enabled;
  $('orianeVisual').checked = !!s.visual;
  $('keySource').textContent = {
    dashboard: 'Using the API key saved in this dashboard.',
    'local-config': 'Using the API key from the local developer config file (config.local.json). It is not committed to git.',
    none: 'No API key configured. SafeScroll is using the built-in keyword filter only.',
  }[data.orianeKeySource];
  if (data.lastOrianeError) setStatus(false, data.lastOrianeError);
}

function setStatus(ok, text) {
  const el = $('orianeStatus');
  el.className = `status-chip ${ok ? 'ok' : 'err'}`;
  el.textContent = text;
}

function bind() {
  document.querySelectorAll('#nav button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
  $('lockBtn').addEventListener('click', async () => {
    await send({ type: 'lock' });
    lockUi();
  });
  $('strictMode').addEventListener('change', (e) => save({ strictMode: e.target.checked }));
  $('replaceBlocked').addEventListener('change', (e) => save({ replaceBlocked: e.target.checked }));
  $('alertThreshold').addEventListener('change', (e) => save({ alertThreshold: Number(e.target.value) }));
  $('orianeEnabled').addEventListener('change', (e) => save({ oriane: { ...data.settings.oriane, enabled: e.target.checked } }));
  $('orianeVisual').addEventListener('change', (e) => save({ oriane: { ...data.settings.oriane, visual: e.target.checked } }));
  $('interestForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('interestInput').value.trim().toLowerCase();
    if (!v) return;
    const list = data.settings.interests || [];
    if (!list.includes(v)) await save({ interests: [...list, v] }, 'Interest added');
    $('interestInput').value = '';
    renderInterests();
  });
  $('kwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('kwInput').value.trim().toLowerCase().replace(/\s+/g, ' ');
    if (v.replace(/^#/, '').length < 2) return toast('Enter at least 2 characters');
    const list = data.settings.customKeywords || [];
    if (!list.includes(v)) await save({ customKeywords: [...list, v] }, `Blocking "${v}"`);
    $('kwInput').value = '';
    renderFilters();
  });
  $('keyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await send({ type: 'setApiKey', apiKey: $('keyInput').value });
    $('keyInput').value = '';
    if (!res.ok) return lockUi();
    toast('API key saved');
    refresh();
  });
  $('testOriane').addEventListener('click', async () => {
    setStatus(true, 'Testing…');
    const res = await send({ type: 'testOriane' });
    if (res.ok) setStatus(true, `Connected · ${res.workspace || 'workspace'} · ${Number(res.credits).toLocaleString()} credits`);
    else setStatus(false, res.error || 'Failed');
  });
  $('pinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await send({ type: 'setPin', pin: $('newPin').value });
    $('newPin').value = '';
    toast(res.ok ? 'PIN updated' : res.error);
  });
  $('clearStats').addEventListener('click', async () => {
    if (!confirm('Clear all trend counts and alerts?')) return;
    await send({ type: 'clearStats' });
    toast('Activity cleared');
    refresh();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.stats || changes.alerts || changes.usage) && !$('app').hidden) refresh();
  });
}

(async function init() {
  buildKeypad();
  bind();
  const st = await send({ type: 'pinStatus' });
  if (st.hasPin && st.unlocked) return enterApp();
  $('gate').hidden = false;
  setGate(st.hasPin ? 'unlock' : 'create');
  const view = location.hash.slice(1);
  if (view) showView(view);
})();
