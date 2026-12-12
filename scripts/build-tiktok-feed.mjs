// Builds test-feed/tiktok/posts.json from real TikTok videos indexed by Oriane.
// Usage: ORIANE_API_KEY=... node scripts/build-tiktok-feed.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';

const keyFile = `${homedir()}/.config/teen-shield/oriane_key`;
const KEY = process.env.ORIANE_API_KEY || (existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : '');
if (!KEY) throw new Error('Set ORIANE_API_KEY');

// Safe sports clips mixed with a #vape clip, casino news and a calorie-deficit clip.
const ids = ['7669304558513917214', '7598137189582572822', '7503491626569043223', '7676338828298177810', '7589068703388650774', '7598058795650026770'];

const res = await fetch('https://connect.oriane.xyz/rest/contents/search?projection=basic&limit=20', {
  method: 'POST',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ operator: 'and', filters: { platformId: { includes: ids.map((platformId) => ({ platform: 'tiktok', platformId })) } } }),
});
const json = await res.json();
if (!res.ok) throw new Error(JSON.stringify(json));
const map = Object.fromEntries(json.data.results.map((r) => [r.platformId, r]));
const posts = ids
  .filter((id) => map[id])
  .map((id) => {
    const r = map[id];
    return { id, handle: r.profileHandle, avatar: r.profilePictureUrl || null, image: r.thumbnailMediaUrl || null, caption: r.caption || '', views: r.viewsCount ?? null, likes: r.likesCount ?? null };
  });
writeFileSync(new URL('../test-feed/tiktok/posts.json', import.meta.url), JSON.stringify({ generatedAt: new Date().toISOString(), posts }, null, 2));
console.log(`Wrote ${posts.length} videos`, posts.map((p) => `${p.id} ${p.handle} img=${!!p.image}`));
