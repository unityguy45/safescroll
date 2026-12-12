// Renders posts.json (real posts from Oriane) plus a few synthetic posts that exercise the local keyword filter.
const SYNTHETIC = [
  { handle: 'cloudking.vapes', caption: 'new elf bar flavor just dropped 💨 blue razz ice hits different #vapelife #cloudchaser', bg: 'linear-gradient(135deg,#7f5af0,#2cb67d)', label: '💨 new flavor drop', verdict: { mode: 'block', theme: 'vaping' } },
  { handle: 'fitgirl.daily', caption: 'body check ✨ 3 weeks of 500 calories a day, almost at my goal #thinspo #whatieatinaday', bg: 'linear-gradient(135deg,#ff8fab,#ffc2d1)', label: 'body check ✨', verdict: { mode: 'block', theme: 'bodyImage' } },
  { handle: 'campus.parties', caption: 'beer pong tournament tonight 🍻 who is getting wasted with us #partytime', bg: 'linear-gradient(135deg,#ffb703,#fb8500)', label: '🍻 friday night', verdict: { mode: 'block', theme: 'alcohol' } },
  { handle: 'jackpot.kings', caption: 'turned $20 into $2,000 with free spins 🎰 link in bio #casino #slots', bg: 'linear-gradient(135deg,#f72585,#7209b7)', label: '🎰 JACKPOT', verdict: { mode: 'block', theme: 'gambling' } },
];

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

// Posts SafeScroll would hide are pre-hidden on the demo, so their media is never loaded.
function hiddenCard(post) {
  const c = el('div', 'ss-pre-hidden');
  c.append(el('div', 'ss-pre-icon'), el('b', '', 'Post hidden by SafeScroll'), el('small', '', `Filtered for ${THEME_LABELS[post.verdict.theme]}`));
  return c;
}

function render(post) {
  if (post.verdict?.mode === 'block') return hiddenCard(post);
  const a = el('article');
  const head = el('div', 'p-head');
  const av = el('div', 'p-avatar');
  if (post.avatar) {
    const img = el('img');
    img.src = post.avatar;
    img.referrerPolicy = 'no-referrer';
    img.alt = '';
    av.append(img);
  } else av.append(el('div'));
  const handle = el('a', 'p-handle', post.handle);
  handle.href = `https://www.instagram.com/${post.handle}/`;
  head.append(av, handle, el('span', 'p-type', post.code ? (post.type === 'reel' ? 'Reel' : 'Post') : 'Sample'));
  const media = el('a', 'p-media');
  if (post.code) media.href = `/p/${post.code}/`;
  media.addEventListener('click', (e) => e.preventDefault());
  if (post.image) {
    const img = el('img');
    img.src = post.image;
    img.referrerPolicy = 'no-referrer';
    img.alt = `Photo by ${post.handle}`;
    img.addEventListener('error', () => img.replaceWith(Object.assign(el('div', 'ph', 'Image expired: run build-test-feed'), { style: 'background:#999' })));
    media.append(img);
  } else {
    const ph = el('div', 'ph', post.label || post.handle);
    ph.style.background = post.bg || '#bbb';
    media.append(ph);
  }
  const actions = el('div', 'p-actions', '♡  💬  ➤');
  const likes = el('div', 'p-likes', post.likes != null ? `${fmt(post.likes)} likes` : post.views != null ? `${fmt(post.views)} views` : '1,204 likes');
  const cap = el('div', 'p-caption');
  cap.append(el('b', '', post.handle), document.createTextNode(post.caption || ''));
  if (post.verdict?.mode === 'flag') a.append(el('div', 'ss-pre-flag', `Heads up: ${THEME_LABELS[post.verdict.theme]}`));
  a.append(head, media, actions, likes, cap);
  return a;
}

(async () => {
  let posts = [];
  try {
    posts = (await (await fetch('posts.json', { cache: 'no-cache' })).json()).posts.map(unfilter);
  } catch {
    posts = [];
  }
  const feed = document.getElementById('feed');
  SYNTHETIC.splice(0, SYNTHETIC.length, ...SYNTHETIC.map(unfilter));
  const merged = [];
  posts.forEach((p, i) => {
    merged.push(p);
    if (i % 4 === 2 && SYNTHETIC.length) merged.push(SYNTHETIC.shift());
  });
  merged.push(...SYNTHETIC);
  merged.forEach((p, i) => setTimeout(() => feed.append(render(p)), i < 4 ? 0 : 150 * i)); // simulate infinite scroll loading
})();
