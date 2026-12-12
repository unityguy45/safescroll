#!/usr/bin/env node
// Builds dist/firefox (unpacked) and dist/safescroll-firefox.zip from extension/.
// Usage: node scripts/build-firefox.mjs [--with-local-config]   (local config is for dev only; never ship it)
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import { execFileSync } from 'child_process';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'extension');
const out = join(root, 'dist', 'firefox');
const withConfig = process.argv.includes('--with-local-config');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(src, out, { recursive: true, filter: (p) => withConfig || !p.endsWith('config.local.json') });
cpSync(join(root, 'firefox', 'compat-firefox.js'), join(out, 'src', 'compat-firefox.js'));

const COMPAT = 'src/compat-firefox.js';
// Firefox match patterns can't carry a port, so the local test feed is matched as any localhost port.
const m = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8').replaceAll('http://localhost:8787/*', 'http://localhost/*'));
m.background = { scripts: [COMPAT, 'src/themes.js', 'src/background.js'] };
m.browser_specific_settings = {
  gecko: { id: 'safescroll@safescroll.app', strict_min_version: '128.0', data_collection_permissions: { required: ['none'] } },
};
for (const cs of m.content_scripts) cs.js = [COMPAT, ...cs.js];
writeFileSync(join(out, 'manifest.json'), JSON.stringify(m, null, 2) + '\n');

for (const page of ['dashboard.html', 'popup.html']) {
  const p = join(out, page);
  const html = readFileSync(p, 'utf8');
  writeFileSync(p, html.replace(/(\s*)<script /, `$1<script src="${COMPAT}"></script>$1<script `));
}

const zip = join(root, 'dist', withConfig ? 'safescroll-firefox-dev.zip' : 'safescroll-firefox.zip');
if (existsSync(zip)) rmSync(zip);
execFileSync('zip', ['-qr', zip, '.'], { cwd: out });
console.log(`Built ${out}\nPackaged ${zip}`);
