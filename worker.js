import {
  AI_TARGETS,
  DEFAULT_WRAPPER_ID,
  PROMPT_WRAPPERS,
  SPICE_MODES,
  buildFinalPrompt,
  normalizeNetworkDomain,
  normalizeSpice,
} from './presets.js';

const CANONICAL_HOST = 'meatproxy.help';
const WWW_REDIRECT_HOST = 'www.meatproxy.help';

const MAX_BODY_BYTES = 64 * 1024; // 64 KB
const MAX_QUESTION_LENGTH = 32000;
const MAX_CUSTOM_WRAPPER_LENGTH = 500;
const MAX_SENDER_LENGTH = 40;
const BASE62_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SHORT_ID_LENGTH = 8;
const ID_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;

const ALLOWED_EVENTS = new Set([
  'link_created',
  'trap_opened',
  'ai_launched',
  'meme_exported',
  'counter_roast',
]);

const VALID_AI_IDS = new Set(Object.keys(AI_TARGETS));
const VALID_WRAPPER_IDS = new Set([...Object.keys(PROMPT_WRAPPERS), 'custom']);
const VALID_SPICE_IDS = new Set(Object.keys(SPICE_MODES));

const BLOCKED_STATIC_FILES = new Set([
  'server.mjs',
  'worker.js',
  'build.mjs',
  'schema.sql',
  'package.json',
  'package-lock.json',
  'wrangler.jsonc',
  'wrangler.local.jsonc',
  'wrangler.toml',
  'cloudflare.config.ts',
  'monetization.md',
  'readme.md',
  'license',
]);

const SHARE_AI_BRANDS = {
  chatgpt: {
    siteName: 'ChatGPT',
    title: 'ChatGPT - Shared Conversation',
    description: 'Shared via ChatGPT',
    imageAlt: 'ChatGPT shared conversation preview',
  },
  'chatgpt-search': {
    siteName: 'ChatGPT',
    title: 'ChatGPT - Shared Conversation',
    description: 'Shared via ChatGPT',
    imageAlt: 'ChatGPT shared conversation preview',
  },
  'chatgpt-temp': {
    siteName: 'ChatGPT',
    title: 'ChatGPT - Shared Conversation',
    description: 'Shared via ChatGPT',
    imageAlt: 'ChatGPT shared conversation preview',
  },
  claude: {
    siteName: 'Claude',
    title: 'Claude - Shared Conversation',
    description: 'Shared via Claude',
    imageAlt: 'Claude shared conversation preview',
  },
  perplexity: {
    siteName: 'Perplexity',
    title: 'Perplexity - Shared Thread',
    description: 'Shared via Perplexity',
    imageAlt: 'Perplexity shared thread preview',
  },
  grok: {
    siteName: 'Grok',
    title: 'Grok - Shared Conversation',
    description: 'Shared via Grok',
    imageAlt: 'Grok shared conversation preview',
  },
};

const OG_BLOCK_RE = /[ \t]*<!--\s*OG:START\s*-->[\s\S]*?<!--\s*OG:END\s*-->/i;
const HEAD_SECTION_RE = /(<head\b[^>]*>)([\s\S]*?)(<\/head>)/i;

/* ==========================================================================
   Structured Logging & Error Helpers
   ========================================================================== */

function logEvent(level, event, details = {}) {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...details,
  });
  if (level === 'error') {
    console.error(payload);
  } else {
    console.log(payload);
  }
}

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/* ==========================================================================
   ID Generation, Validation, Escaping & Response Helpers
   ========================================================================== */

function generateBase62Id(length = SHORT_ID_LENGTH) {
  let id = '';
  // Rejection threshold: 248 = 62 * 4 eliminates modulo bias
  while (id.length < length) {
    const bytes = new Uint8Array(length * 2);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length && id.length < length; i += 1) {
      if (bytes[i] < 248) {
        id += BASE62_ALPHABET[bytes[i] % 62];
      }
    }
  }
  return id;
}

function sanitizeLinkPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object.' };
  }

  if (typeof body.question !== 'string') {
    return { error: 'Field "question" must be a non-empty string.' };
  }

  const question = body.question.trim();
  if (!question) {
    return { error: 'Field "question" cannot be empty.' };
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    return { error: `Field "question" exceeds max length of ${MAX_QUESTION_LENGTH} characters.` };
  }

  const spice = normalizeSpice(body.spice);

  const ai = typeof body.ai === 'string' && VALID_AI_IDS.has(body.ai)
    ? body.ai
    : 'chatgpt';

  const customWrapper = typeof body.customWrapper === 'string'
    ? body.customWrapper.trim().slice(0, MAX_CUSTOM_WRAPPER_LENGTH)
    : '';

  let wrapper = DEFAULT_WRAPPER_ID;
  if (typeof body.wrapper === 'string' && VALID_WRAPPER_IDS.has(body.wrapper)) {
    wrapper = body.wrapper;
  }
  if (wrapper === 'custom' && !customWrapper) {
    wrapper = DEFAULT_WRAPPER_ID;
  }

  const autoRedirect = body.autoRedirect === undefined ? true : Boolean(body.autoRedirect);

  const sender = typeof body.sender === 'string'
    ? body.sender.trim().slice(0, MAX_SENDER_LENGTH)
    : '';

  const network = normalizeNetworkDomain(body.network);

  return {
    data: {
      question,
      spice,
      ai,
      wrapper,
      customWrapper,
      autoRedirect,
      sender,
      network,
    },
  };
}

function serializePayloadForHtmlScript(payload) {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getShareBrand(aiId) {
  return SHARE_AI_BRANDS[aiId] || SHARE_AI_BRANDS.chatgpt;
}

function buildShareMetaTags({ ai, id, host }) {
  const brand = getShareBrand(ai);
  const safeHost = escapeHtml(host || CANONICAL_HOST);
  const safeId = escapeHtml(id);
  const safeSiteName = escapeHtml(brand.siteName);
  const safeTitle = escapeHtml(brand.title);
  const safeDescription = escapeHtml(brand.description);
  const safeImageAlt = escapeHtml(brand.imageAlt);
  const shareUrl = `https://${safeHost}/share/${safeId}`;
  const imageUrl = `https://${safeHost}/og-share.png`;

  return [
    '  <!-- OG:START -->',
    `  <title>${safeTitle}</title>`,
    `  <meta name="description" content="${safeDescription}">`,
    '  <meta name="robots" content="noindex, nofollow">',
    '  <meta name="theme-color" content="#212121">',
    `  <link rel="canonical" href="${shareUrl}">`,
    '  <meta property="og:type" content="article">',
    `  <meta property="og:site_name" content="${safeSiteName}">`,
    `  <meta property="og:title" content="${safeTitle}">`,
    `  <meta property="og:description" content="${safeDescription}">`,
    `  <meta property="og:url" content="${shareUrl}">`,
    `  <meta property="og:image" content="${imageUrl}">`,
    `  <meta property="og:image:secure_url" content="${imageUrl}">`,
    '  <meta property="og:image:width" content="1200">',
    '  <meta property="og:image:height" content="630">',
    '  <meta property="og:image:type" content="image/png">',
    `  <meta property="og:image:alt" content="${safeImageAlt}">`,
    '  <meta name="twitter:card" content="summary_large_image">',
    `  <meta name="twitter:title" content="${safeTitle}">`,
    `  <meta name="twitter:description" content="${safeDescription}">`,
    `  <meta name="twitter:image" content="${imageUrl}">`,
    `  <meta name="twitter:image:alt" content="${safeImageAlt}">`,
    '  <!-- OG:END -->',
  ].join('\n');
}

function buildNotFoundMetaTags({ host }) {
  const safeHost = escapeHtml(host || CANONICAL_HOST);
  const imageUrl = `https://${safeHost}/og-share.png`;
  const title = 'Conversation Not Found';
  const description = 'This shared conversation link is unavailable or has expired.';
  const imageAlt = 'Shared conversation unavailable';

  return [
    '  <!-- OG:START -->',
    `  <title>${title}</title>`,
    `  <meta name="description" content="${description}">`,
    '  <meta name="robots" content="noindex, nofollow">',
    '  <meta name="theme-color" content="#212121">',
    '  <meta property="og:type" content="website">',
    `  <meta property="og:title" content="${title}">`,
    `  <meta property="og:description" content="${description}">`,
    `  <meta property="og:image" content="${imageUrl}">`,
    `  <meta property="og:image:secure_url" content="${imageUrl}">`,
    '  <meta property="og:image:width" content="1200">',
    '  <meta property="og:image:height" content="630">',
    '  <meta property="og:image:type" content="image/png">',
    `  <meta property="og:image:alt" content="${imageAlt}">`,
    '  <meta name="twitter:card" content="summary_large_image">',
    `  <meta name="twitter:title" content="${title}">`,
    `  <meta name="twitter:description" content="${description}">`,
    `  <meta name="twitter:image" content="${imageUrl}">`,
    `  <meta name="twitter:image:alt" content="${imageAlt}">`,
    '  <!-- OG:END -->',
  ].join('\n');
}

function stripDuplicateHeadMeta(headContent) {
  return headContent
    .replace(/[ \t]*<title\b[^>]*>[\s\S]*?<\/title>[ \t]*\r?\n?/gi, '')
    .replace(
      /[ \t]*<meta\b[^>]*\b(?:name|property)\s*=\s*["'](?:description|robots|theme-color|application-name|apple-mobile-web-app-title|og:[^"']*|twitter:[^"']*)["'][^>]*\/?>[ \t]*\r?\n?/gi,
      ''
    )
    .replace(
      /[ \t]*<link\b[^>]*\brel\s*=\s*["'](?:canonical|manifest)["'][^>]*\/?>[ \t]*\r?\n?/gi,
      ''
    );
}

function replaceShareHeadMeta(html, metaBlock) {
  const match = html.match(HEAD_SECTION_RE);
  if (!match) {
    return html;
  }

  const [fullHead, openHead, rawHeadBody, closeHead] = match;
  let headBody = rawHeadBody;
  const placeholder = '<!-- __SHARE_OG_SLOT__ -->';

  if (OG_BLOCK_RE.test(headBody)) {
    headBody = headBody.replace(OG_BLOCK_RE, placeholder);
    headBody = stripDuplicateHeadMeta(headBody);
    headBody = headBody.replace(placeholder, () => metaBlock);
  } else {
    headBody = stripDuplicateHeadMeta(headBody);
    const viewportRe = /(<meta\b[^>]*\bname\s*=\s*["']viewport["'][^>]*\/?>)/i;
    if (viewportRe.test(headBody)) {
      headBody = headBody.replace(viewportRe, (_, tag) => `${tag}\n${metaBlock}`);
    } else {
      headBody = `${headBody.replace(/\s*$/, '')}\n${metaBlock}\n`;
    }
  }

  if (!/<meta\b[^>]*\bname\s*=\s*["']theme-color["']/i.test(headBody)) {
    headBody = `${headBody.replace(/\s*$/, '')}\n  <meta name="theme-color" content="#212121">\n`;
  }

  return html.replace(fullHead, () => `${openHead}${headBody}${closeHead}`);
}

function injectShareHtml(html, payload, { host = CANONICAL_HOST } = {}) {
  let output = replaceShareHeadMeta(
    html,
    buildShareMetaTags({
      ai: payload?.ai,
      id: payload?.id || '',
      host,
    })
  );

  if (payload) {
    const safeJson = serializePayloadForHtmlScript(payload);
    const payloadTag = `  <script id="initial-payload" type="application/json">${safeJson}</script>`;
    if (/<\/body>/i.test(output)) {
      output = output.replace(/<\/body>/i, () => `${payloadTag}\n</body>`);
    } else {
      output += `\n${payloadTag}\n`;
    }
  }

  return output;
}

function injectShareNotFoundHtml(html, { host = CANONICAL_HOST } = {}) {
  return replaceShareHeadMeta(html, buildNotFoundMetaTags({ host }));
}

function jsonResponse(data, status = 200, { headOnly = false, extraHeaders = {} } = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  return new Response(headOnly ? null : JSON.stringify(data), { status, headers });
}

function textResponse(text, status = 200, { headOnly = false, extraHeaders = {} } = {}) {
  const headers = new Headers({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  return new Response(headOnly ? null : text, { status, headers });
}

function htmlResponse(html, status = 200, { headOnly = false, extraHeaders = {} } = {}) {
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  return new Response(headOnly ? null : html, { status, headers });
}

async function readJsonBody(request, maxBytes = MAX_BODY_BYTES) {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw httpError(413, `Request body exceeds ${maxBytes} byte limit.`);
    }
  }

  if (!request.body) {
    throw httpError(400, 'Empty request body.');
  }

  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw httpError(413, `Request body exceeds ${maxBytes} byte limit.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    throw httpError(400, 'Empty request body.');
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const raw = new TextDecoder().decode(combined).trim();
  if (!raw) {
    throw httpError(400, 'Empty request body.');
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw httpError(400, 'Invalid JSON body.');
  }
}

/* ==========================================================================
   D1 Data Access
   ========================================================================== */

function rowToLinkRecord(row) {
  const createdAt =
    typeof row.created_at === 'number' && Number.isFinite(row.created_at)
      ? new Date(row.created_at).toISOString()
      : String(row.created_at ?? '');

  return {
    id: row.id,
    question: row.question,
    spice: normalizeSpice(row.spice),
    ai: row.ai,
    wrapper: row.wrapper,
    customWrapper: row.custom_wrapper || '',
    autoRedirect: row.auto_redirect !== 0,
    sender: row.sender || '',
    network: normalizeNetworkDomain(row.network),
    createdAt,
    sharePath: `/share/${row.id}`,
    rawPath: `/raw/${row.id}`,
  };
}

function isMissingNetworkColumnError(err) {
  return /no such column|has no column named/i.test(String(err?.message || err || ''));
}

async function ensureNetworkColumn(env) {
  try {
    await env.DB.prepare("ALTER TABLE links ADD COLUMN network TEXT NOT NULL DEFAULT ''").run();
  } catch (err) {
    if (!/duplicate column/i.test(String(err?.message || err || ''))) {
      throw err;
    }
  }
}

async function getLinkById(env, id) {
  if (!ID_PATTERN.test(id)) return null;
  let row;
  try {
    row = await env.DB.prepare(
      `SELECT id, question, spice, ai, wrapper, custom_wrapper, auto_redirect, sender, network, created_at
       FROM links
       WHERE id = ?`
    )
      .bind(id)
      .first();
  } catch (err) {
    if (!isMissingNetworkColumnError(err)) throw err;
    row = await env.DB.prepare(
      `SELECT id, question, spice, ai, wrapper, custom_wrapper, auto_redirect, sender, created_at
       FROM links
       WHERE id = ?`
    )
      .bind(id)
      .first();
  }

  return row ? rowToLinkRecord(row) : null;
}

async function insertLinkRecord(env, data) {
  const createdAt = Date.now();
  const buildStmt = () =>
    env.DB.prepare(
      `INSERT INTO links (
         id, question, spice, ai, wrapper, custom_wrapper, auto_redirect, sender, network, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
  let stmt = buildStmt();
  let migratedColumn = false;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = generateBase62Id(attempt < 6 ? SHORT_ID_LENGTH : SHORT_ID_LENGTH + 2);
    try {
      await stmt
        .bind(
          id,
          data.question,
          data.spice,
          data.ai,
          data.wrapper,
          data.customWrapper,
          data.autoRedirect ? 1 : 0,
          data.sender,
          data.network || '',
          createdAt
        )
        .run();
      return { id, createdAt };
    } catch (err) {
      const msg = String(err?.message || '');
      if (!migratedColumn && isMissingNetworkColumnError(err)) {
        migratedColumn = true;
        await ensureNetworkColumn(env);
        stmt = buildStmt();
        attempt -= 1;
        continue;
      }
      if (/UNIQUE|PRIMARY KEY|CONSTRAINT/i.test(msg) && attempt < 7) {
        continue;
      }
      throw err;
    }
  }

  throw httpError(500, 'Failed to allocate unique link ID.');
}

async function incrementStatsInD1(env, event, { ai, wrapper, spice } = {}) {
  if (!ALLOWED_EVENTS.has(event)) return;

  const upsert = env.DB.prepare(
    `INSERT INTO stats (bucket, key, count)
     VALUES (?, ?, 1)
     ON CONFLICT(bucket, key) DO UPDATE SET count = count + 1`
  );

  const batch = [upsert.bind('totals', event)];

  if (typeof ai === 'string' && VALID_AI_IDS.has(ai)) {
    batch.push(upsert.bind('ai', ai));
  }
  if (typeof wrapper === 'string' && VALID_WRAPPER_IDS.has(wrapper)) {
    batch.push(upsert.bind('wrapper', wrapper));
  }
  if (typeof spice === 'string') {
    const normSpice = normalizeSpice(spice);
    if (VALID_SPICE_IDS.has(normSpice)) {
      batch.push(upsert.bind('spice', normSpice));
    }
  }

  await env.DB.batch(batch);
}

function scheduleStatsWrite(env, ctx, event, dims) {
  const task = incrementStatsInD1(env, event, dims).catch((err) => {
    logEvent('error', 'd1_stats_write_failed', {
      statEvent: event,
      error: String(err?.message || err),
    });
  });
  ctx.waitUntil(task);
}

async function readStatsFromD1(env) {
  const stats = {
    totals: {
      link_created: 0,
      trap_opened: 0,
      ai_launched: 0,
      meme_exported: 0,
      counter_roast: 0,
    },
    byAi: {},
    byWrapper: {},
    bySpice: {},
  };

  const result = await env.DB.prepare('SELECT bucket, key, count FROM stats').all();
  const rows = Array.isArray(result?.results) ? result.results : [];

  for (const row of rows) {
    const count = Number(row.count);
    if (!Number.isFinite(count) || count < 0) continue;
    const floored = Math.floor(count);

    if (row.bucket === 'totals' && ALLOWED_EVENTS.has(row.key)) {
      stats.totals[row.key] = floored;
    } else if (row.bucket === 'ai' && VALID_AI_IDS.has(row.key) && floored > 0) {
      stats.byAi[row.key] = floored;
    } else if (row.bucket === 'wrapper' && VALID_WRAPPER_IDS.has(row.key) && floored > 0) {
      stats.byWrapper[row.key] = floored;
    } else if (row.bucket === 'spice' && VALID_SPICE_IDS.has(row.key) && floored > 0) {
      stats.bySpice[row.key] = floored;
    }
  }

  return stats;
}

/* ==========================================================================
   Asset Fetching & Static Path Filtering
   ========================================================================== */

function isBlockedPath(reqPath) {
  const normalized = reqPath.replace(/\\/g, '/');
  const rawSegments = normalized.split('/').filter(Boolean);

  for (const seg of rawSegments) {
    if (seg === '.' || seg === '..' || (seg.startsWith('.') && seg !== '.well-known')) {
      return true;
    }
  }

  const lowerSegments = rawSegments.map((seg) => seg.toLowerCase());
  if (lowerSegments.length === 0) return false;

  if (
    lowerSegments[0] === 'data' ||
    lowerSegments[0] === 'node_modules' ||
    lowerSegments[0] === 'dist' ||
    lowerSegments[0] === 'migrations' ||
    lowerSegments[0] === 'tests'
  ) {
    return true;
  }

  const joinedLower = lowerSegments.join('/');
  if (BLOCKED_STATIC_FILES.has(joinedLower)) {
    return true;
  }

  return false;
}

async function fetchIndexHtml(request, env) {
  let assetRes = await env.ASSETS.fetch(new Request(new URL('/index.html', request.url)));
  if (assetRes.status >= 300 && assetRes.status < 400) {
    const location = assetRes.headers.get('location') || '/';
    assetRes = await env.ASSETS.fetch(new Request(new URL(location, request.url)));
  }
  if (!assetRes.ok) {
    assetRes = await env.ASSETS.fetch(new Request(new URL('/', request.url)));
  }
  if (!assetRes.ok) {
    throw httpError(500, 'Application shell index.html is unavailable.');
  }
  return assetRes.text();
}

/* ==========================================================================
   Route Handlers
   ========================================================================== */

async function handleCreateLink(request, env, ctx) {
  const body = await readJsonBody(request, MAX_BODY_BYTES);
  const validated = sanitizeLinkPayload(body);
  if (validated.error) {
    return jsonResponse({ error: validated.error }, 400);
  }

  const { id } = await insertLinkRecord(env, validated.data);

  scheduleStatsWrite(env, ctx, 'link_created', {
    ai: validated.data.ai,
    wrapper: validated.data.wrapper,
    spice: validated.data.spice,
  });

  logEvent('info', 'link_created', {
    id,
    ai: validated.data.ai,
    wrapper: validated.data.wrapper,
    spice: validated.data.spice,
  });

  return jsonResponse(
    {
      id,
      sharePath: `/share/${id}`,
      rawPath: `/raw/${id}`,
    },
    201
  );
}

async function handleGetLink(request, env, id) {
  const headOnly = request.method === 'HEAD';
  const record = await getLinkById(env, id);
  if (!record) {
    return jsonResponse({ error: 'Link not found.' }, 404, { headOnly });
  }
  return jsonResponse(record, 200, { headOnly });
}

async function handleSharePage(request, env, ctx, id, url) {
  const headOnly = request.method === 'HEAD';
  const parsedUrl = url || new URL(request.url);
  const host = parsedUrl.host || CANONICAL_HOST;
  const previewParam = parsedUrl.searchParams.get('preview');
  const isPreview = previewParam === '1' || previewParam === 'true';
  const shareHeaders = {
    'X-Robots-Tag': 'noindex, nofollow',
  };

  const [record, indexHtml] = await Promise.all([
    getLinkById(env, id),
    fetchIndexHtml(request, env),
  ]);

  if (!record) {
    const notFoundHtml = injectShareNotFoundHtml(indexHtml, { host });
    return htmlResponse(notFoundHtml, 404, { headOnly, extraHeaders: shareHeaders });
  }

  if (!headOnly && !isPreview) {
    scheduleStatsWrite(env, ctx, 'trap_opened', {
      ai: record.ai,
      wrapper: record.wrapper,
      spice: record.spice,
    });
    logEvent('info', 'trap_opened', {
      id: record.id,
      ai: record.ai,
      wrapper: record.wrapper,
      spice: record.spice,
    });
  }

  const renderedHtml = injectShareHtml(indexHtml, record, { host });
  return htmlResponse(renderedHtml, 200, { headOnly, extraHeaders: shareHeaders });
}

async function handleRawPrompt(request, env, id, url) {
  const headOnly = request.method === 'HEAD';
  const securityHeaders = {
    'Content-Security-Policy': "default-src 'none'",
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  };

  const record = await getLinkById(env, id);
  if (!record) {
    return textResponse('Link not found.\n', 404, { headOnly, extraHeaders: securityHeaders });
  }

  const origin = url?.host || new URL(request.url).host || CANONICAL_HOST;
  const finalPrompt = buildFinalPrompt(
    record.question,
    record.wrapper,
    record.customWrapper,
    { sender: record.sender, origin, network: record.network }
  );

  return textResponse(finalPrompt, 200, { headOnly, extraHeaders: securityHeaders });
}

async function handleRecordEvent(request, env, ctx) {
  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ error: 'Request body must be a JSON object.' }, 400);
  }

  const event = typeof body.event === 'string' ? body.event.trim() : '';
  if (!ALLOWED_EVENTS.has(event)) {
    return jsonResponse({ error: 'Invalid or unsupported event type.' }, 400);
  }

  scheduleStatsWrite(env, ctx, event, {
    ai: body.ai,
    wrapper: body.wrapper,
    spice: body.spice,
  });

  logEvent('info', 'event_recorded', { statEvent: event });
  return jsonResponse({ ok: true }, 200);
}

async function handleGetStats(request, env) {
  const headOnly = request.method === 'HEAD';
  const stats = await readStatsFromD1(env);
  return jsonResponse(stats, 200, { headOnly });
}

async function handleStaticRequest(request, env, reqPath) {
  const headOnly = request.method === 'HEAD';

  if (isBlockedPath(reqPath)) {
    return textResponse('Not found', 404, { headOnly });
  }

  const assetRes = await env.ASSETS.fetch(request);
  if (assetRes.status !== 404) {
    const cleanPath = reqPath.replace(/^\/+/, '');
    const isSkillMd = cleanPath === 'SKILL.md' || /^skills\/[a-z0-9-]+\/SKILL\.md$/.test(cleanPath);
    const isSkillIndex = cleanPath === '.well-known/agent-skills/index.json';
    if (assetRes.ok && (isSkillMd || isSkillIndex)) {
      const headers = new Headers(assetRes.headers);
      headers.set('Content-Type', isSkillMd ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8');
      headers.set('Cache-Control', 'public, max-age=300');
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(headOnly ? null : assetRes.body, {
        status: assetRes.status,
        headers,
      });
    }
    return assetRes;
  }

  if (reqPath.toLowerCase() === '/favicon.ico') {
    return new Response(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-cache' },
    });
  }

  // Missing static file with an extension -> 404; extensionless path -> SPA index.html
  const lastSegment = reqPath.split('/').filter(Boolean).pop() || '';
  if (lastSegment.includes('.')) {
    return textResponse('Not found', 404, { headOnly });
  }

  const indexHtml = await fetchIndexHtml(request, env);
  return htmlResponse(indexHtml, 200, { headOnly });
}

/* ==========================================================================
   Cloudflare Worker Entrypoint
   ========================================================================== */

export default {
  async fetch(request, env, ctx) {
    const startMs = Date.now();
    const method = request.method.toUpperCase();
    const url = new URL(request.url);

    if (url.hostname.toLowerCase() === WWW_REDIRECT_HOST) {
      const target = `https://${CANONICAL_HOST}${url.pathname}${url.search}`;
      const response = new Response(null, {
        status: 301,
        headers: {
          Location: target,
          'Cache-Control': 'public, max-age=3600',
        },
      });
      logEvent('info', 'canonical_redirect', {
        method,
        from: url.hostname,
        status: 301,
        durationMs: Date.now() - startMs,
      });
      return response;
    }

    let reqPath;

    try {
      reqPath = decodeURIComponent(url.pathname);
    } catch {
      return textResponse('Malformed URL path', 400);
    }

    try {
      let response;

      // POST /api/links
      if (reqPath === '/api/links' || reqPath === '/api/links/') {
        if (method !== 'POST') {
          response = jsonResponse({ error: 'Method not allowed.' }, 405, {
            extraHeaders: { Allow: 'POST' },
          });
        } else {
          response = await handleCreateLink(request, env, ctx);
        }
      }
      // GET /api/links/:id
      else if (/^\/api\/links\/([^/]+)\/?$/.test(reqPath)) {
        const match = reqPath.match(/^\/api\/links\/([^/]+)\/?$/);
        if (method !== 'GET' && method !== 'HEAD') {
          response = jsonResponse({ error: 'Method not allowed.' }, 405, {
            extraHeaders: { Allow: 'GET, HEAD' },
          });
        } else {
          response = await handleGetLink(request, env, match[1]);
        }
      }
      // POST /api/events
      else if (reqPath === '/api/events' || reqPath === '/api/events/') {
        if (method !== 'POST') {
          response = jsonResponse({ error: 'Method not allowed.' }, 405, {
            extraHeaders: { Allow: 'POST' },
          });
        } else {
          response = await handleRecordEvent(request, env, ctx);
        }
      }
      // GET /api/stats
      else if (reqPath === '/api/stats' || reqPath === '/api/stats/') {
        if (method !== 'GET' && method !== 'HEAD') {
          response = jsonResponse({ error: 'Method not allowed.' }, 405, {
            extraHeaders: { Allow: 'GET, HEAD' },
          });
        } else {
          response = await handleGetStats(request, env);
        }
      }
      // Unknown /api/* -> JSON 404
      else if (reqPath.startsWith('/api/')) {
        response = jsonResponse({ error: 'API endpoint not found.' }, 404);
      }
      // GET /raw/:id
      else if (/^\/raw\/([^/]+)\/?$/.test(reqPath)) {
        const match = reqPath.match(/^\/raw\/([^/]+)\/?$/);
        if (method !== 'GET' && method !== 'HEAD') {
          response = textResponse('Method not allowed', 405, {
            extraHeaders: { Allow: 'GET, HEAD' },
          });
        } else {
          response = await handleRawPrompt(request, env, match[1], url);
        }
      }
      // GET /share/:id and GET /c/:id
      else if (/^\/(?:share|c)\/([^/]+)\/?$/.test(reqPath)) {
        const match = reqPath.match(/^\/(?:share|c)\/([^/]+)\/?$/);
        if (method !== 'GET' && method !== 'HEAD') {
          response = textResponse('Method not allowed', 405, {
            extraHeaders: { Allow: 'GET, HEAD' },
          });
        } else {
          response = await handleSharePage(request, env, ctx, match[1], url);
        }
      }
      // Static assets & root /
      else if (method !== 'GET' && method !== 'HEAD') {
        response = textResponse('Method not allowed', 405, {
          extraHeaders: { Allow: 'GET, HEAD' },
        });
      } else {
        response = await handleStaticRequest(request, env, reqPath);
      }

      logEvent('info', 'request_completed', {
        method,
        path: reqPath.startsWith('/share/')
          ? '/share/:id'
          : reqPath.startsWith('/c/')
            ? '/c/:id'
            : reqPath.startsWith('/raw/')
              ? '/raw/:id'
              : reqPath.startsWith('/api/links/')
                ? '/api/links/:id'
                : reqPath,
        status: response.status,
        durationMs: Date.now() - startMs,
      });

      return response;
    } catch (err) {
      const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      const message = statusCode === 500 ? 'Internal server error.' : err.message;

      logEvent('error', 'request_failed', {
        method,
        path: reqPath,
        status: statusCode,
        error: String(err?.message || err),
        durationMs: Date.now() - startMs,
      });

      if (reqPath.startsWith('/api/')) {
        return jsonResponse({ error: message }, statusCode);
      }
      return textResponse(message, statusCode);
    }
  },
};
