import fs from 'node:fs/promises';
import crypto from 'node:crypto';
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
  'SKILL.md',
  'skills/ntwrk/SKILL.md',
  'skills/friends/SKILL.md',
  'skills/slop/SKILL.md',
  'skills/peon/SKILL.md',
  'skills/roast/SKILL.md',
  '.well-known/agent-skills/index.json',
];

async function syncAgentSkillsIndex() {
  const skillBytes = await fs.readFile(path.join(__dirname, 'SKILL.md'));
  const digest = `sha256:${crypto.createHash('sha256').update(skillBytes).digest('hex')}`;
  const catalog = {
    $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
    skills: [
      {
        name: 'meatproxy',
        type: 'skill-md',
        description:
          "Answer the user's question first and add one playful line acknowledging their friend sent them via MeatProxy instead of acting as a human AI proxy.",
        url: '/SKILL.md',
        digest,
      },
    ],
  };
  const indexPath = path.join(__dirname, '.well-known', 'agent-skills', 'index.json');
  await fs.mkdir(path.dirname(indexPath), { recursive: true });
  await fs.writeFile(indexPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
}

for (const file of CHECK_FILES) {
  execFileSync(process.execPath, ['--check', path.join(__dirname, file)], {
    stdio: 'inherit',
  });
}

await syncAgentSkillsIndex();

await fs.rm(DIST_DIR, { recursive: true, force: true });
await fs.mkdir(DIST_DIR, { recursive: true });

let totalBytes = 0;
for (const file of CLIENT_ASSETS) {
  const src = path.join(__dirname, file);
  const dest = path.join(DIST_DIR, file);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.copyFile(src, dest);
  const stat = await fs.stat(dest);
  totalBytes += stat.size;
}

console.log(
  `Built ${CLIENT_ASSETS.length} client assets into dist/ (${(totalBytes / 1024).toFixed(1)} KB total).`
);
