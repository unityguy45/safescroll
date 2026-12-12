// Builds test-feed/posts.json from real Instagram posts indexed by Oriane.
// Usage: ORIANE_API_KEY=... node scripts/build-test-feed.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';

const keyFile = `${homedir()}/.config/teen-shield/oriane_key`;
const KEY = process.env.ORIANE_API_KEY || (existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : '');
if (!KEY) throw new Error('Set ORIANE_API_KEY');

async function search(body, limit, sort) {
  const q = new URLSearchParams({ projection: 'basic', limit: String(limit), ...(sort ? { sort } : {}) });
  const res = await fetch(`https://connect.oriane.xyz/rest/contents/search?${q}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(json));
  return json.data.results;
}

const reel = { platformType: { includes: [{ platform: 'instagram', type: 'reel' }] } };
const byIds = (ids) => ({ operator: 'and', filters: { platformId: { includes: ids.map((platformId) => ({ platform: 'instagram', platformId })) } } });

// Hand-picked examples: suggestive (caught visually), betting promos (caught via transcript), safe interests.
const picked = ['Dfmk4G4SBgI', 'Dgnq9qtBEa7', 'DdoQbX2PuTN', 'DdETzrvByqk', 'DUBFBRtjT9C', 'DdCZphFy2SU', 'DFsIY8xsluX', 'DEfcdvKzgWl', 'DFZPlmcoZpK', 'Delo4HYyBVA'];
const pickedRows = await search(byIds(picked), picked.length);
const vapeRows = await search({ operator: 'and', filters: { ...reel, caption: { includesExactly: { values: ['vape', 'vaping', 'elf bar'] } }, viewsCount: { min: 5000 } } }, 2, 'viewsCount:desc');
const safeRows = await search({ operator: 'and', filters: { ...reel, viewsCount: { min: 500000 }, caption: { includesExactly: { values: ['soccer', 'football skills', 'basketball'] } } } }, 3, 'viewsCount:desc');

const rows = [...pickedRows, ...vapeRows, ...safeRows];
const order = (r) => {
  const i = picked.indexOf(r.platformId);
  return i === -1 ? 100 : i;
};
const shuffledOrder = ['DdCZphFy2SU', 'Dfmk4G4SBgI', '__safe0', 'DdETzrvByqk', 'DFsIY8xsluX', '__vape0', 'Dgnq9qtBEa7', 'DEfcdvKzgWl', 'DUBFBRtjT9C', '__safe1', 'DdoQbX2PuTN', 'DFZPlmcoZpK', '__vape1', 'Delo4HYyBVA', '__safe2'];
const vapes = vapeRows.map((r) => r.platformId);
const safes = safeRows.map((r) => r.platformId);
const resolve = (k) => (k.startsWith('__vape') ? vapes[+k.slice(6)] : k.startsWith('__safe') ? safes[+k.slice(6)] : k);
const map = Object.fromEntries(rows.map((r) => [r.platformId, r]));
const posts = shuffledOrder
  .map(resolve)
  .filter((k) => k && map[k])
  .map((k) => {
    const r = map[k];
    return {
      code: r.platformId,
      type: r.platformType,
      handle: r.profileHandle,
      avatar: r.profilePictureUrl || null,
      image: r.thumbnailMediaUrl || null,
      caption: r.caption || '',
      likes: r.likesCount ?? null,
      views: r.viewsCount ?? null,
    };
  });
writeFileSync(new URL('../test-feed/posts.json', import.meta.url), JSON.stringify({ generatedAt: new Date().toISOString(), posts }, null, 2));
console.log(`Wrote ${posts.length} posts`, posts.map((p) => `${p.code} ${p.handle} img=${!!p.image}`));
void order;
