import { lucideIcon } from './icons.js';
import {
  AI_TARGETS,
  DEFAULT_SPICE_ID,
  DEFAULT_WRAPPER_ID,
  PROMPT_WRAPPERS,
  QUICK_PILLS,
  SIDEBAR_EXAMPLES,
  SPICE_MODES,
  analyzeDeeplinkLength,
  buildFinalPrompt,
  buildRawFetchDeeplink,
  formatTemplate,
  normalizeSpice,
} from './presets.js';
import { copyMemeCanvas, downloadMemeCanvas, renderMemeCard } from './receipt.js';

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

const state = {
  mode: 'creator',
  question: '',
  spice: DEFAULT_SPICE_ID,
  ai: 'chatgpt',
  meatProxyContext: initialMeatProxy,
  wrapper: initialMeatProxy ? DEFAULT_WRAPPER_ID : 'none',
  customWrapper: '',
  autoRedirect: safeGet(STORAGE_KEYS.autoRedirect, 'true') !== 'false',
  sender: loadSavedSender(),
  punchlineIndex: 0,
  thoughtIndex: 0,

  shareId: null,
  shareUrl: '',
  rawUrl: '',
  mintVersion: 0,
  victimEdited: false,
  counterShareUrl: '',

  playbackRunId: 0,
  playbackPaused: false,
  playbackSkipRequested: false,
  countdownTimer: null,
  countdownCancelled: false,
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
  btnHeaderMakeOwn: document.getElementById('btn-header-make-own'),

  profileAvatar: document.getElementById('profile-avatar'),
  profileName: document.getElementById('profile-name'),
  headerAvatarInitials: document.getElementById('header-avatar-initials'),

  headerBrandName: document.getElementById('header-brand-name'),
  headerModelVersion: document.getElementById('header-model-version'),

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
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      ta.remove();
    }
  }
}

async function copyText(text, successMsg = 'Copied') {
  const ok = await copyToClipboardRaw(text);
  showToast(ok ? successMsg : 'Copy failed — copy manually');
  return ok;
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
  return window.location.host || 'meatproxy.nubs.site';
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

function syncProfileUI() {
  const savedSender = loadSavedSender();
  const display = savedSender || 'MeatProxy';
  const initials = getInitials(savedSender);
  els.profileName.textContent = display;
  els.profileAvatar.textContent = initials;
  els.headerAvatarInitials.textContent = initials;
  els.settingSenderName.value = savedSender;
  els.settingMeatProxy.checked = state.meatProxyContext;
  els.settingAutoRedirect.checked = state.autoRedirect;
  syncToggleLabel(els.settingMeatProxy);
  syncToggleLabel(els.settingAutoRedirect);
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

  els.headerBrandName.textContent = aiTarget.id.startsWith('chatgpt') ? 'ChatGPT' : aiTarget.shortName;
  els.headerModelVersion.textContent = aiTarget.version;
  els.spiceChipIcon.innerHTML = lucideIcon(spiceObj.icon, 14);
  els.spiceChipLabel.textContent = spiceObj.label;

  els.heroHeading.textContent =
    state.mode === 'creator' ? spiceObj.heroHeading : 'What can I help with?';

  syncTextareaSizing();
  updateSubmitButtonState();
  updateLengthBadge();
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
  if (saved.length > 0) {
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
      btn.dataset.active = String(state.question === item.question && !els.threadView.hidden);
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
        state.autoRedirect = item.autoRedirect !== false;
        state.sender = loadSavedSender();
        state.shareId = item.shareId || null;
        state.shareUrl = item.shareUrl || '';
        state.rawUrl = item.rawUrl || '';
        enterCreatorThread(Boolean(item.shareUrl), false);
        closeSidebarOnMobile();
      });
      groupEl.appendChild(btn);
    }
    els.sidebarHistory.appendChild(groupEl);
  }

  const examplesGroup = document.createElement('div');
  examplesGroup.className = 'history-group';
  examplesGroup.innerHTML = `<div class="history-group-head"><span class="history-group-title">Examples</span></div>`;

  for (const q of SIDEBAR_EXAMPLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-item';
    btn.innerHTML = `<span class="history-item-label">${escapeHtml(q)}</span>`;
    btn.addEventListener('click', () => {
      stopPlayback();
      enterCreatorEmpty();
      els.promptInput.value = q;
      syncTextareaSizing();
      updateSubmitButtonState();
      updateLengthBadge();
      els.promptInput.focus();
      closeSidebarOnMobile();
    });
    examplesGroup.appendChild(btn);
  }

  els.sidebarHistory.appendChild(examplesGroup);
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
  state.shareId = null;
  state.shareUrl = '';
  state.rawUrl = '';
  document.title = 'ChatGPT';

  els.app.dataset.mode = 'creator';
  els.emptyState.hidden = false;
  els.threadView.hidden = true;
  els.threadView.innerHTML = '';
  els.composerShell.dataset.centered = 'true';
  els.suggestionPills.hidden = false;
  els.playbackBanner.hidden = true;
  els.btnHeaderShare.hidden = true;
  els.btnHeaderMakeOwn.hidden = true;

  els.promptInput.readOnly = false;
  els.promptInput.placeholder = "Paste the question they could've asked ChatGPT...";
  syncComposerControls();
  renderSidebarHistory();
}

function enterCreatorThread(reuseExistingUrl = false, autoCopy = false) {
  stopPlayback();
  state.mode = 'creator';
  document.title = `${state.question.slice(0, 36)} — ChatGPT`;

  els.app.dataset.mode = 'creator';
  els.emptyState.hidden = true;
  els.threadView.hidden = false;
  els.composerShell.dataset.centered = 'false';
  els.suggestionPills.hidden = true;
  els.playbackBanner.hidden = true;
  els.btnHeaderShare.hidden = false;
  els.btnHeaderMakeOwn.hidden = true;

  els.promptInput.readOnly = false;
  els.promptInput.value = '';
  els.promptInput.placeholder = 'Paste another question...';
  syncComposerControls();

  if (reuseExistingUrl && state.shareUrl) {
    renderCreatorResult(true);
  } else {
    mintAndRenderCreator(true, autoCopy);
  }
}

async function mintAndRenderCreator(shouldScroll = true, autoCopy = false) {
  const version = ++state.mintVersion;
  state.shareId = null;
  state.shareUrl = '';
  state.rawUrl = '';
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
    autoRedirect: state.autoRedirect,
    shareId: state.shareId,
    shareUrl: state.shareUrl,
    rawUrl: state.rawUrl,
  });

  renderCreatorResult(false);

  if (autoCopy && state.shareUrl) {
    const copied = await copyToClipboardRaw(state.shareUrl);
    showToast(copied ? 'Link copied' : 'Link ready');
  }
}

function renderCreatorResult(shouldScroll = true) {
  document.title = `${state.question.slice(0, 36)} — ChatGPT`;
  const finalPrompt = buildFinalPrompt(state.question, state.wrapper, state.customWrapper, {
    sender: getProseSender(),
    origin: getPromptOrigin(),
  });
  const linkInfo = analyzeDeeplinkLength(state.ai, finalPrompt);
  const { aiTarget, spiceObj, thought, creatorLine } = getCurrentCopy();

  els.threadView.innerHTML = '';

  const userRow = buildUserBubble(state.question, {
    onSaveEdit: (newText) => {
      state.question = newText;
      mintAndRenderCreator(false, true);
    },
  });

  const assistantRow = document.createElement('article');
  assistantRow.className = 'msg-assistant-row';

  const details = buildThoughtDetails(spiceObj.thoughtDuration, thought, false);

  const prose = document.createElement('div');
  prose.className = 'assistant-prose';
  const p = document.createElement('p');
  p.textContent = creatorLine;
  prose.appendChild(p);

  const box = document.createElement('div');
  box.className = 'link-box';

  const isMobileTouch = window.matchMedia('(pointer: coarse)').matches;
  const linkTargetAttrs = isMobileTouch ? '' : ' target="_blank" rel="noopener noreferrer"';

  const urlValueHtml = state.shareUrl
    ? `<a class="url-value" href="${escapeHtml(state.shareUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(state.shareUrl)}">${escapeHtml(state.shareUrl)}</a>`
    : `<span class="url-value">Creating link...</span>`;

  const openActionHtml = linkInfo.isTooLong
    ? `<button type="button" class="action-pill" data-action="smart-open">
         ${lucideIcon('copy', 14)}<span>Copy &amp; Open</span>
       </button>`
    : `<a class="action-pill" href="${escapeHtml(linkInfo.url)}"${linkTargetAttrs} data-action="open-ai">
         ${lucideIcon('arrow-up-right', 14)}<span>Open</span>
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
      <button type="button" class="copy-btn" data-action="copy-share" ${state.shareUrl ? '' : 'disabled'}>
        ${lucideIcon('copy', 14)}<span>Copy link</span>
      </button>
    </div>

    ${
      linkInfo.isTooLong
        ? `<p class="long-note">Long prompt (${finalPrompt.length} chars) — opens with 1-click copy so nothing gets truncated.</p>`
        : ''
    }

    <div class="action-row">
      ${openActionHtml}
      <button type="button" class="action-pill" data-action="new-link">
        ${lucideIcon('square-pen', 14)}<span>New link</span>
      </button>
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

  box.querySelector('[data-action="copy-share"]').addEventListener('click', () => {
    if (!state.shareUrl) return;
    copyText(state.shareUrl, 'Link copied');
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

  box.querySelector('[data-action="new-link"]').addEventListener('click', () => {
    enterCreatorEmpty();
    els.promptInput.focus();
  });

  box.querySelector('[data-action="copy-prompt"]').addEventListener('click', () => {
    copyText(finalPrompt, 'Prompt copied');
  });

  assistantRow.append(details, prose, box);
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
  const runId = state.playbackRunId;
  state.mode = 'victim';
  state.victimEdited = false;
  state.counterShareUrl = '';
  state.countdownCancelled = false;
  document.title = 'ChatGPT';

  const { steps } = getCurrentCopy();
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  els.app.dataset.mode = 'victim';
  els.emptyState.hidden = false;
  els.threadView.hidden = true;
  els.threadView.innerHTML = '';
  els.composerShell.dataset.centered = 'true';
  els.suggestionPills.hidden = true;
  els.btnHeaderShare.hidden = false;
  els.btnHeaderMakeOwn.hidden = false;
  els.playbackBanner.hidden = false;
  els.btnPlaybackPause.textContent = 'Pause';

  els.promptInput.value = '';
  els.promptInput.readOnly = true;
  els.promptInput.placeholder = 'Ask anything';
  syncComposerControls();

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
  els.promptInput.placeholder = 'Ask anything';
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

  renderVictimFinishedThread(!state.playbackSkipRequested);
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

  els.emptyState.hidden = true;
  els.threadView.hidden = false;
  els.composerShell.dataset.centered = 'false';
  els.threadView.innerHTML = '';

  const finalPrompt = buildFinalPrompt(state.question, state.wrapper, state.customWrapper, {
    sender: getProseSender(),
    origin: getPromptOrigin(),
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
    ? `<button type="button" class="action-pill primary" data-action="copy-counter" ${state.counterShareUrl ? '' : 'disabled'}>
         ${lucideIcon('send', 14)}<span>${state.counterShareUrl ? 'Send one back' : 'Creating link...'}</span>
       </button>`
    : '';

  box.innerHTML = `
    ${
      shouldRunCountdown
        ? `<div class="countdown-bar-wrap" id="countdown-wrap">
             <div class="countdown-status-row">
               <span id="countdown-label">Opening ${escapeHtml(aiTarget.shortName)} in 5s...</span>
               <button type="button" class="banner-btn" data-action="cancel-redirect">Cancel</button>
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
      ${counterBtnHtml}
      <button type="button" class="action-pill" data-action="make-own">
        ${lucideIcon('square-pen', 14)}<span>Make your own</span>
      </button>
      <button type="button" class="action-pill" data-action="open-meme">
        ${lucideIcon('image', 14)}<span>Save meme</span>
      </button>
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
          ${
            linkInfo.isTooLong && state.rawUrl
              ? `<a class="mini-link-btn" href="${escapeHtml(buildRawFetchDeeplink(state.ai, state.rawUrl))}"${linkTargetAttrs}>
                   ${lucideIcon('link', 13)}<span>Open via raw link</span>
                 </a>`
              : ''
          }
        </div>
      </div>
    </details>

    <div class="viral-foot">
      <span>Sent via ${escapeHtml(getPromptOrigin())}</span>
      <button type="button" class="viral-foot-link" data-action="replay">Replay</button>
    </div>
  `;

  const cancelBtn = box.querySelector('[data-action="cancel-redirect"]');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      cancelRedirectCountdown();
      const wrap = box.querySelector('#countdown-wrap');
      if (wrap) wrap.remove();
      showToast('Redirect cancelled');
    });
  }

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

  assistantRow.append(details, prose, box);
  els.threadView.append(userRow, assistantRow);
  els.chatViewport.scrollTop = els.chatViewport.scrollHeight;

  if (shouldRunCountdown) {
    let remaining = 5000;
    const total = 5000;
    const labelEl = box.querySelector('#countdown-label');
    const fillEl = box.querySelector('#countdown-fill');

    state.countdownTimer = setInterval(() => {
      if (state.countdownCancelled) {
        clearInterval(state.countdownTimer);
        state.countdownTimer = null;
        return;
      }
      remaining -= 100;
      const secs = Math.max(0, Math.ceil(remaining / 1000));
      if (labelEl) {
        labelEl.textContent =
          secs > 0
            ? `Opening ${aiTarget.shortName} in ${secs}s...`
            : `Opening ${aiTarget.shortName}...`;
      }
      if (fillEl) {
        fillEl.style.transform = `scaleX(${Math.max(0, remaining / total).toFixed(3)})`;
      }
      if (remaining <= 0) {
        clearInterval(state.countdownTimer);
        state.countdownTimer = null;
        trackEvent('ai_launched');
        window.location.assign(linkInfo.url);
      }
    }, 100);
  }
}

/* ==========================================================================
   Meme Modal & Sidebar Helpers
   ========================================================================== */

function openMemeDialog() {
  const { aiTarget, spiceObj, thought, victimLine } = getCurrentCopy();
  renderMemeCard(els.memeCanvas, {
    theme: getEffectiveTheme(),
    question: state.question || 'how to boil water step by step',
    thoughtDuration: spiceObj.thoughtDuration,
    thoughtText: thought,
    punchline: victimLine,
    aiName: aiTarget.shortName,
    modelVersion: aiTarget.version,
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
    copyText(link, 'Link copied');
  });
  els.btnHeaderMakeOwn.addEventListener('click', goNew);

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

    state.question = raw;
    state.sender = loadSavedSender();
    state.wrapper = state.meatProxyContext ? DEFAULT_WRAPPER_ID : 'none';
    state.customWrapper = '';
    state.punchlineIndex = Math.floor(Math.random() * 2);
    state.thoughtIndex = Math.floor(Math.random() * 2);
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

  if (window.matchMedia('(max-width: 820px)').matches) {
    setSidebarOpen(false);
  }

  const incoming = await resolveIncomingPayload();
  if (incoming) {
    state.shareId = incoming.id;
    state.rawUrl = incoming.rawUrl;
    state.question = incoming.question;
    state.spice = incoming.spice;
    state.ai = incoming.ai;
    state.wrapper = incoming.wrapper;
    state.customWrapper = incoming.customWrapper;
    state.autoRedirect = incoming.autoRedirect;
    state.sender = incoming.sender;
    syncComposerControls();
    startVictimPlayback();
  } else {
    enterCreatorEmpty();
  }
}

init();
