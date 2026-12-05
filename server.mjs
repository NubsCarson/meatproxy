import http from 'node:http';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AI_TARGETS,
  DEFAULT_WRAPPER_ID,
  PROMPT_WRAPPERS,
  SPICE_MODES,
  buildFinalPrompt,
  normalizeNetworkDomain,
  normalizeSpice,
} from './presets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4173;
const HOST = '127.0.0.1';
const CANONICAL_HOST = 'meatproxy.help';
const WWW_REDIRECT_HOST = 'www.meatproxy.help';

const DATA_DIR = process.env.MEATPROXY_DATA_DIR
  ? path.resolve(process.env.MEATPROXY_DATA_DIR)
  : path.join(__dirname, 'data');
const LINKS_FILE = path.join(DATA_DIR, 'links.json');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');

const MAX_BODY_BYTES = 64 * 1024; // 64 KB
const MAX_QUESTION_LENGTH = 32000;
const MAX_CUSTOM_WRAPPER_LENGTH = 500;
const MAX_SENDER_LENGTH = 40;
const BASE62_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SHORT_ID_LENGTH = 8;

const ALLOWED_EVENTS = new Set([
  'link_created',
  'trap_opened',
  'ai_launched',
  'meme_exported',
  'counter_roast',
]);

const VALID_AI_IDS = new Set(Object.keys(AI_TARGETS));
const VALID_STAT_AI_IDS = VALID_AI_IDS;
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

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff2': 'font/woff2',
};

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
   Persistence (JSON files in data/, zero external dependencies)
   ========================================================================== */

function createEmptyStats() {
  return {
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
}

let linksStore = Object.create(null);
let statsStore = createEmptyStats();
let linksWriteChain = Promise.resolve();
let statsWriteChain = Promise.resolve();

function normalizeLoadedStats(raw) {
  const base = createEmptyStats();
  if (!raw || typeof raw !== 'object') return base;

  if (raw.totals && typeof raw.totals === 'object') {
    for (const key of ALLOWED_EVENTS) {
      const val = Number(raw.totals[key]);
      if (Number.isFinite(val) && val >= 0) {
        base.totals[key] = Math.floor(val);
      }
    }
  }

  const copyAllowedCounts = (source, allowedSet, target) => {
    if (!source || typeof source !== 'object') return;
    for (const key of allowedSet) {
      const val = Number(source[key]);
      if (Number.isFinite(val) && val > 0) {
        target[key] = Math.floor(val);
      }
    }
  };

  copyAllowedCounts(raw.byAi, VALID_STAT_AI_IDS, base.byAi);
  copyAllowedCounts(raw.byWrapper, VALID_WRAPPER_IDS, base.byWrapper);
  copyAllowedCounts(raw.bySpice, VALID_SPICE_IDS, base.bySpice);

  return base;
}

async function writeJsonAtomically(filePath, data) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const payload = `${JSON.stringify(data, null, 2)}\n`;
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await fs.writeFile(tmpPath, payload, 'utf8');
    await fs.rename(tmpPath, filePath);
  } catch {
    await fs.unlink(tmpPath).catch(() => {});
    await fs.writeFile(filePath, payload, 'utf8');
  }
}

function persistLinks() {
  const snapshot = { ...linksStore };
  linksWriteChain = linksWriteChain
    .catch(() => {})
    .then(() => writeJsonAtomically(LINKS_FILE, snapshot));
  return linksWriteChain;
}

function persistStats() {
  const snapshot = {
    totals: { ...statsStore.totals },
    byAi: { ...statsStore.byAi },
    byWrapper: { ...statsStore.byWrapper },
    bySpice: { ...statsStore.bySpice },
  };
  statsWriteChain = statsWriteChain
    .catch(() => {})
    .then(() => writeJsonAtomically(STATS_FILE, snapshot));
  return statsWriteChain;
}

async function initStorage() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  try {
    const rawLinks = await fs.readFile(LINKS_FILE, 'utf8');
    const parsed = JSON.parse(rawLinks);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const clean = Object.create(null);
      for (const [id, entry] of Object.entries(parsed)) {
        if (/^[A-Za-z0-9]{4,32}$/.test(id) && entry && typeof entry === 'object') {
          clean[id] = entry;
        }
      }
      linksStore = clean;
    }
  } catch (err) {
    if (err.code === 'ENOENT') {
      await writeJsonAtomically(LINKS_FILE, {});
    }
  }

  try {
    const rawStats = await fs.readFile(STATS_FILE, 'utf8');
    statsStore = normalizeLoadedStats(JSON.parse(rawStats));
  } catch (err) {
    statsStore = createEmptyStats();
    if (err.code === 'ENOENT') {
      await writeJsonAtomically(STATS_FILE, statsStore);
    }
  }
}

/* ==========================================================================
   Helpers: ID Generation, Sanitization, Escaping, HTTP Utilities
   ========================================================================== */

function generateBase62Id(length = SHORT_ID_LENGTH) {
  let id = '';
  // Rejection threshold: 248 = 62 * 4, eliminates modulo bias
  while (id.length < length) {
    const bytes = crypto.randomBytes(length * 2);
    for (let i = 0; i < bytes.length && id.length < length; i += 1) {
      if (bytes[i] < 248) {
        id += BASE62_ALPHABET[bytes[i] % 62];
      }
    }
  }
  return id;
}

function generateUniqueLinkId() {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const candidate = generateBase62Id(SHORT_ID_LENGTH);
    if (!Object.hasOwn(linksStore, candidate)) {
      return candidate;
    }
  }
  return generateBase62Id(SHORT_ID_LENGTH + 2);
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

/**
 * Record privacy-safe aggregate counters ONLY.
 * Strictly allowlists keys so raw prompts, IPs, User-Agents, or PII can never be stored.
 */
function recordAggregateEvent(event, { ai, wrapper, spice } = {}) {
  if (!ALLOWED_EVENTS.has(event)) return false;

  statsStore.totals[event] = (statsStore.totals[event] || 0) + 1;

  if (typeof ai === 'string' && VALID_STAT_AI_IDS.has(ai)) {
    statsStore.byAi[ai] = (statsStore.byAi[ai] || 0) + 1;
  }
  if (typeof wrapper === 'string' && VALID_WRAPPER_IDS.has(wrapper)) {
    statsStore.byWrapper[wrapper] = (statsStore.byWrapper[wrapper] || 0) + 1;
  }
  if (typeof spice === 'string' && VALID_SPICE_IDS.has(spice)) {
    statsStore.bySpice[spice] = (statsStore.bySpice[spice] || 0) + 1;
  }

  return true;
}

function serializePayloadForHtmlScript(payload) {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function getRequestHost(req) {
  const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  if (/^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(rawHost)) {
    return rawHost;
  }
  return CANONICAL_HOST;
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

function formatLinkResponse(record) {
  return {
    id: record.id,
    question: record.question,
    spice: record.spice,
    ai: record.ai,
    wrapper: record.wrapper,
    customWrapper: record.customWrapper,
    autoRedirect: record.autoRedirect,
    sender: record.sender,
    network: normalizeNetworkDomain(record.network),
    createdAt: record.createdAt,
    sharePath: `/share/${record.id}`,
    rawPath: `/raw/${record.id}`,
  };
}

function sendJson(res, statusCode, data, { headOnly = false, extraHeaders = {} } = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(headOnly ? undefined : body);
}

function sendText(res, statusCode, text, { headOnly = false, extraHeaders = {} } = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(headOnly ? undefined : text);
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      const err = new Error('Payload too large');
      err.statusCode = 413;
      req.resume();
      reject(err);
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (statusCode, message) => {
      if (settled) return;
      settled = true;
      const err = new Error(message);
      err.statusCode = statusCode;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        req.pause();
        fail(413, `Request body exceeds ${maxBytes} byte limit.`);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        const err = new Error('Empty request body.');
        err.statusCode = 400;
        reject(err);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON body.');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', () => {
      fail(400, 'Failed to read request body.');
    });
  });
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

/* ==========================================================================
   Route Handlers
   ========================================================================== */

async function handleCreateLink(req, res) {
  const body = await readJsonBody(req, MAX_BODY_BYTES);
  const validated = sanitizeLinkPayload(body);
  if (validated.error) {
    sendJson(res, 400, { error: validated.error });
    return;
  }

  const id = generateUniqueLinkId();
  const record = {
    id,
    ...validated.data,
    createdAt: new Date().toISOString(),
  };

  linksStore[id] = record;
  recordAggregateEvent('link_created', {
    ai: record.ai,
    wrapper: record.wrapper,
    spice: record.spice,
  });

  await Promise.all([persistLinks(), persistStats()]);

  sendJson(res, 201, {
    id,
    sharePath: `/share/${id}`,
    rawPath: `/raw/${id}`,
  });
}

function handleGetLink(req, res, id) {
  const headOnly = req.method === 'HEAD';
  const record = Object.hasOwn(linksStore, id) ? linksStore[id] : null;
  if (!record) {
    sendJson(res, 404, { error: 'Link not found.' }, { headOnly });
    return;
  }
  sendJson(res, 200, formatLinkResponse(record), { headOnly });
}

async function handleSharePage(req, res, id, url) {
  const headOnly = req.method === 'HEAD';
  const host = getRequestHost(req);
  const previewParam = url?.searchParams?.get('preview');
  const isPreview = previewParam === '1' || previewParam === 'true';
  const record = Object.hasOwn(linksStore, id) ? linksStore[id] : null;
  const indexHtml = await fs.readFile(path.join(__dirname, 'index.html'), 'utf8');

  if (!record) {
    const notFoundHtml = injectShareNotFoundHtml(indexHtml, { host });
    res.writeHead(404, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(headOnly ? undefined : notFoundHtml);
    return;
  }

  if (!headOnly && !isPreview) {
    recordAggregateEvent('trap_opened', {
      ai: record.ai,
      wrapper: record.wrapper,
      spice: record.spice,
    });
    await persistStats();
  }

  const payload = formatLinkResponse(record);
  const renderedHtml = injectShareHtml(indexHtml, payload, { host });

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(headOnly ? undefined : renderedHtml);
}

function handleRawPrompt(req, res, id) {
  const headOnly = req.method === 'HEAD';
  const securityHeaders = {
    'Content-Security-Policy': "default-src 'none'",
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  };
  const record = Object.hasOwn(linksStore, id) ? linksStore[id] : null;
  if (!record) {
    sendText(res, 404, 'Link not found.\n', { headOnly, extraHeaders: securityHeaders });
    return;
  }

  const origin = getRequestHost(req);
  const finalPrompt = buildFinalPrompt(
    record.question,
    record.wrapper,
    record.customWrapper,
    { sender: record.sender, origin, network: normalizeNetworkDomain(record.network) }
  );

  sendText(res, 200, finalPrompt, { headOnly, extraHeaders: securityHeaders });
}

async function handleRecordEvent(req, res) {
  const body = await readJsonBody(req, MAX_BODY_BYTES);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    sendJson(res, 400, { error: 'Request body must be a JSON object.' });
    return;
  }

  const event = typeof body.event === 'string' ? body.event.trim() : '';
  if (!ALLOWED_EVENTS.has(event)) {
    sendJson(res, 400, { error: 'Invalid or unsupported event type.' });
    return;
  }

  recordAggregateEvent(event, {
    ai: body.ai,
    wrapper: body.wrapper,
    spice: body.spice,
  });
  await persistStats();

  sendJson(res, 200, { ok: true });
}

function handleGetStats(req, res) {
  const headOnly = req.method === 'HEAD';
  const payload = {
    totals: { ...statsStore.totals },
    byAi: { ...statsStore.byAi },
    byWrapper: { ...statsStore.byWrapper },
    bySpice: { ...statsStore.bySpice },
  };
  sendJson(res, 200, payload, { headOnly });
}

async function handleStaticFile(req, res, reqPath) {
  const headOnly = req.method === 'HEAD';
  const targetPath = (reqPath === '/' || reqPath === '' ? '/index.html' : reqPath).replace(/\\/g, '/');

  const normalized = path.posix.normalize(targetPath);
  if (normalized.includes('..')) {
    sendText(res, 403, 'Forbidden', { headOnly });
    return;
  }

  const relPosix = normalized.replace(/^\/+/, '');
  const relLower = relPosix.toLowerCase();
  const segments = relLower.split('/').filter(Boolean);

  // Never expose data/, server code, package metadata, or dotfiles (except .well-known) via static serving
  if (
    segments.some((seg) => seg.startsWith('.') && seg !== '.well-known') ||
    segments[0] === 'data' ||
    segments[0] === 'node_modules' ||
    segments[0] === 'dist' ||
    segments[0] === 'migrations' ||
    segments[0] === 'tests' ||
    BLOCKED_STATIC_FILES.has(relLower)
  ) {
    sendText(res, 404, 'Not found', { headOnly });
    return;
  }

  const fullPath = path.resolve(__dirname, relPosix);
  if (fullPath !== __dirname && !fullPath.startsWith(__dirname + path.sep)) {
    sendText(res, 403, 'Forbidden', { headOnly });
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();

  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile()) {
      sendText(res, 404, 'Not found', { headOnly });
      return;
    }
    const data = await fs.readFile(fullPath);
    const isAgentSkillAsset =
      relPosix === 'SKILL.md' ||
      /^skills\/[a-z0-9-]+\/SKILL\.md$/.test(relPosix) ||
      relPosix === '.well-known/agent-skills/index.json';
    const headers = {
      'Content-Type':
        relPosix.endsWith('SKILL.md')
          ? 'text/plain; charset=utf-8'
          : MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': isAgentSkillAsset ? 'public, max-age=300' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (isAgentSkillAsset) {
      headers['Access-Control-Allow-Origin'] = '*';
    }
    res.writeHead(200, headers);
    res.end(headOnly ? undefined : data);
  } catch (err) {
    if (err.code === 'ENOENT') {
      if (relPosix === 'favicon.ico') {
        res.writeHead(204, { 'Cache-Control': 'no-cache' });
        res.end();
        return;
      }
      // For clean SPA extensionless paths, fall back to index.html; for missing assets, 404
      if (!ext) {
        const indexHtml = await fs.readFile(path.join(__dirname, 'index.html'));
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(headOnly ? undefined : indexHtml);
        return;
      }
      sendText(res, 404, 'Not found', { headOnly });
      return;
    }
    throw err;
  }
}

/* ==========================================================================
   HTTP Server & Router
   ========================================================================== */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);

    if (url.hostname.toLowerCase() === WWW_REDIRECT_HOST) {
      const target = `https://${CANONICAL_HOST}${url.pathname}${url.search}`;
      res.writeHead(301, {
        Location: target,
        'Cache-Control': 'public, max-age=3600',
      });
      res.end();
      return;
    }

    let reqPath;
    try {
      reqPath = decodeURIComponent(url.pathname);
    } catch {
      sendText(res, 400, 'Malformed URL path');
      return;
    }

    const method = (req.method || 'GET').toUpperCase();

    // POST /api/links
    if (reqPath === '/api/links' || reqPath === '/api/links/') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed.' }, { extraHeaders: { Allow: 'POST' } });
        return;
      }
      await handleCreateLink(req, res);
      return;
    }

    // GET /api/links/:id
    const apiLinkMatch = reqPath.match(/^\/api\/links\/([^/]+)\/?$/);
    if (apiLinkMatch) {
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { error: 'Method not allowed.' }, { extraHeaders: { Allow: 'GET, HEAD' } });
        return;
      }
      handleGetLink(req, res, apiLinkMatch[1]);
      return;
    }

    // POST /api/events
    if (reqPath === '/api/events' || reqPath === '/api/events/') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed.' }, { extraHeaders: { Allow: 'POST' } });
        return;
      }
      await handleRecordEvent(req, res);
      return;
    }

    // GET /api/stats
    if (reqPath === '/api/stats' || reqPath === '/api/stats/') {
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { error: 'Method not allowed.' }, { extraHeaders: { Allow: 'GET, HEAD' } });
        return;
      }
      handleGetStats(req, res);
      return;
    }

    // Unknown /api/* routes -> JSON 404
    if (reqPath.startsWith('/api/')) {
      sendJson(res, 404, { error: 'API endpoint not found.' });
      return;
    }

    // GET /raw/:id
    const rawMatch = reqPath.match(/^\/raw\/([^/]+)\/?$/);
    if (rawMatch) {
      if (method !== 'GET' && method !== 'HEAD') {
        sendText(res, 405, 'Method not allowed', { extraHeaders: { Allow: 'GET, HEAD' } });
        return;
      }
      handleRawPrompt(req, res, rawMatch[1]);
      return;
    }

    // GET /share/:id and GET /c/:id
    const shareMatch = reqPath.match(/^\/(?:share|c)\/([^/]+)\/?$/);
    if (shareMatch) {
      if (method !== 'GET' && method !== 'HEAD') {
        sendText(res, 405, 'Method not allowed', { extraHeaders: { Allow: 'GET, HEAD' } });
        return;
      }
      await handleSharePage(req, res, shareMatch[1], url);
      return;
    }

    // Static assets & root index.html
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method not allowed', { extraHeaders: { Allow: 'GET, HEAD' } });
      return;
    }
    await handleStaticFile(req, res, reqPath);
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    const statusCode = Number.isInteger(err.statusCode) ? err.statusCode : 500;
    const message = statusCode === 500 ? 'Internal server error.' : err.message;
    if ((req.url || '').startsWith('/api/')) {
      sendJson(res, statusCode, { error: message });
    } else {
      sendText(res, statusCode, message);
    }
  }
});

await initStorage();

server.listen(PORT, HOST, () => {
  console.log(`MeatProxy running at http://${HOST}:${PORT}`);
});
