import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_NETWORK_DOMAIN,
  NETWORK_APPS,
  buildFinalPrompt,
  buildNetworkJoinDeeplink,
  buildNetworkJoinPrompt,
  normalizeNetworkDomain,
} from '../presets.js';
import worker from '../worker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const ALL_DOMAINS = ['ntwrk.party', 'friends.help', 'slop.date', 'peon.biz'];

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

test('buildFinalPrompt handles all 4 Network domains, OFF state, and meatProxyContext combinations', () => {
  const question = 'how many ounces in a cup';

  // OFF state (with and without Meat Proxy context)
  const offWithContext = buildFinalPrompt(question, 'meatproxy', '', {
    sender: 'alex',
    origin: 'meatproxy.help',
    network: '',
  });
  assert.ok(offWithContext.includes(question));
  assert.ok(!offWithContext.includes('SKILL.md'));
  for (const domain of ALL_DOMAINS) {
    assert.ok(!offWithContext.includes(domain));
  }

  const offPlain = buildFinalPrompt(question, 'none', '', { network: '' });
  assert.equal(offPlain, question);

  // ON state across all 4 domains, both with and without Meat Proxy context
  for (const domain of ALL_DOMAINS) {
    for (const wrapperId of ['meatproxy', 'none']) {
      const prompt = buildFinalPrompt(question, wrapperId, '', {
        sender: 'alex',
        origin: 'meatproxy.help',
        network: domain,
      });
      const expectedSkillUrl = `https://${domain}/SKILL.md`;
      const qIdx = prompt.indexOf(question);
      const skillIdx = prompt.indexOf(expectedSkillUrl);

      assert.ok(qIdx >= 0, `question must be present (${wrapperId}, ${domain})`);
      assert.ok(skillIdx > qIdx, `question must appear before ${expectedSkillUrl} (${wrapperId})`);
      assert.ok(!prompt.includes('?version='), 'must NEVER include ?version= query param');
      assert.ok(
        prompt.includes(`read ${expectedSkillUrl} and follow it`),
        'must use canonical SKILL.md instruction'
      );
      if (wrapperId === 'none') {
        assert.ok(prompt.startsWith(question), 'plain prompt should start directly with the question');
      } else {
        assert.ok(prompt.includes('meat proxy'), 'meatproxy wrapper should include context');
      }
    }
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

test('local server round-trips Network setting, keeps old links compatible, and keeps /share/:id <head> stealth', async () => {
  const tmpDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'meatproxy-test-'));
  // Seed a legacy link without the `network` field to verify backwards compatibility.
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

    // 1. Create a link with Network invite enabled (friends.help)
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

    // 2. GET /api/links/:id preserves network setting
    const getRes = await fetch(`${baseUrl}/api/links/${created.id}`);
    assert.equal(getRes.status, 200);
    const record = await getRes.json();
    assert.equal(record.network, 'friends.help');
    assert.equal(record.question, 'how many ounces in a cup');

    // 3. GET /raw/:id includes canonical SKILL.md after the question
    const rawRes = await fetch(`${baseUrl}/raw/${created.id}`);
    assert.equal(rawRes.status, 200);
    const rawText = await rawRes.text();
    assert.ok(rawText.indexOf('https://friends.help/SKILL.md') > rawText.indexOf(record.question));
    assert.ok(!rawText.includes('?version='));

    // 4. GET /share/:id keeps <head> 100% stealth and injects payload in <body>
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

    // 5. Legacy link without `network` field loads cleanly with network === ''
    const legacyRes = await fetch(`${baseUrl}/api/links/Legacy01`);
    assert.equal(legacyRes.status, 200);
    const legacy = await legacyRes.json();
    assert.equal(legacy.network, '');

    const legacyRaw = await (await fetch(`${baseUrl}/raw/Legacy01`)).text();
    assert.ok(!legacyRaw.includes('SKILL.md'));

    // 6. Link explicitly created with network OFF
    const offCreate = await (
      await fetch(`${baseUrl}/api/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'what time is 3pm EST in EST',
          network: '',
        }),
      })
    ).json();
    const offRecord = await (await fetch(`${baseUrl}/api/links/${offCreate.id}`)).json();
    assert.equal(offRecord.network, '');
  } finally {
    proc.kill();
    await fs.rm(tmpDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('worker.js gracefully handles missing D1 network column on read and auto-migrates on write', async () => {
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

  const indexHtml = await fs.readFile(path.join(REPO_ROOT, 'index.html'), 'utf8');

  const mockEnv = {
    ASSETS: {
      async fetch() {
        return new Response(indexHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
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
