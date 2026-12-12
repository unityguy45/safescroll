// Renders posts.json (real TikTok videos from Oriane) plus synthetic posts, using TikTok's own data-e2e markup.
const SYNTHETIC = [
  { handle: 'cloud.drops', caption: 'elf bar restock 💨 every flavor in stock, dm to order #vape #elfbar', bg: 'linear-gradient(135deg,#7f5af0,#2cb67d)', label: '💨 restock', verdict: { mode: 'block', theme: 'vaping' } },
  { handle: 'lock.of.the.day', caption: 'tonight’s 5-leg parlay 🔒 tail or fade? #sportsbetting #parlay', bg: 'linear-gradient(135deg,#f72585,#7209b7)', label: '🔒 5-leg parlay', verdict: { mode: 'block', theme: 'gambling' } },
  { handle: 'brunch.club', caption: 'crispy hashbrowns three ways 🥔 #brunch #recipe', bg: 'linear-gradient(135deg,#ffb703,#fb8500)', label: '🥔 hashbrowns' },
];
let fake = 9000000000000000001n;
// ?unfiltered shows the feed as it looks without SafeScroll (opened from the demo's "See it without SafeScroll" button).
const UNFILTERED = new URLSearchParams(location.search).has('unfiltered');
const unfilter = (p) => (UNFILTERED ? { ...p, image: p.image || p.unfilteredImage, avatar: p.avatar || p.unfilteredAvatar, verdict: undefined } : p);
const THEME_LABELS = { sexual: 'sexual & explicit content', vaping: 'vaping & drugs', gambling: 'gambling', bodyImage: 'body image & dieting', alcohol: 'alcohol & partying' };
const fmt = (n) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function media(post) {
  if (post.image) {
    const img = el('img');
    img.src = post.image;
    img.referrerPolicy = 'no-referrer';
    img.alt = '';
    img.addEventListener('error', () => img.replaceWith(Object.assign(el('div', 'ph', 'Thumbnail expired: run build-tiktok-feed'), { style: 'background:#444' })));
    return img;
  }
  const ph = el('div', 'ph', post.label);
  ph.style.background = post.bg;
  return ph;
}

// Videos SafeScroll would hide are pre-hidden on the demo, so their thumbnails are never loaded.
function hiddenCard(post, cls) {
  const c = el('div', `ss-pre-hidden ${cls}`);
  c.append(el('div', 'ss-pre-icon'), el('b', '', 'Video hidden by SafeScroll'), el('small', '', `Filtered for ${THEME_LABELS[post.verdict.theme]}`));
  return c;
}

function fypItem(post) {
  if (post.verdict?.mode === 'block') return hiddenCard(post, 'fyp-hidden');
  const a = el('article');
  a.dataset.e2e = 'recommend-list-item-container';
  const sec = el('section', 'fyp-media');
  sec.dataset.e2e = 'feed-video';
  const wrap = el('div');
  wrap.id = `xgwrapper-0-${post.id}`;
  wrap.style.height = '100%';
  wrap.append(media(post));
  const info = el('div', 'fyp-info');
  const h = el('a', 'fyp-handle', `@${post.handle}`);
  h.href = `/@${post.handle}`;
  const d = el('div', 'fyp-desc', post.caption);
  d.dataset.e2e = 'video-desc';
  info.append(h, d);
  sec.append(wrap, info);
  a.append(sec, el('div', 'fyp-actions', `♥ ${fmt(post.likes) || '12K'}\n💬\n↗`));
  return a;
}

function tile(post) {
  if (post.verdict?.mode === 'block') {
    const t = el('div', 'tile');
    t.append(hiddenCard(post, 'tile-hidden'));
    return t;
  }
  const t = el('div', 'tile');
  if (post.verdict?.mode === 'flag') t.append(el('div', 'ss-pre-flag', `Heads up: ${THEME_LABELS[post.verdict.theme]}`));
  t.dataset.e2e = 'explore-item';
  const a = el('a', 'thumb');
  a.href = `/@${post.handle}/video/${post.id}`;
  a.addEventListener('click', (e) => e.preventDefault());
  a.append(media(post));
  const d = el('div', 'tile-desc', post.caption);
  d.dataset.e2e = 'explore-card-desc';
  t.append(a, d, el('div', 'tile-user', `@${post.handle} · ${fmt(post.views)} views`));
  return t;
}

(async () => {
  let posts = [];
  try {
    posts = (await (await fetch('posts.json', { cache: 'no-cache' })).json()).posts.map(unfilter);
  } catch {
    posts = [];
  }
  const synth = SYNTHETIC.map((s) => unfilter({ ...s, id: String(fake++), views: 20000 }));
  const fyp = document.getElementById('fypList');
  [posts[0], posts[1], synth[0], posts[2], posts[3]].filter(Boolean).forEach((p) => fyp.append(fypItem(p)));
  const grid = document.getElementById('grid');
  [...posts, ...synth].forEach((p) => grid.append(tile(p)));
})();
