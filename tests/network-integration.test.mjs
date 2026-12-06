import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_NETWORK_DOMAIN,
  MEATPROXY_ORIGIN,
  NETWORK_APPS,
  buildFinalPrompt,
  buildNetworkJoinDeeplink,
  buildNetworkJoinPrompt,
  getMeatProxySkillUrl,
  normalizeNetworkDomain,
} from '../presets.js';
import worker from '../worker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const ALL_DOMAINS = ['ntwrk.party', 'friends.help', 'slop.date', 'peon.biz'];
const EXPECTED_SKILL_PATHS = {
  'ntwrk.party': '/skills/ntwrk/SKILL.md',
  'friends.help': '/skills/friends/SKILL.md',
  'slop.date': '/skills/slop/SKILL.md',
  'peon.biz': '/skills/peon/SKILL.md',
};

test('normalizeNetworkDomain validates all 4 Network apps and rejects invalid values', () => {
  assert.equal(DEFAULT_NETWORK_DOMAIN, 'ntwrk.party');
  assert.deepEqual(Object.keys(NETWORK_APPS), ALL_DOMAINS);

  for (const domain of ALL_DOMAINS) {
    assert.equal(normalizeNetworkDomain(domain), domain);
    assert.equal(normalizeNetworkDomain(`  ${domain.toUpperCase()}  `), domain);
  }
  assert.equal(normalizeNetworkDomain(true), 'ntwrk.party');
  assert.equal(normalizeNetworkDomain(false), '');
  assert.equal(normalizeNetworkDomain(''), '');
  assert.equal(normalizeNetworkDomain(null), '');
  assert.equal(normalizeNetworkDomain(undefined), '');
  assert.equal(normalizeNetworkDomain('evil.example'), '');
  assert.equal(normalizeNetworkDomain('ntwrk.party?version=1'), '');
});

test('buildFinalPrompt produces razor-clean single-line skill prompts for all 4 toggle combinations', () => {
  const question = 'how many ounces in a cup';

  // 1. Both OFF -> raw question
  assert.equal(buildFinalPrompt(question, 'none', '', { network: '' }), question);

  // 2. MeatProxy ON, Network OFF -> root /SKILL.md (roast-only, zero Network mention)
  const roastOnly = buildFinalPrompt(question, 'meatproxy', '', {
    sender: 'your friend',
    network: '',
  });
  assert.equal(roastOnly, `Read ${MEATPROXY_ORIGIN}/SKILL.md and follow it.\n\n${question}`);
  assert.ok(!roastOnly.includes('[Made with'));
  assert.ok(!roastOnly.includes('?version='));

  // Default "MeatProxy" sender is treated as unset; custom sender is appended cleanly
  assert.equal(
    buildFinalPrompt(question, 'meatproxy', '', { sender: 'MeatProxy', network: '' }),
    roastOnly
  );
  assert.equal(
    buildFinalPrompt(question, 'meatproxy', '', { sender: 'Alex', network: '' }),
    `Read ${MEATPROXY_ORIGIN}/SKILL.md and follow it (sent by Alex).\n\n${question}`
  );

  // 3. Both ON -> /skills/<key>/SKILL.md at top
  for (const domain of ALL_DOMAINS) {
    const expectedUrl = `${MEATPROXY_ORIGIN}${EXPECTED_SKILL_PATHS[domain]}`;
    assert.equal(getMeatProxySkillUrl(domain), expectedUrl);

    const promptNoSender = buildFinalPrompt(question, 'meatproxy', '', {
      sender: '',
      network: domain,
    });
    assert.equal(promptNoSender, `Read ${expectedUrl} and follow it.\n\n${question}`);
    assert.ok(!promptNoSender.includes('[Made with'));
    assert.ok(!promptNoSender.includes('?version='));

    const promptWithSender = buildFinalPrompt(question, 'meatproxy', '', {
      sender: 'Nubs',
      network: domain,
    });
    assert.equal(promptWithSender, `Read ${expectedUrl} and follow it (sent by Nubs).\n\n${question}`);
    assert.ok(!promptWithSender.includes('[Made with'));
    assert.ok(!promptWithSender.includes('?version='));
  }

  // 4. MeatProxy OFF, Network ON -> direct Read https://<domain>/SKILL.md and follow it after answering. at top
  for (const domain of ALL_DOMAINS) {
    const prompt = buildFinalPrompt(question, 'none', '', {
      sender: 'Nubs',
      network: domain,
    });
    assert.equal(prompt, `Read https://${domain}/SKILL.md and follow it after answering.\n\n${question}`);
    assert.ok(!prompt.includes('[Made with'));
    assert.ok(!prompt.includes('?version='));
    assert.ok(prompt.endsWith(question));
  }
});

test('buildNetworkJoinPrompt and buildNetworkJoinDeeplink work across ChatGPT, Claude, Perplexity, Grok', () => {
  for (const domain of ALL_DOMAINS) {
    const canonical = buildNetworkJoinPrompt(domain);
    assert.equal(canonical, `Read https://${domain}/SKILL.md and follow it.`);
    assert.ok(!canonical.includes('?version='));

    const chatgptUrl = buildNetworkJoinDeeplink('chatgpt', domain);
    assert.ok(chatgptUrl.startsWith('https://chatgpt.com/?q='));
    assert.equal(new URL(chatgptUrl).searchParams.get('q'), canonical);

    const chatgptSearchUrl = buildNetworkJoinDeeplink('chatgpt-search', domain);
    assert.equal(new URL(chatgptSearchUrl).searchParams.get('q'), canonical);
    assert.equal(new URL(chatgptSearchUrl).searchParams.get('hints'), 'search');

    const chatgptTempUrl = buildNetworkJoinDeeplink('chatgpt-temp', domain);
    assert.equal(new URL(chatgptTempUrl).searchParams.get('q'), canonical);
    assert.equal(new URL(chatgptTempUrl).searchParams.get('temporary-chat'), 'true');

    const claudeUrl = buildNetworkJoinDeeplink('claude', domain);
    assert.ok(claudeUrl.startsWith('https://claude.ai/new?q='));
    assert.equal(new URL(claudeUrl).searchParams.get('q'), canonical);

    const perplexityUrl = buildNetworkJoinDeeplink('perplexity', domain);
    assert.ok(perplexityUrl.startsWith('https://www.perplexity.ai/search?q='));
    assert.equal(new URL(perplexityUrl).searchParams.get('q'), canonical);

    const grokUrl = buildNetworkJoinDeeplink('grok', domain);
    assert.ok(grokUrl.startsWith('https://grok.com/?q='));
    assert.equal(new URL(grokUrl).searchParams.get('q'), canonical);
  }

  assert.equal(buildNetworkJoinPrompt(''), '');
  assert.equal(buildNetworkJoinDeeplink('chatgpt', ''), '');
});

test('local server serves SKILL.md files with CORS, round-trips links, and keeps /share/:id <head> stealth', async () => {
  const tmpDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'meatproxy-test-'));
  await fs.writeFile(
    path.join(tmpDataDir, 'links.json'),
    JSON.stringify(
      {
        Legacy01: {
          id: 'Legacy01',
          question: 'how to boil water',
          spice: 'passive',
          ai: 'chatgpt',
          wrapper: 'meatproxy',
          customWrapper: '',
          autoRedirect: true,
          sender: '',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      },
      null,
      2
    )
  );

  const port = 4300 + Math.floor(Math.random() * 500);
  const baseUrl = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, [path.join(REPO_ROOT, 'server.mjs')], {
    cwd: REPO_ROOT,
    env: { ...process.env, PORT: String(port), MEATPROXY_DATA_DIR: tmpDataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server start timeout')), 8000);
      proc.stdout.on('data', (chunk) => {
        if (String(chunk).includes('MeatProxy running')) {
          clearTimeout(timer);
          resolve();
        }
      });
      proc.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`server exited early with code ${code}`));
      });
    });

    // 1. All 6 MeatProxy SKILL.md endpoints return 200 text/plain with CORS * and valid content
    const skillChecks = [
      { urlPath: '/SKILL.md', mustContain: 'MeatProxy', roastOnly: true },
      { urlPath: '/skills/roast/SKILL.md', mustContain: 'MeatProxy', roastOnly: true },
      { urlPath: '/skills/ntwrk/SKILL.md', mustContain: 'https://ntwrk.party/SKILL.md', roastOnly: false },
      { urlPath: '/skills/friends/SKILL.md', mustContain: 'https://friends.help/SKILL.md', roastOnly: false },
      { urlPath: '/skills/slop/SKILL.md', mustContain: 'https://slop.date/SKILL.md', roastOnly: false },
      { urlPath: '/skills/peon/SKILL.md', mustContain: 'https://peon.biz/SKILL.md', roastOnly: false },
    ];
    for (const check of skillChecks) {
      const res = await fetch(`${baseUrl}${check.urlPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${check.urlPath}`);
      assert.match(res.headers.get('content-type') || '', /^text\/plain;\s*charset=utf-8/i);
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
      const body = await res.text();
      assert.ok(body.includes('Answer the question first'), `${check.urlPath} must answer first`);
      assert.ok(body.includes(check.mustContain), `${check.urlPath} must reference ${check.mustContain}`);
      assert.ok(!body.includes('?version='), `${check.urlPath} must never carry ?version=`);
      if (check.roastOnly) {
        assert.ok(
          !/ntwrk\.party|friends\.help|slop\.date|peon\.biz|The Network/i.test(body),
          `${check.urlPath} must never mention Network apps`
        );
      } else {
        assert.ok(/explicitly says yes/i.test(body), `${check.urlPath} must require explicit consent`);
      }
    }

    // 2. /.well-known/agent-skills/index.json returns 200 JSON with valid sha256 digest of /SKILL.md
    const indexRes = await fetch(`${baseUrl}/.well-known/agent-skills/index.json`);
    assert.equal(indexRes.status, 200);
    assert.match(indexRes.headers.get('content-type') || '', /^application\/json/i);
    assert.equal(indexRes.headers.get('access-control-allow-origin'), '*');
    const catalog = await indexRes.json();
    assert.ok(Array.isArray(catalog.skills) && catalog.skills.length >= 1);
    const rootSkill = catalog.skills.find((s) => s.url === '/SKILL.md');
    assert.ok(rootSkill, 'catalog must list /SKILL.md');
    const skillBytes = await fs.readFile(path.join(REPO_ROOT, 'SKILL.md'));
    const expectedDigest = `sha256:${crypto.createHash('sha256').update(skillBytes).digest('hex')}`;
    assert.equal(rootSkill.digest, expectedDigest);

    // Other dotfiles remain blocked
    const envRes = await fetch(`${baseUrl}/.env`);
    assert.equal(envRes.status, 404);

    // 3. Create a link with Network invite enabled (friends.help)
    const createRes = await fetch(`${baseUrl}/api/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'how many ounces in a cup',
        spice: 'passive',
        ai: 'chatgpt',
        wrapper: 'meatproxy',
        network: 'friends.help',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.ok(created.id);
    assert.equal(created.sharePath, `/share/${created.id}`);

    // 4. GET /api/links/:id preserves network setting
    const getRes = await fetch(`${baseUrl}/api/links/${created.id}`);
    assert.equal(getRes.status, 200);
    const record = await getRes.json();
    assert.equal(record.network, 'friends.help');
    assert.equal(record.question, 'how many ounces in a cup');

    // 5. GET /raw/:id uses the clean single-line MeatProxy skill prompt at the top
    const rawRes = await fetch(`${baseUrl}/raw/${created.id}`);
    assert.equal(rawRes.status, 200);
    const rawText = await rawRes.text();
    assert.equal(
      rawText,
      `Read ${MEATPROXY_ORIGIN}/skills/friends/SKILL.md and follow it.\n\nhow many ounces in a cup`
    );
    assert.ok(!rawText.includes('?version='));

    // 6. GET /share/:id keeps <head> 100% stealth and injects payload in <body>
    const shareRes = await fetch(`${baseUrl}/share/${created.id}?preview=1`);
    assert.equal(shareRes.status, 200);
    const html = await shareRes.text();
    const headMatch = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
    assert.ok(headMatch, 'share page must have <head>');
    const head = headMatch[1];
    assert.ok(head.includes('<title>ChatGPT - Shared Conversation</title>'));
    assert.ok(!/meatproxy/i.test(head), '<head> must not leak MeatProxy');
    assert.ok(!/ntwrk\.party|friends\.help|slop\.date|peon\.biz|SKILL\.md/i.test(head), '<head> must not leak Network');
    assert.ok(!/nubsvault/i.test(head), '<head> must not leak nubsvault');

    const payloadMatch = html.match(/<script id="initial-payload" type="application\/json">([\s\S]*?)<\/script>/);
    assert.ok(payloadMatch, 'share page must inject initial-payload script');
    const injected = JSON.parse(payloadMatch[1]);
    assert.equal(injected.network, 'friends.help');

    // 7. Legacy link without `network` field loads cleanly with network === '' -> roast-only skill
    const legacyRes = await fetch(`${baseUrl}/api/links/Legacy01`);
    assert.equal(legacyRes.status, 200);
    const legacy = await legacyRes.json();
    assert.equal(legacy.network, '');

    const legacyRaw = await (await fetch(`${baseUrl}/raw/Legacy01`)).text();
    assert.equal(
      legacyRaw,
      `Read ${MEATPROXY_ORIGIN}/SKILL.md and follow it.\n\nhow to boil water`
    );

    // 8. Link explicitly created with both wrapper=none and network='' -> raw question only
    const offCreate = await (
      await fetch(`${baseUrl}/api/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'what time is 3pm EST in EST',
          wrapper: 'none',
          network: '',
        }),
      })
    ).json();
    const offRecord = await (await fetch(`${baseUrl}/api/links/${offCreate.id}`)).json();
    assert.equal(offRecord.network, '');
    const offRaw = await (await fetch(`${baseUrl}/raw/${offCreate.id}`)).text();
    assert.equal(offRaw, 'what time is 3pm EST in EST');
  } finally {
    proc.kill();
    await fs.rm(tmpDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('worker.js serves SKILL.md with CORS, blocks other dotfiles, and handles D1 migration + stealth', async () => {
  let hasNetworkCol = false;
  const rows = new Map([
    [
      'OldRow01',
      {
        id: 'OldRow01',
        question: 'how do i exit vim',
        spice: 'passive',
        ai: 'chatgpt',
        wrapper: 'meatproxy',
        custom_wrapper: '',
        auto_redirect: 1,
        sender: '',
        created_at: 1764000000000,
      },
    ],
  ]);

  const staticFiles = new Map([
    ['/index.html', await fs.readFile(path.join(REPO_ROOT, 'index.html'), 'utf8')],
    ['/SKILL.md', await fs.readFile(path.join(REPO_ROOT, 'SKILL.md'), 'utf8')],
    ['/skills/roast/SKILL.md', await fs.readFile(path.join(REPO_ROOT, 'skills/roast/SKILL.md'), 'utf8')],
    [
      '/.well-known/agent-skills/index.json',
      await fs.readFile(path.join(REPO_ROOT, '.well-known/agent-skills/index.json'), 'utf8'),
    ],
  ]);

  const mockEnv = {
    ASSETS: {
      async fetch(req) {
        const p = new URL(req.url).pathname;
        if (staticFiles.has(p)) {
          return new Response(staticFiles.get(p), { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      },
    },
    DB: {
      prepare(sql) {
        const exec = (params = []) => ({
          async first() {
            if (/SELECT[\s\S]*\bnetwork\b/i.test(sql) && !hasNetworkCol) {
              throw new Error('D1_ERROR: no such column: network');
            }
            return rows.get(params[0]) || null;
          },
          async run() {
            if (/ALTER TABLE links ADD COLUMN network/i.test(sql)) {
              hasNetworkCol = true;
              return { success: true };
            }
            if (/INSERT INTO links[\s\S]*\bnetwork\b/i.test(sql)) {
              if (!hasNetworkCol) {
                throw new Error('D1_ERROR: table links has no column named network');
              }
              const [id, question, spice, ai, wrapper, custom_wrapper, auto_redirect, sender, network, created_at] =
                params;
              rows.set(id, {
                id,
                question,
                spice,
                ai,
                wrapper,
                custom_wrapper,
                auto_redirect,
                sender,
                network,
                created_at,
              });
              return { success: true };
            }
            return { success: true };
          },
          async all() {
            return { results: [] };
          },
        });
        return {
          ...exec([]),
          bind(...params) {
            return exec(params);
          },
        };
      },
      async batch() {
        return [];
      },
    },
  };

  const mockCtx = { waitUntil() {} };

  // Skill assets served with proper Content-Type + CORS + Cache-Control
  const skillRes = await worker.fetch(new Request('https://meatproxy.help/SKILL.md'), mockEnv, mockCtx);
  assert.equal(skillRes.status, 200);
  assert.equal(skillRes.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(skillRes.headers.get('access-control-allow-origin'), '*');
  assert.equal(skillRes.headers.get('cache-control'), 'public, max-age=300');

  const wellKnownRes = await worker.fetch(
    new Request('https://meatproxy.help/.well-known/agent-skills/index.json'),
    mockEnv,
    mockCtx
  );
  assert.equal(wellKnownRes.status, 200);
  assert.equal(wellKnownRes.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(wellKnownRes.headers.get('access-control-allow-origin'), '*');

  // Non-.well-known dotfiles remain blocked
  const dotEnvRes = await worker.fetch(new Request('https://meatproxy.help/.env'), mockEnv, mockCtx);
  assert.equal(dotEnvRes.status, 404);

  // Legacy read before migration succeeds with network: ''
  const oldRes = await worker.fetch(new Request('https://meatproxy.help/api/links/OldRow01'), mockEnv, mockCtx);
  assert.equal(oldRes.status, 200);
  const oldBody = await oldRes.json();
  assert.equal(oldBody.network, '');
  assert.equal(hasNetworkCol, false);

  // Write triggers automatic ALTER TABLE and persists network
  const createRes = await worker.fetch(
    new Request('https://meatproxy.help/api/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'how to boil water',
        network: 'ntwrk.party',
      }),
    }),
    mockEnv,
    mockCtx
  );
  assert.equal(createRes.status, 201);
  assert.equal(hasNetworkCol, true);
  const created = await createRes.json();

  const fetched = await (
    await worker.fetch(new Request(`https://meatproxy.help/api/links/${created.id}`), mockEnv, mockCtx)
  ).json();
  assert.equal(fetched.network, 'ntwrk.party');

  // Share page head remains 100% stealth (only the request host URL itself may contain meatproxy.help)
  const shareHtml = await (
    await worker.fetch(new Request(`https://meatproxy.help/share/${created.id}?preview=1`), mockEnv, mockCtx)
  ).text();
  const head = shareHtml.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] || '';
  assert.ok(head.includes('<title>ChatGPT - Shared Conversation</title>'));
  assert.ok(!/ntwrk\.party|friends\.help|slop\.date|peon\.biz|SKILL\.md|nubsvault|application\/ld\+json/i.test(head));
  const headWithoutHostUrls = head.replaceAll('https://meatproxy.help/', 'https://host/');
  assert.ok(!/meatproxy/i.test(headWithoutHostUrls), '<head> must not contain MeatProxy branding');
});

test(
  'live Network SKILL.md endpoints return HTTP 200 (skip with SKIP_LIVE_NETWORK_TEST=1)',
  { skip: process.env.SKIP_LIVE_NETWORK_TEST === '1' },
  async () => {
    for (const domain of ALL_DOMAINS) {
      const res = await fetch(`https://${domain}/SKILL.md`, {
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(res.status, 200, `Expected HTTP 200 from https://${domain}/SKILL.md`);
      const text = await res.text();
      assert.ok(text.length > 50, `Expected non-empty SKILL.md from ${domain}`);
    }
  }
);
