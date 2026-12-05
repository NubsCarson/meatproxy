import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');

const CHECK_FILES = [
  'app.js',
  'icons.js',
  'presets.js',
  'receipt.js',
  'server.mjs',
  'worker.js',
  'build.mjs',
];

const CLIENT_ASSETS = [
  'index.html',
  'styles.css',
  'app.js',
  'icons.js',
  'presets.js',
  'receipt.js',
  'favicon.svg',
  'favicon-32.png',
  'favicon-192.png',
  'apple-touch-icon.png',
  'og-home.png',
  'og-share.png',
  'site.webmanifest',
  'robots.txt',
  'sitemap.xml',
  '_headers',
];

for (const file of CHECK_FILES) {
  execFileSync(process.execPath, ['--check', path.join(__dirname, file)], {
    stdio: 'inherit',
  });
}

await fs.rm(DIST_DIR, { recursive: true, force: true });
await fs.mkdir(DIST_DIR, { recursive: true });

let totalBytes = 0;
for (const file of CLIENT_ASSETS) {
  const src = path.join(__dirname, file);
  const dest = path.join(DIST_DIR, file);
  await fs.copyFile(src, dest);
  const stat = await fs.stat(dest);
  totalBytes += stat.size;
}

console.log(
  `Built ${CLIENT_ASSETS.length} client assets into dist/ (${(totalBytes / 1024).toFixed(1)} KB total).`
);
