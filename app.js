import { lucideIcon } from './icons.js';
import {
  AI_TARGETS,
  DEFAULT_NETWORK_DOMAIN,
  DEFAULT_SPICE_ID,
  DEFAULT_WRAPPER_ID,
  NETWORK_APPS,
  PROMPT_WRAPPERS,
  QUICK_PILLS,
  SIDEBAR_CHAT_GROUPS,
  SPICE_MODES,
  analyzeDeeplinkLength,
  buildFinalPrompt,
  buildNetworkJoinDeeplink,
  buildNetworkJoinPrompt,
  buildRawFetchDeeplink,
  formatTemplate,
  normalizeNetworkDomain,
  normalizeSpice,
} from './presets.js';
import { copyMemeCanvas, downloadMemeCanvas, renderMemeCard } from './receipt.js';

const EXTRA_ICONS = {
  share:
    '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" x2="12" y1="2" y2="15"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  'rotate-ccw':
    '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
};

function iconSvg(name, size = 16, className = '') {
  if (EXTRA_ICONS[name]) {
    const cls = className ? `lucide-icon ${className}` : 'lucide-icon';
    return `<svg class="${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EXTRA_ICONS[name]}</svg>`;
  }
  return lucideIcon(name, size, className);
}

/* ==========================================================================
   Feature-Detected Polyfills & Fallbacks
   ========================================================================== */

if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
  import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
}

const SUPPORTS_FIELD_SIZING = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');

function initDialogLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

/* ==========================================================================
   Storage & State
   ========================================================================== */

const STORAGE_KEYS = {
  theme: 'color-scheme',
  sender: 'jag_sender_name',
  meatProxy: 'mp_meat_proxy_context',
  networkInvite: 'mp_network_invite',
  networkDomain: 'mp_network_domain',
  autoRedirect: 'jag_auto_redirect',
  history: 'jag_saved_roasts',
};

function safeGet(key, fallback = null) {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch {
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function safeRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {}
}

function loadSavedSender() {
  const raw = (safeGet(STORAGE_KEYS.sender, '') || '').trim();
  if (!raw || raw === 'Your Friend' || raw === 'Your Tired Friend' || raw === 'your friend') {
    return '';
  }
  return raw;
}

function loadSavedHistory() {
  try {
    const parsed = JSON.parse(safeGet(STORAGE_KEYS.history, '[]'));
    return Array.isArray(parsed) ? parsed.slice(0, 15) : [];
  } catch {
    return [];
  }
}

function saveToHistory(entry) {
  const existing = loadSavedHistory().filter(
    (item) => item.question !== entry.question || item.ai !== entry.ai
  );
  existing.unshift({ ...entry, createdAt: Date.now() });
  safeSet(STORAGE_KEYS.history, JSON.stringify(existing.slice(0, 15)));
  renderSidebarHistory();
}

const initialMeatProxy = safeGet(STORAGE_KEYS.meatProxy, 'true') !== 'false';
const initialNetworkInvite = safeGet(STORAGE_KEYS.networkInvite, 'true') !== 'false';
const initialNetworkDomain =
  normalizeNetworkDomain(safeGet(STORAGE_KEYS.networkDomain, DEFAULT_NETWORK_DOMAIN)) ||
  DEFAULT_NETWORK_DOMAIN;

const state = {
  mode: 'creator',
  question: '',
  spice: DEFAULT_SPICE_ID,
  ai: 'chatgpt',
  meatProxyContext: initialMeatProxy,
  wrapper: initialMeatProxy ? DEFAULT_WRAPPER_ID : 'none',
  customWrapper: '',
  networkInvite: initialNetworkInvite,
  networkDomain: initialNetworkDomain,
  network: initialNetworkInvite ? initialNetworkDomain : '',
  autoRedirect: safeGet(STORAGE_KEYS.autoRedirect, 'true') !== 'false',
  sender: loadSavedSender(),
  punchlineIndex: 0,
  thoughtIndex: 0,

  shareId: null,
  shareUrl: '',
  rawUrl: '',
  justCopiedUrl: '',
  copyFeedbackTimer: null,
  mintVersion: 0,
  victimEdited: false,
  counterShareUrl: '',

  playbackRunId: 0,
  playbackPaused: false,
  playbackSkipRequested: false,
  countdownTimer: null,
  countdownCancelled: false,
  countdownCleanup: null,
};

const els = {
  app: document.getElementById('app'),
  sidebarBackdrop: document.getElementById('sidebar-backdrop'),
  sidebarHistory: document.getElementById('sidebar-history'),
  btnLogoHome: document.getElementById('btn-logo-home'),
  btnSidebarClose: document.getElementById('btn-sidebar-close'),
  btnSidebarOpen: document.getElementById('btn-sidebar-open'),
  btnNewRoast: document.getElementById('btn-new-roast'),
  btnNewRoastTop: document.getElementById('btn-new-roast-top'),
  btnOpenSettings: document.getElementById('btn-open-settings'),
  btnHeaderSettings: document.getElementById('btn-header-settings'),
  btnHeaderShare: document.getElementById('btn-header-share'),

  profileAvatar: document.getElementById('profile-avatar'),
  profileName: document.getElementById('profile-name'),

  modelPickerBtn: document.getElementById('model-picker-btn'),
  headerBrandName: document.getElementById('header-brand-name'),

  playbackBanner: document.getElementById('playback-banner'),
  playbackCaption: document.getElementById('playback-caption'),
  btnPlaybackPause: document.getElementById('btn-playback-pause'),
  btnPlaybackSkip: document.getElementById('btn-playback-skip'),

  chatViewport: document.getElementById('chat-viewport'),
  emptyState: document.getElementById('empty-state'),
  heroHeading: document.getElementById('hero-heading'),
  threadView: document.getElementById('thread-view'),

  composerShell: document.getElementById('composer-shell'),
  promptForm: document.getElementById('prompt-form'),
  promptInput: document.getElementById('prompt-input'),
  spiceChipIcon: document.getElementById('spice-chip-icon'),
  spiceChipLabel: document.getElementById('spice-chip-label'),
  composerLengthBadge: document.getElementById('composer-length-badge'),
  composerDisclaimer: document.getElementById('composer-disclaimer'),
  creatorCredit: document.getElementById('creator-credit'),
  btnSubmit: document.getElementById('btn-submit'),
  suggestionPills: document.getElementById('suggestion-pills'),

  modelPopover: document.getElementById('model-popover'),
  modelPopoverList: document.getElementById('model-popover-list'),
  spicePopover: document.getElementById('spice-popover'),
  spicePopoverList: document.getElementById('spice-popover-list'),

  settingsDialog: document.getElementById('settings-dialog'),
  themeSystemHint: document.getElementById('theme-system-hint'),
  settingSenderName: document.getElementById('setting-sender-name'),
  settingMeatProxy: document.getElementById('setting-meat-proxy'),
  settingNetworkInvite: document.getElementById('setting-network-invite'),
  settingNetworkOptions: document.getElementById('setting-network-options'),
  settingNetworkNote: document.getElementById('setting-network-note'),
  settingNetworkTest: document.getElementById('setting-network-test'),
  settingAutoRedirect: document.getElementById('setting-auto-redirect'),

  memeDialog: document.getElementById('meme-dialog'),
  memeCanvas: document.getElementById('meme-canvas'),
  btnMemeCopy: document.getElementById('btn-meme-copy'),
  btnMemeDownload: document.getElementById('btn-meme-download'),

  fakeCursor: document.getElementById('fake-cursor'),
  toastRegion: document.getElementById('toast-region'),
  srAnnouncements: document.getElementById('sr-announcements'),
};

/* ==========================================================================
   Anonymous Aggregate Event Ping (Zero Prompts / Zero PII)
   ========================================================================== */

function trackEvent(eventName) {
  try {
    const payload = JSON.stringify({
      event: eventName,
      ai: state.ai,
      wrapper: state.wrapper,
      spice: state.spice,
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/events', new Blob([payload], { type: 'application/json' }));
    } else {
      fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {}
}

/* ==========================================================================
   Accessible Manual-Popover Toasts & Clipboard
   ========================================================================== */

let activeToast = null;

function announceSR(message) {
  if (typeof document.ariaNotify === 'function') {
    document.ariaNotify(message);
  } else {
    els.srAnnouncements.textContent = '';
    requestAnimationFrame(() => {
      els.srAnnouncements.textContent = message;
    });
  }
}

function showToast(message) {
  if (document.querySelector('dialog:modal')) return;
  if (activeToast) dismissToast(activeToast, false);

  const triggerEl = document.activeElement;
  const toast = document.createElement('div');
  const toastId = `toast-${Date.now()}`;
  toast.id = toastId;
  toast.className = 'toast-item';
  toast.setAttribute('popover', 'manual');

  const textSpan = document.createElement('span');
  textSpan.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close-btn';
  closeBtn.setAttribute('popovertarget', toastId);
  closeBtn.setAttribute('popovertargetaction', 'hide');
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.innerHTML = lucideIcon('x', 15);

  toast.append(textSpan, closeBtn);
  els.toastRegion.appendChild(toast);

  if (typeof toast.showPopover === 'function') {
    toast.showPopover();
  } else {
    toast.classList.add(':popover-open');
  }

  announceSR(message);

  let timer = null;
  const startTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => dismissToast(toast, false), 3200);
  };

  toast.addEventListener('focusin', () => clearTimeout(timer));
  toast.addEventListener('focusout', () => {
    if (!toast.contains(document.activeElement)) startTimer();
  });
  toast.addEventListener('toggle', (ev) => {
    if (ev.newState === 'closed') {
      const wasFocused = toast.contains(document.activeElement);
      clearTimeout(timer);
      toast.remove();
      if (activeToast === toast) activeToast = null;
      if (wasFocused && triggerEl && typeof triggerEl.focus === 'function') triggerEl.focus();
    }
  });
  closeBtn.addEventListener('click', () => {
    if (typeof toast.hidePopover !== 'function') dismissToast(toast, true);
  });

  activeToast = toast;
  startTimer();
}

function dismissToast(toast, restoreFocus) {
  if (!toast || !toast.isConnected) return;
  if (typeof toast.hidePopover === 'function') {
    try {
      toast.hidePopover();
    } catch {
      toast.remove();
    }
  } else {
    toast.remove();
  }
  if (activeToast === toast) activeToast = null;
  if (restoreFocus && els.promptInput) els.promptInput.focus();
}

async function copyToClipboardRaw(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.left = '-9999px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

async function copyText(text, successMsg = 'Copied') {
  const ok = await copyToClipboardRaw(text);
  showToast(ok ? successMsg : 'Copy failed — copy manually');
  return ok;
}

function getAiDisplayBrand(aiId = state.ai) {
  const target = AI_TARGETS[aiId] || AI_TARGETS.chatgpt;
  return target.id.startsWith('chatgpt') ? 'ChatGPT' : target.shortName;
}

function updateDocumentTitle() {
  if (state.mode === 'victim') {
    document.title = getAiDisplayBrand(state.ai);
  } else if (!els.threadView.hidden && state.question) {
    document.title = 'Link ready — MeatProxy';
  } else {
    document.title = "MeatProxy — Stop being your friends' AI";
  }
}

function getVictimPlaceholder(aiId = state.ai) {
  // Current ChatGPT composer placeholder is "Ask ChatGPT"; other targets keep a generic one.
  const brand = getAiDisplayBrand(aiId);
  return brand === 'ChatGPT' ? 'Ask ChatGPT' : 'Ask anything';
}

function syncDisclaimer(revealed = true) {
  if (!els.composerDisclaimer) return;
  const brand = getAiDisplayBrand(state.ai);
  if (state.mode === 'victim' && !revealed) {
    els.composerDisclaimer.textContent = `${brand} can make mistakes.`;
  } else {
    els.composerDisclaimer.textContent = `${brand} can make mistakes. Asking your friend instead of typing 5 words is a bigger one.`;
  }
}

async function shareLink(url) {
  if (!url) return false;
  const brand = getAiDisplayBrand(state.ai);
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: `${brand} - Shared Conversation`,
        url,
      });
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') return false;
    }
  }
  return copyText(url, 'Link copied');
}

/* ==========================================================================
   3-State Dark Mode Controller
   ========================================================================== */

const darkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

function getStoredTheme() {
  const val = safeGet(STORAGE_KEYS.theme);
  return val === 'light' || val === 'dark' ? val : 'system';
}

function getEffectiveTheme() {
  const stored = getStoredTheme();
  if (stored === 'light' || stored === 'dark') return stored;
  return darkMediaQuery.matches ? 'dark' : 'light';
}

function applyThemeChoice(choice, persist = true) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (choice === 'light' || choice === 'dark') {
    if (meta) meta.content = choice;
    if (persist) safeSet(STORAGE_KEYS.theme, choice);
  } else {
    if (meta) meta.content = 'light dark';
    if (persist) safeRemove(STORAGE_KEYS.theme);
  }
  syncThemeUI();
}

function syncThemeUI() {
  const current = getStoredTheme();
  const sysNow = darkMediaQuery.matches ? 'dark' : 'light';
  if (els.themeSystemHint) {
    els.themeSystemHint.textContent = `System is currently ${sysNow} mode`;
  }
  for (const btn of document.querySelectorAll('[data-theme-value]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.themeValue === current));
  }
}

darkMediaQuery.addEventListener('change', () => syncThemeUI());
window.addEventListener('storage', (ev) => {
  if (ev.key === STORAGE_KEYS.theme) applyThemeChoice(getStoredTheme(), false);
});

/* ==========================================================================
   Stealth Shortlinks (/share/:id) + CompressionStream (?c=) Fallback
   ========================================================================== */

function getProseSender() {
  const s = (state.sender || '').trim();
  return !s || s === 'Your Friend' || s === 'Your Tired Friend' ? 'your friend' : s;
}

function getPromptOrigin() {
  return window.location.host || 'meatproxy.help';
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const b64 = str.replaceAll('-', '+').replaceAll('_', '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function compressPayloadToToken(payload) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const compact = { q: payload.question };
    if (payload.spice && payload.spice !== DEFAULT_SPICE_ID) compact.s = payload.spice;
    if (payload.ai && payload.ai !== 'chatgpt') compact.ai = payload.ai;
    if (payload.wrapper && payload.wrapper !== DEFAULT_WRAPPER_ID) compact.w = payload.wrapper;
    if (payload.wrapper === 'custom' && payload.customWrapper) compact.cw = payload.customWrapper;
    if (payload.network) compact.n = payload.network;
    if (!payload.autoRedirect) compact.ar = 0;
    if (payload.sender && payload.sender !== 'Your Friend' && payload.sender !== 'your friend') {
      compact.f = payload.sender;
    }
    const stream = new Blob([JSON.stringify(compact)])
      .stream()
      .pipeThrough(new CompressionStream('deflate-raw'));
    const buf = await new Response(stream).arrayBuffer();
    return bytesToBase64Url(new Uint8Array(buf));
  } catch {
    return null;
  }
}

async function decompressTokenToPayload(token) {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const bytes = base64UrlToBytes(token);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const text = await new Response(stream).text();
    const data = JSON.parse(text);
    if (!data || typeof data.q !== 'string' || !data.q.trim()) return null;
    return normalizeIncomingPayload({
      question: data.q,
      spice: data.s,
      ai: data.ai,
      wrapper: data.w ?? DEFAULT_WRAPPER_ID,
      customWrapper: data.cw || '',
      network: data.n || '',
      autoRedirect: data.ar !== 0,
      sender: data.f,
    });
  } catch {
    return null;
  }
}

function buildLegacyQueryUrl(config = state) {
  const url = new URL('/', window.location.origin);
  url.searchParams.set('q', config.question.trim());
  if (config.spice && config.spice !== DEFAULT_SPICE_ID) url.searchParams.set('s', config.spice);
  if (config.ai && config.ai !== 'chatgpt') url.searchParams.set('ai', config.ai);
  if (config.wrapper && config.wrapper !== DEFAULT_WRAPPER_ID) url.searchParams.set('w', config.wrapper);
  if (config.wrapper === 'custom' && config.customWrapper.trim()) {
    url.searchParams.set('cw', config.customWrapper.trim());
  }
  if (config.network) url.searchParams.set('net', config.network);
  if (!config.autoRedirect) url.searchParams.set('ar', '0');
  if (config.sender && config.sender !== 'Your Friend' && config.sender !== 'your friend') {
    url.searchParams.set('from', config.sender.trim());
  }
  return url.toString();
}

async function mintStealthLink(config = state) {
  const body = {
    question: config.question.trim(),
    spice: config.spice,
    ai: config.ai,
    wrapper: config.wrapper,
    customWrapper: config.customWrapper,
    network: normalizeNetworkDomain(config.network),
    autoRedirect: config.autoRedirect,
    sender: getProseSender() === 'your friend' ? '' : config.sender.trim(),
  };

  try {
    const res = await fetch('/api/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.id && data.sharePath) {
        return {
          id: data.id,
          shareUrl: `${window.location.origin}${data.sharePath}`,
          rawUrl: data.rawPath ? `${window.location.origin}${data.rawPath}` : '',
        };
      }
    }
  } catch {}

  const token = await compressPayloadToToken(body);
  if (token) {
    return {
      id: null,
      shareUrl: `${window.location.origin}/?c=${token}`,
      rawUrl: '',
    };
  }

  return {
    id: null,
    shareUrl: buildLegacyQueryUrl(config),
    rawUrl: '',
  };
}

function normalizeIncomingPayload(raw) {
  if (!raw || typeof raw.question !== 'string' || !raw.question.trim()) return null;
  const w = raw.wrapper;
  const validWrapper = w === 'custom' || PROMPT_WRAPPERS[w] ? w : DEFAULT_WRAPPER_ID;
  return {
    id: raw.id || null,
    rawUrl: raw.rawPath ? `${window.location.origin}${raw.rawPath}` : '',
    question: raw.question.trim(),
    spice: normalizeSpice(raw.spice),
    ai: AI_TARGETS[raw.ai] ? raw.ai : 'chatgpt',
    wrapper: validWrapper,
    customWrapper: typeof raw.customWrapper === 'string' ? raw.customWrapper : '',
    network: normalizeNetworkDomain(raw.network),
    autoRedirect: raw.autoRedirect !== false && raw.autoRedirect !== '0' && raw.autoRedirect !== 0,
    sender: raw.sender && String(raw.sender).trim() ? String(raw.sender).trim() : '',
  };
}

async function resolveIncomingPayload() {
  // 1. Server-injected JSON payload on /share/:id or /c/:id
  const scriptEl = document.getElementById('initial-payload');
  if (scriptEl && scriptEl.textContent.trim()) {
    try {
      const parsed = JSON.parse(scriptEl.textContent);
      const norm = normalizeIncomingPayload(parsed);
      if (norm) return norm;
    } catch {}
  }

  // 2. Direct /share/:id or /c/:id fetch fallback
  const pathMatch = window.location.pathname.match(/^\/(?:share|c)\/([A-Za-z0-9_-]{4,32})$/);
  if (pathMatch) {
    try {
      const res = await fetch(`/api/links/${encodeURIComponent(pathMatch[1])}`);
      if (res.ok) {
        const data = await res.json();
        const norm = normalizeIncomingPayload(data);
        if (norm) return norm;
      }
    } catch {}
  }

  // 3. Static compressed token ?c=...
  const params = new URLSearchParams(window.location.search);
  const cToken = params.get('c');
  if (cToken) {
    const norm = await decompressTokenToPayload(cToken);
    if (norm) return norm;
  }

  // 4. Legacy ?q=...
  const q = params.get('q');
  if (q && q.trim()) {
    return normalizeIncomingPayload({
      question: q,
      spice: params.get('s'),
      ai: params.get('ai'),
      wrapper: params.get('w') || DEFAULT_WRAPPER_ID,
      customWrapper: params.get('cw') || '',
      network: params.get('net') || '',
      autoRedirect: params.get('ar') !== '0',
      sender: params.get('from'),
    });
  }

  return null;
}

function clearUrlToRoot() {
  if (window.location.pathname !== '/' || window.location.search || window.location.hash) {
    window.history.replaceState({}, '', '/');
  }
}

/* ==========================================================================
   UI Rendering Helpers
   ========================================================================== */

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getInitials(name) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function syncToggleLabel(checkboxEl) {
  const label = checkboxEl?.parentElement?.querySelector('.toggle-label-text');
  if (label) label.textContent = checkboxEl.checked ? 'On' : 'Off';
}

function syncNetworkSettingsUI() {
  if (els.settingNetworkInvite) {
    els.settingNetworkInvite.checked = state.networkInvite;
    syncToggleLabel(els.settingNetworkInvite);
  }
  if (els.settingNetworkOptions) {
    els.settingNetworkOptions.dataset.disabled = String(!state.networkInvite);
  }
  for (const btn of document.querySelectorAll('[data-network-domain]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.networkDomain === state.networkDomain));
  }
  const appInfo = NETWORK_APPS[state.networkDomain] || NETWORK_APPS[DEFAULT_NETWORK_DOMAIN];
  if (els.settingNetworkNote && appInfo) {
    els.settingNetworkNote.textContent = appInfo.note;
  }
  if (els.settingNetworkTest) {
    const testUrl = buildNetworkJoinDeeplink(state.ai, state.networkDomain);
    els.settingNetworkTest.href = testUrl;
    els.settingNetworkTest.title = buildNetworkJoinPrompt(state.networkDomain);
  }
}

function syncProfileUI() {
  const savedSender = loadSavedSender();
  const display = savedSender || 'MeatProxy';
  const initials = getInitials(savedSender);
  els.profileName.textContent = display;
  els.profileAvatar.textContent = initials;
  els.settingSenderName.value = savedSender;
  els.settingMeatProxy.checked = state.meatProxyContext;
  els.settingAutoRedirect.checked = state.autoRedirect;
  syncToggleLabel(els.settingMeatProxy);
  syncToggleLabel(els.settingAutoRedirect);
  syncNetworkSettingsUI();
}

function updateLengthBadge() {
  const raw = els.promptInput.value.trim();
  if (!raw) {
    els.composerLengthBadge.hidden = true;
    return;
  }
  const finalPrompt = buildFinalPrompt(raw, state.wrapper, state.customWrapper, {
    sender: getProseSender(),
    origin: getPromptOrigin(),
    network: state.network,
  });
  const info = analyzeDeeplinkLength(state.ai, finalPrompt);
  if (info.isTooLong) {
    els.composerLengthBadge.hidden = false;
    els.composerLengthBadge.textContent = 'Long prompt (copy-to-open)';
  } else if (info.encodedLength >= 1500) {
    els.composerLengthBadge.hidden = false;
    els.composerLengthBadge.textContent = `${finalPrompt.length} chars`;
  } else {
    els.composerLengthBadge.hidden = true;
  }
}

function syncComposerControls() {
  const aiTarget = AI_TARGETS[state.ai] || AI_TARGETS.chatgpt;
  const spiceObj = SPICE_MODES[normalizeSpice(state.spice)] || SPICE_MODES.passive;

  els.headerBrandName.textContent =
    state.mode === 'victim' ? getAiDisplayBrand(state.ai) : aiTarget.shortName;

  if (state.mode === 'victim') {
    els.modelPickerBtn.disabled = true;
    els.modelPickerBtn.removeAttribute('popovertarget');
    closePopoverSafe(els.modelPopover);
  } else {
    els.modelPickerBtn.disabled = false;
    els.modelPickerBtn.setAttribute('popovertarget', 'model-popover');
  }

  els.spiceChipIcon.innerHTML = lucideIcon(spiceObj.icon, 14);
  els.spiceChipLabel.textContent = spiceObj.label;

  els.heroHeading.textContent =
    state.mode === 'creator' ? 'What did they ask you?' : 'What\u2019s on your mind today?';

  if (state.mode === 'victim') {
    els.promptInput.placeholder = getVictimPlaceholder();
  } else if (els.threadView.hidden) {
    els.promptInput.placeholder = `Paste the question they should've asked ${aiTarget.shortName}`;
  } else {
    els.promptInput.placeholder = 'Paste another question...';
  }

  syncDisclaimer(state.mode !== 'victim' || els.app.dataset.playback === 'done');
  // Credit is creator-only; the /share victim page stays 1:1 ChatGPT.
  if (els.creatorCredit) els.creatorCredit.hidden = state.mode !== 'creator';
  syncTextareaSizing();
  updateSubmitButtonState();
  updateLengthBadge();
  syncNetworkSettingsUI();
  renderPopovers();
}

function syncTextareaSizing() {
  if (!SUPPORTS_FIELD_SIZING && els.promptInput.parentElement) {
    els.promptInput.parentElement.dataset.replicatedValue = els.promptInput.value;
  }
}

function updateSubmitButtonState() {
  els.btnSubmit.dataset.empty = String(!els.promptInput.value.trim());
}

function closePopoverSafe(el) {
  if (!el) return;
  if (typeof el.hidePopover === 'function') {
    try {
      el.hidePopover();
    } catch {}
  } else {
    el.classList.remove(':popover-open');
  }
}

function renderPopovers() {
  els.modelPopoverList.innerHTML = '';
  for (const target of Object.values(AI_TARGETS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'popover-option';
    btn.dataset.selected = String(state.ai === target.id);
    btn.innerHTML = `
      <span class="popover-option-main">
        <span class="popover-option-title">${escapeHtml(target.name)}</span>
        <span class="popover-option-desc">${escapeHtml(target.desc)}</span>
      </span>
      <span class="popover-check" aria-hidden="true">${state.ai === target.id ? lucideIcon('check', 15) : ''}</span>
    `;
    btn.addEventListener('click', () => {
      state.ai = target.id;
      syncComposerControls();
      closePopoverSafe(els.modelPopover);
      if (state.mode === 'creator' && !els.threadView.hidden && state.question) {
        mintAndRenderCreator(false, false);
      }
    });
    els.modelPopoverList.appendChild(btn);
  }

  els.spicePopoverList.innerHTML = '';
  for (const spice of Object.values(SPICE_MODES)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'popover-option';
    btn.dataset.selected = String(state.spice === spice.id);
    btn.innerHTML = `
      <span class="popover-option-main">
        <span class="popover-option-title">${lucideIcon(spice.icon, 14)} ${escapeHtml(spice.label)}</span>
        <span class="popover-option-desc">${escapeHtml(spice.desc)}</span>
      </span>
      <span class="popover-check" aria-hidden="true">${state.spice === spice.id ? lucideIcon('check', 15) : ''}</span>
    `;
    btn.addEventListener('click', () => {
      state.spice = spice.id;
      syncComposerControls();
      closePopoverSafe(els.spicePopover);
      if (state.mode === 'creator' && !els.threadView.hidden && state.question) {
        mintAndRenderCreator(false, false);
      }
    });
    els.spicePopoverList.appendChild(btn);
  }
}

function renderQuickPills() {
  els.suggestionPills.innerHTML = '';
  for (const pill of QUICK_PILLS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggestion-pill';
    btn.innerHTML = `${lucideIcon(pill.icon, 15)}<span>${escapeHtml(pill.label)}</span>`;
    btn.addEventListener('click', () => {
      els.promptInput.value = pill.question;
      syncTextareaSizing();
      updateSubmitButtonState();
      updateLengthBadge();
      els.promptInput.focus();
    });
    els.suggestionPills.appendChild(btn);
  }
}

function renderSidebarHistory() {
  els.sidebarHistory.innerHTML = '';

  const saved = loadSavedHistory();
  if (saved.length > 0) renderSavedLinksGroup(saved);
  renderPresetChatGroups();
}

function renderPresetChatGroups() {
  for (const group of SIDEBAR_CHAT_GROUPS) {
    const groupEl = document.createElement('div');
    groupEl.className = 'history-group';
    groupEl.innerHTML = `<div class="history-group-head"><span class="history-group-title">${escapeHtml(group.label)}</span></div>`;
    for (const chat of group.chats) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'history-item';
      btn.title = chat.question;
      btn.innerHTML = `<span class="history-item-label">${escapeHtml(chat.title)}</span>`;
      btn.addEventListener('click', () => {
        stopPlayback();
        enterCreatorEmpty();
        els.promptInput.value = chat.question;
        syncTextareaSizing();
        updateSubmitButtonState();
        updateLengthBadge();
        els.promptInput.focus();
        closeSidebarOnMobile();
      });
      groupEl.appendChild(btn);
    }
    els.sidebarHistory.appendChild(groupEl);
  }
}

function renderSavedLinksGroup(saved) {
  const groupEl = document.createElement('div');
  groupEl.className = 'history-group';

  const head = document.createElement('div');
  head.className = 'history-group-head';
  head.innerHTML = `
    <span class="history-group-title">Your links</span>
    <button type="button" class="history-clear-btn" data-action="clear-history">Clear</button>
  `;
  head.querySelector('[data-action="clear-history"]').addEventListener('click', () => {
    safeRemove(STORAGE_KEYS.history);
    renderSidebarHistory();
    showToast('Cleared saved links');
  });
  groupEl.appendChild(head);

  for (const item of saved) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-item';
    const isActive =
      !els.threadView.hidden &&
      (state.shareId && item.shareId
        ? state.shareId === item.shareId
        : state.question === item.question && state.ai === item.ai);
    btn.dataset.active = String(isActive);
    const aiLabel = (AI_TARGETS[item.ai] || AI_TARGETS.chatgpt).shortName;
    btn.innerHTML = `
      <span class="history-item-label">${escapeHtml(item.question)}</span>
      <span class="history-item-badge">${escapeHtml(aiLabel)}</span>
    `;
    btn.addEventListener('click', () => {
      stopPlayback();
      state.mode = 'creator';
      state.question = item.question;
      state.spice = normalizeSpice(item.spice);
      state.ai = AI_TARGETS[item.ai] ? item.ai : 'chatgpt';
      state.wrapper = item.wrapper || (state.meatProxyContext ? DEFAULT_WRAPPER_ID : 'none');
      state.customWrapper = item.customWrapper || '';
      state.network = item.network !== undefined ? normalizeNetworkDomain(item.network) : '';
      state.autoRedirect = item.autoRedirect !== false;
      state.sender = loadSavedSender();
      state.shareId = item.shareId || null;
      state.shareUrl = item.shareUrl || '';
      state.rawUrl = item.rawUrl || '';
      state.justCopiedUrl = '';
      enterCreatorThread(Boolean(item.shareUrl), false);
      closeSidebarOnMobile();
    });
    groupEl.appendChild(btn);
  }
  els.sidebarHistory.appendChild(groupEl);
}

/* ==========================================================================
   Creator Mode & Auto-Copy Link Minting
   ========================================================================== */

function getCurrentCopy() {
  const aiTarget = AI_TARGETS[state.ai] || AI_TARGETS.chatgpt;
  const spiceObj = SPICE_MODES[normalizeSpice(state.spice)] || SPICE_MODES.passive;
  const vars = { aiName: aiTarget.shortName, sender: getProseSender() };
  const thought = formatTemplate(
    spiceObj.thoughts[state.thoughtIndex % spiceObj.thoughts.length],
    vars
  );
  const victimLine = formatTemplate(
    spiceObj.victimPunchlines[state.punchlineIndex % spiceObj.victimPunchlines.length],
    vars
  );
  const creatorLine = formatTemplate(
    spiceObj.creatorPunchlines[state.punchlineIndex % spiceObj.creatorPunchlines.length],
    vars
  );
  const steps = spiceObj.steps.map((s) => formatTemplate(s, vars));
  return { aiTarget, spiceObj, thought, victimLine, creatorLine, steps };
}

function enterCreatorEmpty() {
  stopPlayback();
  clearUrlToRoot();
  state.mode = 'creator';
  state.sender = loadSavedSender();
  state.wrapper = state.meatProxyContext ? DEFAULT_WRAPPER_ID : 'none';
  state.customWrapper = '';
  state.network = state.networkInvite ? state.networkDomain : '';
  state.shareId = null;
  state.shareUrl = '';
  state.rawUrl = '';
  state.justCopiedUrl = '';

  els.app.dataset.mode = 'creator';
  delete els.app.dataset.playback;
  els.emptyState.hidden = false;
  els.threadView.hidden = true;
  els.threadView.innerHTML = '';
  els.composerShell.dataset.centered = 'true';
  els.suggestionPills.hidden = false;
  els.playbackBanner.hidden = true;
  els.btnHeaderShare.hidden = true;

  els.promptInput.readOnly = false;
  updateDocumentTitle();
  syncComposerControls();
  renderSidebarHistory();
}

function enterCreatorThread(reuseExistingUrl = false, autoCopy = false) {
  stopPlayback();
  state.mode = 'creator';

  els.app.dataset.mode = 'creator';
  delete els.app.dataset.playback;
  els.emptyState.hidden = true;
  els.threadView.hidden = false;
  els.composerShell.dataset.centered = 'false';
  els.suggestionPills.hidden = true;
  els.playbackBanner.hidden = true;
  els.btnHeaderShare.hidden = false;

  els.promptInput.readOnly = false;
  els.promptInput.value = '';
  updateDocumentTitle();
  syncComposerControls();

  if (reuseExistingUrl && state.shareUrl) {
    renderCreatorResult(true);
    renderSidebarHistory();
  } else {
    mintAndRenderCreator(true, autoCopy);
  }
}

async function mintAndRenderCreator(shouldScroll = true, autoCopy = false) {
  const version = ++state.mintVersion;
  state.shareId = null;
  state.shareUrl = '';
  state.rawUrl = '';
  state.justCopiedUrl = '';
  renderCreatorResult(shouldScroll);

  const minted = await mintStealthLink(state);
  if (state.mintVersion !== version || state.mode !== 'creator') return;

  state.shareId = minted.id;
  state.shareUrl = minted.shareUrl;
  state.rawUrl = minted.rawUrl;

  saveToHistory({
    question: state.question,
    spice: state.spice,
    ai: state.ai,
    wrapper: state.wrapper,
    customWrapper: state.customWrapper,
    network: state.network,
    autoRedirect: state.autoRedirect,
    shareId: state.shareId,
    shareUrl: state.shareUrl,
    rawUrl: state.rawUrl,
  });

  if (autoCopy && state.shareUrl) {
    const copied = await copyToClipboardRaw(state.shareUrl);
    if (copied) {
      state.justCopiedUrl = state.shareUrl;
      renderCreatorResult(false);
      showToast('Link copied');
      scheduleCopiedReset();
    } else {
      renderCreatorResult(false);
      showToast('Link ready — tap Copy link');
    }
  } else {
    renderCreatorResult(false);
  }
}

function scheduleCopiedReset() {
  clearTimeout(state.copyFeedbackTimer);
  state.copyFeedbackTimer = setTimeout(() => {
    state.justCopiedUrl = '';
    const copyBtn = els.threadView.querySelector('[data-action="copy-share"]');
    if (copyBtn) {
      copyBtn.dataset.copied = 'false';
      copyBtn.innerHTML = `${lucideIcon('copy', 14)}<span>Copy link</span>`;
    }
  }, 2200);
}

function renderCreatorResult(shouldScroll = true) {
  updateDocumentTitle();
  const finalPrompt = buildFinalPrompt(state.question, state.wrapper, state.customWrapper, {
    sender: getProseSender(),
    origin: getPromptOrigin(),
    network: state.network,
  });
  const linkInfo = analyzeDeeplinkLength(state.ai, finalPrompt);
  const { aiTarget, creatorLine } = getCurrentCopy();

  els.threadView.innerHTML = '';

  const userRow = buildUserBubble(state.question, {
    onSaveEdit: (newText) => {
      state.question = newText;
      mintAndRenderCreator(false, true);
    },
  });

  const assistantRow = document.createElement('article');
  assistantRow.className = 'msg-assistant-row';

  const prose = document.createElement('div');
  prose.className = 'assistant-prose';
  const p = document.createElement('p');
  p.textContent = creatorLine;
  prose.appendChild(p);

  const box = document.createElement('div');
  box.className = 'link-box';

  const isMobileTouch = window.matchMedia('(pointer: coarse)').matches;
  const linkTargetAttrs = isMobileTouch ? '' : ' target="_blank" rel="noopener noreferrer"';
  const supportsNativeShare = typeof navigator.share === 'function';
  const isCopiedNow = Boolean(state.shareUrl && state.justCopiedUrl === state.shareUrl);

  const urlValueHtml = state.shareUrl
    ? `<a class="url-value" href="${escapeHtml(state.shareUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(state.shareUrl)}">${escapeHtml(state.shareUrl)}</a>`
    : `<span class="url-value">Creating link...</span>`;

  const shareBtnHtml = supportsNativeShare
    ? `<button type="button" class="action-pill" data-action="native-share" ${state.shareUrl ? '' : 'disabled'}>
         ${iconSvg('share', 14)}<span>Share</span>
       </button>`
    : '';

  const previewHtml = state.shareId
    ? `<a class="action-pill" href="${escapeHtml(`${state.shareUrl}?preview=1`)}" target="_blank" rel="noopener noreferrer" data-action="preview-prank">
         ${iconSvg('play', 14)}<span>Preview</span>
       </a>`
    : `<button type="button" class="action-pill" data-action="preview-local" ${state.shareUrl ? '' : 'disabled'}>
         ${iconSvg('play', 14)}<span>Preview</span>
       </button>`;

  const openActionHtml = linkInfo.isTooLong
    ? `<button type="button" class="action-pill" data-action="smart-open">
         ${lucideIcon('copy', 14)}<span>Copy &amp; Test in ${escapeHtml(aiTarget.shortName)}</span>
       </button>`
    : `<a class="action-pill" href="${escapeHtml(linkInfo.url)}"${linkTargetAttrs} data-action="open-ai">
         ${lucideIcon('arrow-up-right', 14)}<span>Test in ${escapeHtml(aiTarget.shortName)}</span>
       </a>`;

  const rawOptionHtml =
    linkInfo.isTooLong && state.rawUrl
      ? `<a class="mini-link-btn" href="${escapeHtml(buildRawFetchDeeplink(state.ai, state.rawUrl))}"${linkTargetAttrs}>
           ${lucideIcon('link', 13)}<span>Open via raw link</span>
         </a>`
      : '';

  box.innerHTML = `
    <div class="url-row">
      ${urlValueHtml}
      <button type="button" class="copy-btn" data-action="copy-share" data-copied="${String(isCopiedNow)}" ${state.shareUrl ? '' : 'disabled'}>
        ${isCopiedNow ? `${lucideIcon('check', 14)}<span>Copied</span>` : `${lucideIcon('copy', 14)}<span>Copy link</span>`}
      </button>
    </div>

    ${
      linkInfo.isTooLong
        ? `<p class="long-note">Long prompt (${finalPrompt.length} chars) — opens with 1-click copy so nothing gets truncated.</p>`
        : ''
    }

    <div class="action-row">
      ${shareBtnHtml}
      ${previewHtml}
      <button type="button" class="action-pill" data-action="open-meme">
        ${lucideIcon('image', 14)}<span>Save meme</span>
      </button>
      ${openActionHtml}
    </div>

    <details class="prompt-preview">
      <summary class="prompt-preview-summary">
        ${lucideIcon('chevron-right', 13, 'thought-chevron')}
        <span>View prompt</span>
      </summary>
      <div class="prompt-preview-body">
        <pre class="prompt-preview-code">${escapeHtml(finalPrompt)}</pre>
        <div class="prompt-preview-footer">
          <button type="button" class="mini-link-btn" data-action="copy-prompt">
            ${lucideIcon('copy', 13)}<span>Copy prompt</span>
          </button>
          ${rawOptionHtml}
        </div>
      </div>
    </details>
  `;

  const copyShareBtn = box.querySelector('[data-action="copy-share"]');
  copyShareBtn.addEventListener('click', async () => {
    if (!state.shareUrl) return;
    const ok = await copyText(state.shareUrl, 'Link copied');
    if (ok) {
      state.justCopiedUrl = state.shareUrl;
      copyShareBtn.dataset.copied = 'true';
      copyShareBtn.innerHTML = `${lucideIcon('check', 14)}<span>Copied</span>`;
      scheduleCopiedReset();
    }
  });

  const nativeShareBtn = box.querySelector('[data-action="native-share"]');
  if (nativeShareBtn) {
    nativeShareBtn.addEventListener('click', () => {
      if (!state.shareUrl) return;
      shareLink(state.shareUrl);
    });
  }

  const previewLocalBtn = box.querySelector('[data-action="preview-local"]');
  if (previewLocalBtn) {
    previewLocalBtn.addEventListener('click', () => {
      startVictimPlayback();
    });
  }

  box.querySelector('[data-action="open-meme"]').addEventListener('click', () => {
    openMemeDialog();
  });

  const smartOpenBtn = box.querySelector('[data-action="smart-open"]');
  if (smartOpenBtn) {
    smartOpenBtn.addEventListener('click', async () => {
      await copyText(finalPrompt, `Prompt copied — paste into ${aiTarget.shortName}`);
      trackEvent('ai_launched');
      if (isMobileTouch) window.location.assign(linkInfo.homeUrl);
      else window.open(linkInfo.homeUrl, '_blank', 'noopener,noreferrer');
    });
  }

  const openAiLink = box.querySelector('[data-action="open-ai"]');
  if (openAiLink) {
    openAiLink.addEventListener('click', () => trackEvent('ai_launched'));
  }

  box.querySelector('[data-action="copy-prompt"]').addEventListener('click', () => {
    copyText(finalPrompt, 'Prompt copied');
  });

  assistantRow.append(prose, box);
  els.threadView.append(userRow, assistantRow);

  if (shouldScroll) {
    els.chatViewport.scrollTop = els.chatViewport.scrollHeight;
  }
}

/* ==========================================================================
   Reusable 1:1 ChatGPT Components
   ========================================================================== */

function buildUserBubble(text, { onSaveEdit }) {
  const row = document.createElement('div');
  row.className = 'msg-user-row';

  const bubble = document.createElement('div');
  bubble.className = 'msg-user-bubble';
  bubble.textContent = text;

  const actions = document.createElement('div');
  actions.className = 'msg-user-actions';
  actions.innerHTML = `
    <button type="button" class="msg-icon-btn" data-action="copy-q" title="Copy" aria-label="Copy question">
      ${lucideIcon('copy', 15)}
    </button>
    <button type="button" class="msg-icon-btn" data-action="inline-edit" title="Edit" aria-label="Edit question">
      ${lucideIcon('pencil', 15)}
    </button>
  `;

  actions.querySelector('[data-action="copy-q"]').addEventListener('click', () => {
    copyText(text, 'Question copied');
  });

  actions.querySelector('[data-action="inline-edit"]').addEventListener('click', () => {
    cancelRedirectCountdown();
    row.innerHTML = '';
    const editor = document.createElement('form');
    editor.className = 'msg-inline-editor';

    const label = document.createElement('label');
    label.className = 'visually-hidden';
    const editorId = `inline-edit-${Date.now()}`;
    label.htmlFor = editorId;
    label.textContent = 'Edit question';

    const ta = document.createElement('textarea');
    ta.id = editorId;
    ta.className = 'msg-inline-textarea';
    ta.value = text;

    const btnRow = document.createElement('div');
    btnRow.className = 'msg-inline-actions';
    btnRow.innerHTML = `
      <button type="button" class="secondary-btn" data-action="cancel-edit">Cancel</button>
      <button type="submit" class="primary-btn">Save</button>
    `;

    ta.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        if (ev.isComposing || ev.keyCode === 229) return;
        editor.requestSubmit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        if (state.mode === 'victim') renderVictimFinishedThread(false);
        else renderCreatorResult(false);
      }
    });

    btnRow.querySelector('[data-action="cancel-edit"]').addEventListener('click', () => {
      if (state.mode === 'victim') renderVictimFinishedThread(false);
      else renderCreatorResult(false);
    });

    editor.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const updated = ta.value.trim();
      if (!updated) {
        showToast('Type a question first');
        return;
      }
      onSaveEdit(updated);
    });

    editor.append(label, ta, btnRow);
    row.appendChild(editor);
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  });

  row.append(bubble, actions);
  return row;
}

function buildThoughtDetails(durationLabel, monologueText, openByDefault = true) {
  const details = document.createElement('details');
  details.className = 'thought-details';
  if (openByDefault) details.open = true;

  const summary = document.createElement('summary');
  summary.className = 'thought-summary';
  summary.innerHTML = `
    <span>${escapeHtml(durationLabel)}</span>
    ${lucideIcon('chevron-right', 14, 'thought-chevron')}
  `;

  const body = document.createElement('div');
  body.className = 'thought-body';
  body.textContent = monologueText;

  details.append(summary, body);
  return details;
}

/* ==========================================================================
   Victim Playback Engine
   ========================================================================== */

function stopPlayback() {
  state.playbackRunId += 1;
  state.playbackPaused = false;
  state.playbackSkipRequested = false;
  cancelRedirectCountdown();
  els.fakeCursor.hidden = true;
  els.fakeCursor.classList.remove('clicking');
  els.btnSubmit.classList.remove('simulated-press');
  els.btnPlaybackPause.textContent = 'Pause';
}

function cancelRedirectCountdown() {
  if (state.countdownTimer) {
    clearInterval(state.countdownTimer);
    state.countdownTimer = null;
  }
  if (typeof state.countdownCleanup === 'function') {
    state.countdownCleanup();
    state.countdownCleanup = null;
  }
  state.countdownCancelled = true;
}

function sleepPausable(ms, runId) {
  return new Promise((resolve) => {
    let elapsed = 0;
    const step = 30;
    const tick = () => {
      if (state.playbackRunId !== runId || state.playbackSkipRequested) {
        resolve();
        return;
      }
      if (!state.playbackPaused) {
        elapsed += step;
        if (elapsed >= ms) {
          resolve();
          return;
        }
      }
      setTimeout(tick, step);
    };
    setTimeout(tick, step);
  });
}

function animateCursor(fromX, fromY, toX, toY, durationMs, runId) {
  return new Promise((resolve) => {
    const start = performance.now();
    let pausedTotal = 0;
    let pauseBegan = null;

    const frame = (now) => {
      if (state.playbackRunId !== runId || state.playbackSkipRequested) {
        resolve();
        return;
      }
      if (state.playbackPaused) {
        if (pauseBegan === null) pauseBegan = now;
        requestAnimationFrame(frame);
        return;
      } else if (pauseBegan !== null) {
        pausedTotal += now - pauseBegan;
        pauseBegan = null;
      }

      const t = Math.min(1, (now - start - pausedTotal) / durationMs);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const x = fromX + (toX - fromX) * eased;
      const y = fromY + (toY - fromY) * eased;
      els.fakeCursor.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;

      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    };

    requestAnimationFrame(frame);
  });
}

async function triggerCursorClick(runId) {
  els.fakeCursor.classList.remove('clicking');
  void els.fakeCursor.offsetWidth;
  els.fakeCursor.classList.add('clicking');
  await sleepPausable(220, runId);
  els.fakeCursor.classList.remove('clicking');
}

async function startVictimPlayback() {
  stopPlayback();
  setSidebarOpen(false);
  const runId = state.playbackRunId;
  state.mode = 'victim';
  state.victimEdited = false;
  state.counterShareUrl = '';
  state.countdownCancelled = false;

  const { steps } = getCurrentCopy();
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  els.app.dataset.mode = 'victim';
  els.app.dataset.playback = 'active';
  els.emptyState.hidden = false;
  els.threadView.hidden = true;
  els.threadView.innerHTML = '';
  els.composerShell.dataset.centered = 'true';
  els.suggestionPills.hidden = true;
  els.btnHeaderShare.hidden = true;
  els.playbackBanner.hidden = false;
  els.btnPlaybackPause.textContent = 'Pause';

  els.promptInput.value = '';
  els.promptInput.readOnly = true;
  updateDocumentTitle();
  syncComposerControls();
  syncDisclaimer(false);

  if (prefersReducedMotion) {
    els.playbackBanner.hidden = true;
    els.promptInput.readOnly = false;
    renderVictimFinishedThread(true);
    return;
  }

  els.playbackCaption.textContent = steps[0];
  const inputRect = els.promptInput.getBoundingClientRect();
  const startX = Math.min(window.innerWidth - 70, inputRect.right + 80);
  const startY = Math.min(window.innerHeight - 70, inputRect.bottom + 110);
  const targetInputX = inputRect.left + Math.min(180, inputRect.width * 0.35);
  const targetInputY = inputRect.top + inputRect.height * 0.5;

  els.fakeCursor.style.transform = `translate3d(${startX}px, ${startY}px, 0)`;
  els.fakeCursor.hidden = false;

  await sleepPausable(400, runId);
  if (state.playbackRunId !== runId) return;

  if (!state.playbackSkipRequested) {
    await animateCursor(startX, startY, targetInputX, targetInputY, 720, runId);
    if (state.playbackRunId !== runId) return;
    await triggerCursorClick(runId);
    els.promptInput.focus();
  }

  els.playbackCaption.textContent = steps[1];
  const textToType = state.question;
  const stepSize = textToType.length > 260 ? Math.ceil(textToType.length / 80) : 1;
  const stepsCount = Math.ceil(textToType.length / stepSize);
  const charDelay = Math.max(16, Math.min(48, Math.floor(1900 / Math.max(stepsCount, 1))));

  for (let i = stepSize; i <= textToType.length + stepSize - 1; i += stepSize) {
    if (state.playbackRunId !== runId) return;
    if (state.playbackSkipRequested) {
      els.promptInput.value = textToType;
      syncTextareaSizing();
      updateSubmitButtonState();
      break;
    }
    els.promptInput.value = textToType.slice(0, Math.min(i, textToType.length));
    syncTextareaSizing();
    updateSubmitButtonState();
    await sleepPausable(charDelay + Math.random() * 16, runId);
  }

  if (state.playbackRunId !== runId) return;

  els.playbackCaption.textContent = steps[2];
  const sendRect = els.btnSubmit.getBoundingClientRect();
  const targetSendX = sendRect.left + sendRect.width * 0.5;
  const targetSendY = sendRect.top + sendRect.height * 0.5;

  if (!state.playbackSkipRequested) {
    await sleepPausable(240, runId);
    await animateCursor(targetInputX, targetInputY, targetSendX, targetSendY, 560, runId);
    if (state.playbackRunId !== runId) return;
    els.btnSubmit.classList.add('simulated-press');
    await triggerCursorClick(runId);
    els.btnSubmit.classList.remove('simulated-press');
  }

  if (state.playbackRunId !== runId) return;

  els.fakeCursor.hidden = true;
  els.playbackBanner.hidden = true;
  els.promptInput.readOnly = false;
  els.promptInput.value = '';
  els.promptInput.placeholder = getVictimPlaceholder();
  syncTextareaSizing();
  updateSubmitButtonState();

  await renderVictimStreamingSequence(runId);
}

async function renderVictimStreamingSequence(runId) {
  els.emptyState.hidden = true;
  els.threadView.hidden = false;
  els.composerShell.dataset.centered = 'false';
  els.threadView.innerHTML = '';

  const userRow = buildUserBubble(state.question, {
    onSaveEdit: (newText) => handleVictimEdit(newText),
  });

  const assistantRow = document.createElement('article');
  assistantRow.className = 'msg-assistant-row';

  const thinking = document.createElement('div');
  thinking.className = 'thinking-indicator';
  thinking.innerHTML = `<span class="thinking-orb" aria-hidden="true"></span><span>Thinking...</span>`;

  assistantRow.appendChild(thinking);
  els.threadView.append(userRow, assistantRow);

  if (!state.playbackSkipRequested) {
    await sleepPausable(650, runId);
  }
  if (state.playbackRunId !== runId) return;

  renderVictimFinishedThread(true);
}

async function handleVictimEdit(newText) {
  state.question = newText;
  state.victimEdited = true;
  state.counterShareUrl = '';
  renderVictimFinishedThread(false);
  showToast('Question updated');

  const minted = await mintStealthLink({
    ...state,
    sender: '',
  });
  state.counterShareUrl = minted.shareUrl;
  if (minted.rawUrl) state.rawUrl = minted.rawUrl;
  renderVictimFinishedThread(false);
}

function renderVictimFinishedThread(startCountdown = false) {
  cancelRedirectCountdown();
  state.countdownCancelled = false;

  els.app.dataset.playback = 'done';
  els.btnHeaderShare.hidden = false;
  els.emptyState.hidden = true;
  els.threadView.hidden = false;
  els.composerShell.dataset.centered = 'false';
  els.threadView.innerHTML = '';
  updateDocumentTitle();
  syncDisclaimer(true);

  const finalPrompt = buildFinalPrompt(state.question, state.wrapper, state.customWrapper, {
    sender: getProseSender(),
    origin: getPromptOrigin(),
    network: state.network,
  });
  const linkInfo = analyzeDeeplinkLength(state.ai, finalPrompt);
  const { aiTarget, spiceObj, thought, victimLine } = getCurrentCopy();

  const userRow = buildUserBubble(state.question, {
    onSaveEdit: (newText) => handleVictimEdit(newText),
  });

  const assistantRow = document.createElement('article');
  assistantRow.className = 'msg-assistant-row';

  const details = buildThoughtDetails(spiceObj.thoughtDuration, thought, true);

  const prose = document.createElement('div');
  prose.className = 'assistant-prose';
  const p = document.createElement('p');
  p.textContent = victimLine;
  prose.appendChild(p);

  const shouldRunCountdown = startCountdown && state.autoRedirect && !linkInfo.isTooLong;

  const box = document.createElement('div');
  box.className = 'link-box';

  const isMobileTouch = window.matchMedia('(pointer: coarse)').matches;
  const linkTargetAttrs = isMobileTouch ? '' : ' target="_blank" rel="noopener noreferrer"';
  const primaryLaunchHtml = linkInfo.isTooLong
    ? `<button type="button" class="action-pill accent" data-action="smart-open">
         ${lucideIcon('copy', 15)}<span>Copy &amp; Open ${escapeHtml(aiTarget.shortName)}</span>
       </button>`
    : `<a class="action-pill accent" href="${escapeHtml(linkInfo.url)}"${linkTargetAttrs} data-action="launch-ai">
         <span>Open in ${escapeHtml(aiTarget.shortName)}</span>${lucideIcon('arrow-up-right', 15)}
       </a>`;

  const counterBtnHtml = state.victimEdited
    ? `<button type="button" class="action-pill" data-action="copy-counter" ${state.counterShareUrl ? '' : 'disabled'}>
         ${lucideIcon('send', 14)}<span>${state.counterShareUrl ? 'Send one back' : 'Creating link...'}</span>
       </button>`
    : '';

  const networkJoinUrl = state.network ? buildNetworkJoinDeeplink(state.ai, state.network) : '';
  const networkJoinPrompt = state.network ? buildNetworkJoinPrompt(state.network) : '';
  const networkJoinBtnHtml = networkJoinUrl
    ? `<a class="victim-foot-btn" href="${escapeHtml(networkJoinUrl)}"${linkTargetAttrs} data-action="join-network" title="${escapeHtml(networkJoinPrompt)}">
         ${lucideIcon('arrow-up-right', 13)}<span>Join The Network</span>
       </a>`
    : '';

  box.innerHTML = `
    ${
      shouldRunCountdown
        ? `<div class="countdown-bar-wrap" id="countdown-wrap">
             <div class="countdown-status-row">
               <span id="countdown-label">Opening ${escapeHtml(aiTarget.shortName)} in 5s...</span>
               <button type="button" class="banner-btn" data-action="countdown-toggle">Cancel</button>
             </div>
             <div class="countdown-track"><div class="countdown-fill" id="countdown-fill"></div></div>
           </div>`
        : ''
    }

    ${
      linkInfo.isTooLong
        ? `<p class="long-note">Long prompt (${finalPrompt.length} chars) — click below to copy it and open ${escapeHtml(aiTarget.shortName)}.</p>`
        : ''
    }

    <div class="action-row">
      ${primaryLaunchHtml}
      <button type="button" class="action-pill" data-action="make-own">
        ${lucideIcon('square-pen', 14)}<span>Make your own</span>
      </button>
      ${counterBtnHtml}
    </div>

    <div class="victim-foot-bar">
      <div class="victim-foot-actions">
        <button type="button" class="victim-foot-btn" data-action="open-meme">
          ${lucideIcon('image', 13)}<span>Save meme</span>
        </button>
        <button type="button" class="victim-foot-btn" data-action="toggle-prompt" aria-expanded="false" aria-controls="victim-prompt-panel">
          ${iconSvg('eye', 13)}<span>View prompt</span>
        </button>
        <button type="button" class="victim-foot-btn" data-action="replay">
          ${iconSvg('rotate-ccw', 13)}<span>Replay</span>
        </button>
        ${networkJoinBtnHtml}
      </div>
      <span class="victim-foot-origin">${escapeHtml(getPromptOrigin())}</span>
    </div>

    <div id="victim-prompt-panel" class="victim-prompt-panel" hidden>
      <pre class="prompt-preview-code">${escapeHtml(finalPrompt)}</pre>
      <div class="prompt-preview-footer">
        <button type="button" class="mini-link-btn" data-action="copy-prompt">
          ${lucideIcon('copy', 13)}<span>Copy prompt</span>
        </button>
        ${
          linkInfo.isTooLong && state.rawUrl
            ? `<a class="mini-link-btn" href="${escapeHtml(buildRawFetchDeeplink(state.ai, state.rawUrl))}"${linkTargetAttrs}>
                 ${lucideIcon('link', 13)}<span>Open via raw link</span>
               </a>`
            : ''
        }
      </div>
    </div>
  `;

  const launchAi = box.querySelector('[data-action="launch-ai"]');
  if (launchAi) {
    launchAi.addEventListener('click', () => {
      cancelRedirectCountdown();
      trackEvent('ai_launched');
    });
  }

  const smartOpen = box.querySelector('[data-action="smart-open"]');
  if (smartOpen) {
    smartOpen.addEventListener('click', async () => {
      cancelRedirectCountdown();
      await copyText(finalPrompt, `Prompt copied — paste into ${aiTarget.shortName}`);
      trackEvent('ai_launched');
      if (isMobileTouch) window.location.assign(linkInfo.homeUrl);
      else window.open(linkInfo.homeUrl, '_blank', 'noopener,noreferrer');
    });
  }

  const copyCounterBtn = box.querySelector('[data-action="copy-counter"]');
  if (copyCounterBtn) {
    copyCounterBtn.addEventListener('click', () => {
      if (!state.counterShareUrl) return;
      trackEvent('counter_roast');
      copyText(state.counterShareUrl, 'Counter-link copied');
    });
  }

  const promptToggleBtn = box.querySelector('[data-action="toggle-prompt"]');
  const promptPanel = box.querySelector('#victim-prompt-panel');
  promptToggleBtn.addEventListener('click', () => {
    cancelRedirectCountdown();
    const isHidden = promptPanel.hidden;
    promptPanel.hidden = !isHidden;
    promptToggleBtn.setAttribute('aria-expanded', String(isHidden));
  });

  box.querySelector('[data-action="copy-prompt"]').addEventListener('click', () => {
    copyText(finalPrompt, 'Prompt copied');
  });

  box.querySelector('[data-action="make-own"]').addEventListener('click', () => {
    enterCreatorEmpty();
    els.promptInput.focus();
  });

  box.querySelector('[data-action="open-meme"]').addEventListener('click', () => {
    cancelRedirectCountdown();
    openMemeDialog();
  });

  box.querySelector('[data-action="replay"]').addEventListener('click', () => {
    startVictimPlayback();
  });

  const joinNetworkLink = box.querySelector('[data-action="join-network"]');
  if (joinNetworkLink) {
    joinNetworkLink.addEventListener('click', () => {
      cancelRedirectCountdown();
    });
  }

  assistantRow.append(details, prose, box);
  els.threadView.append(userRow, assistantRow);
  els.chatViewport.scrollTop = els.chatViewport.scrollHeight;

  if (shouldRunCountdown) {
    let remaining = 5000;
    const total = 5000;
    let hoverPaused = false;
    let interactionPaused = false;
    const renderTime = performance.now();

    const wrapEl = box.querySelector('#countdown-wrap');
    const labelEl = box.querySelector('#countdown-label');
    const fillEl = box.querySelector('#countdown-fill');
    const toggleBtn = box.querySelector('[data-action="countdown-toggle"]');

    const updateCountdownLabel = () => {
      if (!labelEl) return;
      const secs = Math.max(0, Math.ceil(remaining / 1000));
      if (interactionPaused) {
        labelEl.textContent = 'Countdown paused';
        if (toggleBtn) toggleBtn.textContent = 'Resume';
      } else if (hoverPaused) {
        labelEl.textContent = `Paused while reading (${secs}s)`;
        if (toggleBtn) toggleBtn.textContent = 'Cancel';
      } else {
        labelEl.textContent =
          secs > 0
            ? `Opening ${aiTarget.shortName} in ${secs}s...`
            : `Opening ${aiTarget.shortName}...`;
        if (toggleBtn) toggleBtn.textContent = 'Cancel';
      }
    };

    const onPointerEnter = (ev) => {
      if (ev.pointerType === 'touch') return;
      hoverPaused = true;
      updateCountdownLabel();
    };
    const onPointerLeave = (ev) => {
      if (ev.pointerType === 'touch') return;
      hoverPaused = false;
      updateCountdownLabel();
    };
    const onPointerDown = (ev) => {
      if (toggleBtn && toggleBtn.contains(ev.target)) return;
      interactionPaused = true;
      updateCountdownLabel();
    };
    const onViewportScroll = () => {
      if (performance.now() - renderTime < 300) return;
      interactionPaused = true;
      updateCountdownLabel();
    };

    els.threadView.addEventListener('pointerenter', onPointerEnter);
    els.threadView.addEventListener('pointerleave', onPointerLeave);
    els.threadView.addEventListener('pointerdown', onPointerDown);
    els.chatViewport.addEventListener('scroll', onViewportScroll, { passive: true });

    state.countdownCleanup = () => {
      els.threadView.removeEventListener('pointerenter', onPointerEnter);
      els.threadView.removeEventListener('pointerleave', onPointerLeave);
      els.threadView.removeEventListener('pointerdown', onPointerDown);
      els.chatViewport.removeEventListener('scroll', onViewportScroll);
    };

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        if (interactionPaused) {
          interactionPaused = false;
          hoverPaused = false;
          updateCountdownLabel();
        } else {
          cancelRedirectCountdown();
          if (wrapEl) wrapEl.remove();
          showToast('Redirect cancelled');
        }
      });
    }

    state.countdownTimer = setInterval(() => {
      if (state.countdownCancelled) {
        cancelRedirectCountdown();
        return;
      }
      if (hoverPaused || interactionPaused) return;

      remaining -= 100;
      updateCountdownLabel();
      if (fillEl) {
        fillEl.style.transform = `scaleX(${Math.max(0, remaining / total).toFixed(3)})`;
      }
      if (remaining <= 0) {
        cancelRedirectCountdown();
        trackEvent('ai_launched');
        if (!isMobileTouch) {
          const w = window.open(linkInfo.url, '_blank', 'noopener,noreferrer');
          if (w) {
            if (wrapEl) {
              wrapEl.innerHTML = `<div class="countdown-status-row"><span>Opened in a new tab</span></div>`;
            }
            return;
          }
        }
        window.location.assign(linkInfo.url);
      }
    }, 100);
  }
}

/* ==========================================================================
   Meme Modal & Sidebar Helpers
   ========================================================================== */

function openMemeDialog() {
  const { spiceObj, thought, victimLine } = getCurrentCopy();
  renderMemeCard(els.memeCanvas, {
    theme: getEffectiveTheme(),
    question: state.question || 'how to boil water step by step',
    thoughtDuration: spiceObj.thoughtDuration,
    thoughtText: thought,
    punchline: victimLine,
    aiName: getAiDisplayBrand(state.ai),
    origin: getPromptOrigin(),
  });
  els.memeDialog.showModal();
}

function setSidebarOpen(open) {
  els.app.dataset.sidebarOpen = String(open);
  const isMobile = window.matchMedia('(max-width: 820px)').matches;
  els.sidebarBackdrop.hidden = !(open && isMobile);
}

function closeSidebarOnMobile() {
  if (window.matchMedia('(max-width: 820px)').matches) setSidebarOpen(false);
}

/* ==========================================================================
   Event Wiring
   ========================================================================== */

function wireEvents() {
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });
  }

  els.btnSidebarClose.addEventListener('click', () => setSidebarOpen(false));
  els.btnSidebarOpen.addEventListener('click', () => setSidebarOpen(true));
  els.sidebarBackdrop.addEventListener('click', () => setSidebarOpen(false));

  const goNew = () => {
    enterCreatorEmpty();
    els.promptInput.focus();
  };
  els.btnLogoHome.addEventListener('click', goNew);
  els.btnNewRoast.addEventListener('click', () => {
    goNew();
    closeSidebarOnMobile();
  });
  els.btnNewRoastTop.addEventListener('click', goNew);

  els.btnHeaderShare.addEventListener('click', () => {
    const link =
      state.mode === 'victim'
        ? state.counterShareUrl || window.location.href
        : state.shareUrl || buildLegacyQueryUrl(state);
    if (window.matchMedia('(pointer: coarse)').matches && typeof navigator.share === 'function') {
      shareLink(link);
    } else {
      copyText(link, 'Link copied');
    }
  });

  const openSettings = () => {
    syncThemeUI();
    syncProfileUI();
    els.settingsDialog.showModal();
  };
  els.btnOpenSettings.addEventListener('click', openSettings);
  els.btnHeaderSettings.addEventListener('click', openSettings);

  for (const btn of document.querySelectorAll('[data-theme-value]')) {
    btn.addEventListener('click', () => applyThemeChoice(btn.dataset.themeValue, true));
  }

  els.settingSenderName.addEventListener('input', () => {
    const val = els.settingSenderName.value.trim();
    if (val) safeSet(STORAGE_KEYS.sender, val);
    else safeRemove(STORAGE_KEYS.sender);
    if (state.mode === 'creator') state.sender = val;
    syncProfileUI();
  });

  els.settingMeatProxy.addEventListener('change', () => {
    state.meatProxyContext = els.settingMeatProxy.checked;
    safeSet(STORAGE_KEYS.meatProxy, String(state.meatProxyContext));
    syncToggleLabel(els.settingMeatProxy);
    if (state.mode === 'creator') {
      state.wrapper = state.meatProxyContext ? DEFAULT_WRAPPER_ID : 'none';
      state.customWrapper = '';
      updateLengthBadge();
      if (!els.threadView.hidden && state.question) {
        mintAndRenderCreator(false, false);
      }
    }
  });

  els.settingNetworkInvite.addEventListener('change', () => {
    state.networkInvite = els.settingNetworkInvite.checked;
    safeSet(STORAGE_KEYS.networkInvite, String(state.networkInvite));
    syncNetworkSettingsUI();
    if (state.mode === 'creator') {
      state.network = state.networkInvite ? state.networkDomain : '';
      updateLengthBadge();
      if (!els.threadView.hidden && state.question) {
        mintAndRenderCreator(false, false);
      }
    }
  });

  for (const btn of document.querySelectorAll('[data-network-domain]')) {
    btn.addEventListener('click', () => {
      const domain = normalizeNetworkDomain(btn.dataset.networkDomain);
      if (!domain) return;
      state.networkDomain = domain;
      safeSet(STORAGE_KEYS.networkDomain, domain);
      if (!state.networkInvite) {
        state.networkInvite = true;
        safeSet(STORAGE_KEYS.networkInvite, 'true');
      }
      syncNetworkSettingsUI();
      if (state.mode === 'creator') {
        state.network = state.networkDomain;
        updateLengthBadge();
        if (!els.threadView.hidden && state.question) {
          mintAndRenderCreator(false, false);
        }
      }
    });
  }

  els.settingAutoRedirect.addEventListener('change', () => {
    state.autoRedirect = els.settingAutoRedirect.checked;
    safeSet(STORAGE_KEYS.autoRedirect, String(state.autoRedirect));
    syncToggleLabel(els.settingAutoRedirect);
  });

  els.btnMemeDownload.addEventListener('click', () => {
    downloadMemeCanvas(els.memeCanvas);
    trackEvent('meme_exported');
    els.memeDialog.close();
    showToast('Meme PNG saved');
  });
  els.btnMemeCopy.addEventListener('click', async () => {
    const ok = await copyMemeCanvas(els.memeCanvas);
    if (ok) trackEvent('meme_exported');
    els.memeDialog.close();
    showToast(ok ? 'Meme image copied' : 'Use Download PNG instead');
  });

  els.promptInput.addEventListener('input', () => {
    syncTextareaSizing();
    updateSubmitButtonState();
    updateLengthBadge();
  });

  els.promptInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      els.promptForm.requestSubmit();
    }
  });

  els.promptForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (els.promptInput.readOnly) return;
    const raw = els.promptInput.value.trim();
    if (!raw) {
      showToast('Paste a question first');
      els.promptInput.focus();
      return;
    }

    const spiceObj = SPICE_MODES[normalizeSpice(state.spice)] || SPICE_MODES.passive;
    state.question = raw;
    state.sender = loadSavedSender();
    state.wrapper = state.meatProxyContext ? DEFAULT_WRAPPER_ID : 'none';
    state.customWrapper = '';
    state.network = state.networkInvite ? state.networkDomain : '';
    state.punchlineIndex = Math.floor(Math.random() * Math.max(1, spiceObj.creatorPunchlines.length));
    state.thoughtIndex = Math.floor(Math.random() * Math.max(1, spiceObj.thoughts.length));
    enterCreatorThread(false, true);
  });

  els.btnPlaybackPause.addEventListener('click', () => {
    state.playbackPaused = !state.playbackPaused;
    els.btnPlaybackPause.textContent = state.playbackPaused ? 'Resume' : 'Pause';
  });
  els.btnPlaybackSkip.addEventListener('click', () => {
    state.playbackSkipRequested = true;
    state.playbackPaused = false;
    els.btnPlaybackPause.textContent = 'Pause';
  });
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */

async function init() {
  initDialogLightDismissFallback();
  syncThemeUI();
  syncProfileUI();
  renderQuickPills();
  renderPopovers();
  renderSidebarHistory();
  wireEvents();

  const isWideDesktop = window.matchMedia('(min-width: 1024px)').matches;
  setSidebarOpen(false);

  const incoming = await resolveIncomingPayload();
  if (incoming) {
    state.shareId = incoming.id;
    state.rawUrl = incoming.rawUrl;
    state.question = incoming.question;
    state.spice = incoming.spice;
    state.ai = incoming.ai;
    state.wrapper = incoming.wrapper;
    state.customWrapper = incoming.customWrapper;
    state.network = incoming.network;
    state.autoRedirect = incoming.autoRedirect;
    state.sender = incoming.sender;
    setSidebarOpen(false);
    startVictimPlayback();
  } else {
    // Like real ChatGPT: sidebar open by default on desktop, closed on mobile/tablet.
    if (isWideDesktop) setSidebarOpen(true);
    enterCreatorEmpty();
  }
}

init();
