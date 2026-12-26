// KBfit front-end application.
// Everything here runs in the visitor's browser. No images are ever sent anywhere.

import { CONFIG } from './config.js';
import { LICENSE_PUBLIC_JWK } from './license-key.js';
import { LICENSE_PREFIX, licenseBodyFromInput, verifyLicense } from './license.js';
import {
  applyI18n,
  formatDate,
  normalizeLang,
  setActiveLang,
  t
} from './i18n.js';
import {
  CompressionError,
  canEncodeWebp,
  compressImage,
  decodeImageFile,
  formatBytes
} from './compress.js';
import { createZipBlob } from './zip.js';
import { applySupportLinks } from './support.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const els = {
  langToggle: $('#langToggle'),
  headerProBtn: $('#headerProBtn'),
  headerProLabel: $('#headerProLabel'),
  headerPrice: $('#headerProBtn .price-inline'),
  toolCard: $('.tool-card'),
  kbInput: $('#kbInput'),
  presetChips: $('#presetChips'),
  formatGroup: $('#formatGroup'),
  maxWidthInput: $('#maxWidthInput'),
  maxHeightInput: $('#maxHeightInput'),
  fineTune: $('#fineTune'),
  dropzone: $('#dropzone'),
  emptyState: $('#emptyState'),
  workState: $('#workState'),
  fileInput: $('#fileInput'),
  resultList: $('#resultList'),
  resultRowTemplate: $('#resultRowTemplate'),
  summaryTitle: $('#summaryTitle'),
  summaryMeta: $('#summaryMeta'),
  zipBtn: $('#zipBtn'),
  zipBtnLabel: $('#zipBtnLabel'),
  addMoreBtn: $('#addMoreBtn'),
  clearAllBtn: $('#clearAllBtn'),
  batchUsage: $('#batchUsage'),
  toastRegion: $('#toastRegion'),
  proCheckoutBtn: $('#proCheckoutBtn'),
  proActiveNote: $('#proActiveNote'),
  activateLink: $('#activateLink'),
  upgradeDialog: $('#upgradeDialog'),
  upgradeTitle: $('#upgradeTitle'),
  upgradeBody: $('#upgradeBody'),
  payMethods: $('#payMethods'),
  payTabWechat: $('#payTabWechat'),
  payTabCard: $('#payTabCard'),
  wechatPanel: $('#wechatPanel'),
  cardPanel: $('#cardPanel'),
  wechatQrImage: $('#wechatQrImage'),
  wechatOrderCode: $('#wechatOrderCode'),
  wechatCopyBtn: $('#wechatCopyBtn'),
  wechatSubmitLink: $('#wechatSubmitLink'),
  checkoutStatus: $('#checkoutStatus'),
  checkoutBtn: $('#checkoutBtn'),
  upgradeActivateBtn: $('#upgradeActivateBtn'),
  activateDialog: $('#activateDialog'),
  activateForm: $('#activateForm'),
  licenseInput: $('#licenseInput'),
  activateStatus: $('#activateStatus'),
  activateHint: $('#activateHint'),
  accountDialog: $('#accountDialog'),
  accountKey: $('#accountKey'),
  accountIssued: $('#accountIssued'),
  accountOrder: $('#accountOrder'),
  accountCopyBtn: $('#accountCopyBtn'),
  accountDeactivateBtn: $('#accountDeactivateBtn'),
  year: $('#year')
};

const state = {
  lang: 'en',
  pro: false,
  license: null,
  targetKb: CONFIG.target.defaultKb,
  format: 'image/jpeg',
  maxWidth: null,
  maxHeight: null,
  images: [],
  nextId: 1,
  runVersion: 0,
  workerRunning: false,
  zipBusy: false,
  checkoutBusy: false,
  webpSupported: true,
  payMethod: 'wechat'
};

let settingsTimer = null;
let wechatOrder = null;

// ---------------------------------------------------------------------------
// Tiny storage helpers (localStorage can be disabled, so never let it throw)
// ---------------------------------------------------------------------------

const storage = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
};

function isIntegerInRange(value, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
}

function parseDimension(value) {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= 30000 ? number : undefined;
}

function loadPrefsIntoState() {
  let prefs = null;
  try {
    prefs = JSON.parse(storage.get(CONFIG.storage.prefs) || 'null');
  } catch {
    prefs = null;
  }
  if (prefs && typeof prefs === 'object') {
    if (isIntegerInRange(prefs.targetKb, CONFIG.target.minKb, CONFIG.target.maxKb)) {
      state.targetKb = Number(prefs.targetKb);
    }
    if (prefs.format === 'image/jpeg' || prefs.format === 'image/webp') state.format = prefs.format;
    const width = parseDimension(prefs.maxWidth);
    const height = parseDimension(prefs.maxHeight);
    state.maxWidth = width ?? null;
    state.maxHeight = height ?? null;
  }

  // A guide page links to /?kb=200#tool — let the query string win.
  const params = new URLSearchParams(window.location.search);
  if (params.has('kb')) {
    const kb = Number(params.get('kb'));
    if (isIntegerInRange(kb, CONFIG.target.minKb, CONFIG.target.maxKb)) state.targetKb = kb;
  }
}

function savePrefs() {
  storage.set(
    CONFIG.storage.prefs,
    JSON.stringify({
      targetKb: state.targetKb,
      format: state.format,
      maxWidth: state.maxWidth,
      maxHeight: state.maxHeight
    })
  );
}

// ---------------------------------------------------------------------------
// Language + static copy
// ---------------------------------------------------------------------------

function pickInitialLang() {
  const params = new URLSearchParams(window.location.search);
  if (params.has('lang')) return normalizeLang(params.get('lang'));
  const saved = storage.get(CONFIG.storage.lang);
  if (saved === 'en' || saved === 'zh') return saved;
  const navigatorLang =
    navigator.language || (Array.isArray(navigator.languages) && navigator.languages[0]) || 'en';
  return normalizeLang(navigatorLang);
}

function updateMeta() {
  document.title = t('meta.title');
  const description = $('meta[name="description"]');
  if (description) description.setAttribute('content', t('meta.description'));
  const ogTitle = $('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute('content', t('meta.title'));
  const ogDesc = $('meta[property="og:description"]');
  if (ogDesc) ogDesc.setAttribute('content', t('meta.description'));
}

function setLanguage(lang, { persist = true } = {}) {
  state.lang = setActiveLang(lang);
  document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
  applyI18n(document);
  if (persist) storage.set(CONFIG.storage.lang, state.lang);
  updateMeta();
  refreshDynamicCopy();
}

const WECHAT_ORDER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createWechatOrderCode() {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  let chars = '';
  for (let i = 0; i < bytes.length; i += 1) {
    chars += WECHAT_ORDER_ALPHABET[bytes[i] % WECHAT_ORDER_ALPHABET.length];
  }
  return `KBFIT-WX-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

function getWechatOrder() {
  if (wechatOrder) return wechatOrder;
  const ttlDays = Number(CONFIG.wechatPay?.orderTtlDays) || 7;
  try {
    const saved = JSON.parse(storage.get(CONFIG.storage.wechatOrder) || 'null');
    if (
      saved &&
      typeof saved.code === 'string' &&
      /^KBFIT-WX-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(saved.code) &&
      Date.now() - Number(saved.createdAt || 0) < ttlDays * 86_400_000
    ) {
      wechatOrder = saved;
      return wechatOrder;
    }
  } catch {
    /* create a fresh order reference below */
  }
  wechatOrder = { code: createWechatOrderCode(), createdAt: Date.now() };
  storage.set(CONFIG.storage.wechatOrder, JSON.stringify(wechatOrder));
  return wechatOrder;
}

function clearWechatOrder() {
  wechatOrder = null;
  storage.remove(CONFIG.storage.wechatOrder);
}

function buildWechatIssueUrl(code) {
  const support = String(CONFIG.supportUrl || '').trim().replace(/\/+$/, '');
  const title = t('wechat.issueTitle', { code });
  const body = [
    `${t('wechat.orderLabel')}: ${code}`,
    `${t('wechat.timeLabel')}: `,
    '',
    t('wechat.issueNote')
  ].join('\n');
  if (/\/issues$/i.test(support)) {
    return `${support}/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }
  if (support) return support;
  return `mailto:${CONFIG.supportEmail}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

function renderWechatPayment() {
  const order = getWechatOrder();
  if (els.wechatOrderCode) els.wechatOrderCode.textContent = order.code;
  if (els.wechatSubmitLink) els.wechatSubmitLink.href = buildWechatIssueUrl(order.code);
  if (els.wechatQrImage) {
    els.wechatQrImage.alt = t('wechat.qrAlt');
    const qrImage = (CONFIG.wechatPay && CONFIG.wechatPay.qrImage) || 'img/wechat-pay-qr.webp';
    if (els.wechatQrImage.getAttribute('src') !== qrImage) els.wechatQrImage.src = qrImage;
  }
}

function selectPayMethod(method) {
  const wechatAvailable = Boolean(CONFIG.wechatPay && CONFIG.wechatPay.enabled);
  state.payMethod = method === 'card' || !wechatAvailable ? 'card' : 'wechat';
  const card = state.payMethod === 'card';
  els.payTabWechat.classList.toggle('is-active', !card);
  els.payTabWechat.setAttribute('aria-pressed', String(!card));
  els.payTabCard.classList.toggle('is-active', card);
  els.payTabCard.setAttribute('aria-pressed', String(card));
  els.wechatPanel.hidden = card;
  els.cardPanel.hidden = !card;
}

function refreshDynamicCopy() {
  $$('[data-price]').forEach((element) => {
    element.textContent = CONFIG.price.display;
  });
  $$('[data-wechat-price]').forEach((element) => {
    element.textContent = (CONFIG.wechatPay && CONFIG.wechatPay.display) || '¥39';
  });
  const wechatAvailable = Boolean(CONFIG.wechatPay && CONFIG.wechatPay.enabled);
  if (els.payTabWechat) els.payTabWechat.hidden = !wechatAvailable;
  if (els.payMethods) els.payMethods.classList.toggle('pay-methods-single', !wechatAvailable);
  const contact = applySupportLinks(document);
  els.upgradeTitle.textContent = t('upgrade.title', {
    limit: CONFIG.limits.freeBatch
  });
  els.upgradeBody.textContent = t('upgrade.body', {
    limit: CONFIG.limits.freeBatch,
    pro: CONFIG.limits.proBatch
  });
  els.activateHint.textContent = t('activate.hint', { contact: contact.label });
  els.year.textContent = String(new Date().getFullYear());
  renderWechatPayment();

  const webpBtn = els.formatGroup.querySelector('[data-format="image/webp"]');
  if (webpBtn) {
    webpBtn.disabled = !state.webpSupported;
    webpBtn.title = state.webpSupported ? '' : t('tool.webpUnavailable');
  }

  renderProUi();
  renderUsage();
  renderSummary();
  if (els.accountDialog.open) renderAccountInfo();
}

function renderProUi() {
  document.body.classList.toggle('is-pro', state.pro);
  els.headerProBtn.classList.toggle('is-pro', state.pro);
  els.headerProLabel.textContent = state.pro ? t('nav.proActive') : t('nav.getPro');
  if (els.headerPrice) els.headerPrice.hidden = state.pro;
  els.proActiveNote.hidden = !state.pro;
  els.proCheckoutBtn.hidden = state.pro;
  els.activateLink.hidden = state.pro;
}

function renderUsage() {
  const limit = state.pro ? CONFIG.limits.proBatch : CONFIG.limits.freeBatch;
  els.batchUsage.textContent = t(state.pro ? 'tool.usagePro' : 'tool.usageFree', {
    n: state.images.length,
    limit
  });
}

function renderZipButton() {
  const ready = state.images.filter((entry) => entry.status === 'done' && entry.result).length;
  const pending = state.images.some(
    (entry) => entry.status === 'queued' || entry.status === 'working'
  );
  els.zipBtnLabel.textContent = t(state.zipBusy ? 'tool.zipBusy' : 'tool.zipBtn');
  els.zipBtn.disabled = state.zipBusy || (state.pro && (pending || ready === 0));
}

function renderSummary() {
  if (!state.images.length) {
    els.summaryTitle.textContent = '';
    els.summaryMeta.textContent = '';
    renderZipButton();
    return;
  }
  const total = state.images.length;
  const done = state.images.filter((entry) => entry.status === 'done' && entry.result);
  const failed = state.images.filter((entry) => entry.status === 'error');
  const pending = state.images.filter(
    (entry) => entry.status === 'queued' || entry.status === 'working'
  );

  if (pending.length) {
    els.summaryTitle.textContent = t('tool.summaryWorking');
    els.summaryMeta.textContent = t('tool.summaryProgress', {
      done: done.length,
      total
    });
  } else if (failed.length) {
    els.summaryTitle.textContent = t('tool.summaryAttention');
    const parts = [];
    if (done.length) parts.push(t('tool.summaryProgress', { done: done.length, total }));
    parts.push(t('tool.summaryErrors', { n: failed.length }));
    els.summaryMeta.textContent = parts.join(' · ');
  } else {
    els.summaryTitle.textContent = t('tool.summaryReady', { n: done.length });
    const compressed = done.filter(
      (entry) => !entry.result.alreadyFits && entry.result.bytes < entry.size
    );
    const alreadyCount = done.filter((entry) => entry.result.alreadyFits).length;
    const saved = compressed.reduce(
      (sum, entry) => sum + (entry.size - entry.result.bytes),
      0
    );
    const base = compressed.reduce((sum, entry) => sum + entry.size, 0);
    const parts = [];
    if (saved > 0 && base > 0) {
      parts.push(
        t('tool.summarySaved', {
          size: formatBytes(saved),
          percent: Math.max(1, Math.round((saved / base) * 100))
        })
      );
    }
    if (alreadyCount > 0) {
      parts.push(t('tool.summaryAlreadyCount', { n: alreadyCount }));
    }
    if (!parts.length) parts.push(t('tool.summaryAlready'));
    els.summaryMeta.textContent = parts.join(' · ');
  }
  renderZipButton();
}

// ---------------------------------------------------------------------------
// To-dos: toasts, dialogs, status lines
// ---------------------------------------------------------------------------

function showToast(message, kind = '') {
  if (!message) return;
  while (els.toastRegion.children.length >= 3) {
    els.toastRegion.firstElementChild.remove();
  }
  const toast = document.createElement('div');
  toast.className = `toast${kind === 'error' ? ' is-error' : ''}`;
  toast.textContent = message;
  els.toastRegion.appendChild(toast);
  window.setTimeout(() => {
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 300);
  }, kind === 'error' ? 4800 : 3500);
}

function setFormStatus(element, message, kind = '') {
  element.textContent = message || '';
  element.classList.toggle('is-error', kind === 'error');
  element.classList.toggle('is-success', kind === 'success');
}

function showDialog(dialog) {
  if (!dialog || dialog.open) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function closeDialog(dialog) {
  if (!dialog || !dialog.open) return;
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

function openUpgradeDialog() {
  if (state.pro) return;
  if (els.upgradeDialog.open) return;
  setFormStatus(els.checkoutStatus, '');
  renderWechatPayment();
  selectPayMethod(CONFIG.wechatPay && CONFIG.wechatPay.enabled ? 'wechat' : 'card');
  showDialog(els.upgradeDialog);
}

function openActivateDialog() {
  setFormStatus(els.activateStatus, '');
  showDialog(els.activateDialog);
  window.setTimeout(() => els.licenseInput.focus(), 50);
}

function openAccountDialog() {
  if (!state.pro || !state.license) return;
  renderAccountInfo();
  showDialog(els.accountDialog);
}

function renderAccountInfo() {
  if (!state.license) return;
  els.accountKey.textContent = state.license.key;
  els.accountIssued.textContent = t('account.issued', {
    date: formatDate(state.license.data.issuedAt)
  });
  els.accountOrder.textContent = t('account.order', {
    id: state.license.data.orderId
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-1000px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Controls + preferences
// ---------------------------------------------------------------------------

function highlightTargetChips() {
  for (const button of els.presetChips.querySelectorAll('.chip')) {
    const active = Number(button.dataset.kb) === state.targetKb;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}

function highlightFormats() {
  for (const button of els.formatGroup.querySelectorAll('.seg-btn')) {
    const active = button.dataset.format === state.format;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}

function syncControls() {
  els.kbInput.value = String(state.targetKb);
  els.maxWidthInput.value = state.maxWidth === null ? '' : String(state.maxWidth);
  els.maxHeightInput.value = state.maxHeight === null ? '' : String(state.maxHeight);
  highlightTargetChips();
  highlightFormats();
}

function scheduleQueue(delay = 280) {
  window.clearTimeout(settingsTimer);
  settingsTimer = window.setTimeout(() => {
    settingsTimer = null;
    if (state.images.length) queueAll();
  }, delay);
}

function queueAll() {
  window.clearTimeout(settingsTimer);
  settingsTimer = null;
  state.runVersion += 1;
  const version = state.runVersion;
  for (const entry of state.images) {
    disposeResult(entry);
    entry.status = 'queued';
    entry.errorCode = null;
    entry.errorKb = null;
    entry.runVersion = version;
    renderRow(entry);
  }
  renderSummary();
  renderUsage();
  ensureWorker();
}

// ---------------------------------------------------------------------------
// Files + rows
// ---------------------------------------------------------------------------

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/jpg']);
const EXTENSION_RE = /\.(jpe?g|png|webp)$/i;
const MAX_FILE_BYTES = CONFIG.limits.maxFileMB * 1_000_000;

function isAcceptableFile(file) {
  if (ACCEPTED_TYPES.has(file.type)) return true;
  if (
    EXTENSION_RE.test(file.name) &&
    (file.type === '' || file.type === 'application/octet-stream')
  ) {
    return true;
  }
  return false;
}

function updateWorkspaceVisibility() {
  const hasImages = state.images.length > 0;
  els.emptyState.hidden = hasImages;
  els.workState.hidden = !hasImages;
}

function addFiles(fileList) {
  const incoming = Array.from(fileList || []);
  if (!incoming.length) return;
  const valid = [];
  let skipped = 0;
  let duplicates = 0;
  const seen = new Set(state.images.map((entry) => entry.key));

  for (const file of incoming) {
    if (!isAcceptableFile(file) || file.size === 0 || file.size > MAX_FILE_BYTES) {
      skipped += 1;
      continue;
    }
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    valid.push({ file, key });
  }

  if (skipped) {
    showToast(t('toast.skipped', { n: skipped, mb: CONFIG.limits.maxFileMB }), 'error');
  }
  if (duplicates) showToast(t('toast.duplicate'));
  if (!valid.length) return;

  const limit = state.pro ? CONFIG.limits.proBatch : CONFIG.limits.freeBatch;
  const available = Math.max(0, limit - state.images.length);
  if (available === 0) {
    if (state.pro) showToast(t('toast.proLimit', { limit }), 'error');
    else openUpgradeDialog();
    return;
  }

  const accepted = valid.slice(0, available);
  for (const item of accepted) addEntry(item.file, item.key);
  if (accepted.length) {
    updateWorkspaceVisibility();
    ensureWorker();
  }

  const leftover = valid.length - accepted.length;
  if (leftover > 0) {
    if (state.pro) {
      showToast(t('toast.proLimit', { limit }), 'error');
    } else {
      showToast(t('toast.someAdded', { added: accepted.length, limit }));
      openUpgradeDialog();
    }
  }
}

function addEntry(file, key) {
  const entry = {
    id: `image-${state.nextId++}`,
    file,
    key,
    name: file.name,
    size: file.size,
    previewUrl: URL.createObjectURL(file),
    status: 'queued',
    result: null,
    errorCode: null,
    errorKb: null,
    runVersion: state.runVersion,
    row: null
  };
  state.images.push(entry);
  createRow(entry);
  renderRow(entry);
}

function createRow(entry) {
  const fragment = els.resultRowTemplate.content.cloneNode(true);
  const root = fragment.querySelector('.result-row');
  const row = {
    root,
    thumb: $('.thumb', root),
    name: $('.result-name', root),
    detail: $('.result-detail', root),
    meterFill: $('.result-meter span', root),
    chip: $('.result-chip', root),
    downloadBtn: $('.download-btn', root),
    removeBtn: $('.remove-btn', root)
  };
  row.name.textContent = entry.name;
  row.name.title = entry.name;
  row.root.dataset.id = entry.id;
  row.downloadBtn.hidden = true;
  row.downloadBtn.addEventListener('click', () => downloadEntry(entry));
  row.removeBtn.addEventListener('click', () => removeEntry(entry));
  row.thumb.src = entry.previewUrl;
  row.thumb.alt = '';
  entry.row = row;
  els.resultList.appendChild(fragment);
}

function rowErrorText(entry) {
  const kb = entry.errorKb ?? state.targetKb;
  switch (entry.errorCode) {
    case 'target_too_small':
      return t('row.errorTarget', { kb });
    case 'decode_failed':
    case 'canvas_unavailable':
      return t('row.errorDecode');
    case 'too_many_pixels':
      return t('row.errorPixels');
    case 'webp_unsupported':
      return t('row.errorWebp');
    default:
      return t('row.errorGeneric');
  }
}

function renderRow(entry) {
  const { row } = entry;
  if (!row) return;
  row.root.classList.remove(
    'is-queued',
    'is-working',
    'is-done',
    'is-error',
    'is-already',
    'is-compressed'
  );
  row.root.classList.add(`is-${entry.status}`);
  if (entry.status === 'working') row.root.setAttribute('aria-busy', 'true');
  else row.root.removeAttribute('aria-busy');

  const ready = entry.status === 'done' && entry.result;
  const result = entry.result;
  row.downloadBtn.hidden = !ready;
  row.downloadBtn.disabled = !ready;
  row.removeBtn.setAttribute('aria-label', t('row.removeAria', { name: entry.name }));
  row.downloadBtn.setAttribute('aria-label', t('row.downloadAria', { name: entry.name }));

  if (entry.status === 'queued') {
    row.detail.textContent = t('row.queued');
    row.chip.textContent = '…';
    row.meterFill.style.width = '0%';
  } else if (entry.status === 'working') {
    row.detail.textContent = t('row.working');
    row.chip.textContent = '…';
    row.meterFill.style.width = '36%';
  } else if (entry.status === 'error') {
    row.detail.textContent = rowErrorText(entry);
    row.chip.textContent = t('row.failed');
    row.meterFill.style.width = '0%';
  } else if (ready) {
    const kb = result.targetKb ?? Math.round(result.targetBytes / CONFIG.target.bytesPerKb);
    if (result.alreadyFits) {
      row.root.classList.add('is-already');
      row.detail.textContent = t('row.already', {
        size: formatBytes(entry.size),
        kb
      });
      row.chip.textContent = t('row.fits');
      row.meterFill.style.width = '100%';
    } else {
      row.root.classList.add('is-compressed');
      const quality = result.quality !== null ? Math.round(result.quality * 100) : 0;
      row.detail.textContent = t(result.autoResized ? 'row.doneResized' : 'row.done', {
        from: formatBytes(entry.size),
        to: formatBytes(result.bytes),
        w: result.width,
        h: result.height,
        q: quality
      });
      if (result.bytes < entry.size) {
        const percent = Math.max(1, Math.round((1 - result.bytes / entry.size) * 100));
        row.chip.textContent = t('row.savedPercent', { percent });
      } else {
        row.chip.textContent = t('row.fits');
      }
      const ratio = Math.max(2, Math.min(100, Math.round((result.bytes / entry.size) * 100)));
      row.meterFill.style.width = `${ratio}%`;
    }
  }

  const thumbSrc = ready ? result.url : entry.previewUrl;
  if (row.thumb.getAttribute('src') !== thumbSrc) row.thumb.src = thumbSrc;
}

function disposeResult(entry) {
  if (entry.result?.url && entry.result.url !== entry.previewUrl) {
    try {
      URL.revokeObjectURL(entry.result.url);
    } catch {
      /* ignore */
    }
  }
  entry.result = null;
}

function removeEntry(entry) {
  const index = state.images.indexOf(entry);
  if (index === -1) return;
  disposeResult(entry);
  try {
    URL.revokeObjectURL(entry.previewUrl);
  } catch {
    /* ignore */
  }
  state.images.splice(index, 1);
  entry.row?.root.remove();
  updateWorkspaceVisibility();
  renderUsage();
  renderSummary();
}

function clearAll() {
  window.clearTimeout(settingsTimer);
  settingsTimer = null;
  state.runVersion += 1;
  for (const entry of state.images) {
    disposeResult(entry);
    try {
      URL.revokeObjectURL(entry.previewUrl);
    } catch {
      /* ignore */
    }
  }
  state.images = [];
  els.resultList.replaceChildren();
  els.fileInput.value = '';
  updateWorkspaceVisibility();
  renderUsage();
  renderSummary();
}

// ---------------------------------------------------------------------------
// Compression worker (sequential; stale jobs are safely discarded)
// ---------------------------------------------------------------------------

function ensureWorker() {
  if (state.workerRunning) return;
  if (!state.images.some((entry) => entry.status === 'queued')) return;
  state.workerRunning = true;
  runWorker()
    .catch((error) => {
      console.error('KBfit worker error', error);
    })
    .finally(() => {
      state.workerRunning = false;
      if (state.images.some((entry) => entry.status === 'queued')) ensureWorker();
    });
}

async function runWorker() {
  for (;;) {
    const entry = state.images.find((candidate) => candidate.status === 'queued');
    if (!entry) break;
    const version = state.runVersion;
    entry.status = 'working';
    entry.errorCode = null;
    entry.errorKb = null;
    renderRow(entry);
    renderSummary();

    try {
      const bitmap = await decodeImageFile(entry.file);
      try {
        if (bitmap.width * bitmap.height > CONFIG.limits.maxPixels) {
          throw new CompressionError('too_many_pixels');
        }
        const result = await compressImage(bitmap, {
          targetKb: state.targetKb,
          format: state.format,
          maxWidth: state.maxWidth,
          maxHeight: state.maxHeight,
          bytesPerKb: CONFIG.target.bytesPerKb,
          originalFile: entry.file
        });
        if (version === state.runVersion && state.images.includes(entry)) {
          const url = result.alreadyFits ? entry.previewUrl : URL.createObjectURL(result.blob);
          entry.result = { ...result, url, targetKb: state.targetKb };
          entry.status = 'done';
          entry.errorCode = null;
          renderRow(entry);
        }
      } finally {
        bitmap.close?.();
      }
    } catch (error) {
      if (version === state.runVersion && state.images.includes(entry)) {
        entry.status = 'error';
        entry.errorCode = error instanceof CompressionError ? error.code : 'unknown';
        entry.errorKb = state.targetKb;
        entry.result = null;
        renderRow(entry);
      }
    }
    renderSummary();
    renderUsage();
  }
}

// ---------------------------------------------------------------------------
// Downloads + ZIP
// ---------------------------------------------------------------------------

function sanitizeBaseName(name) {
  const base = String(name || 'image')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim();
  return (base || 'image').slice(0, 100);
}

function fileNameFor(entry, takenLower = null) {
  const result = entry.result;
  const ext = result.format === 'image/webp' ? 'webp' : 'jpg';
  const kb = result.targetKb ?? Math.round(result.targetBytes / CONFIG.target.bytesPerKb);
  const base = `${sanitizeBaseName(entry.name)}-${kb}KB`;
  let name = `${base}.${ext}`;
  if (takenLower) {
    let index = 2;
    while (takenLower.has(name.toLowerCase())) {
      name = `${base}-${index}.${ext}`;
      index += 1;
    }
    takenLower.add(name.toLowerCase());
  }
  return name;
}

function triggerDownload(url, filename) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function downloadEntry(entry) {
  if (!entry.result) return;
  triggerDownload(entry.result.url, fileNameFor(entry));
}

async function handleZipDownload() {
  if (!state.pro) {
    openUpgradeDialog();
    return;
  }
  if (state.zipBusy) return;
  const ready = state.images.filter((entry) => entry.status === 'done' && entry.result);
  const pending = state.images.some(
    (entry) => entry.status === 'queued' || entry.status === 'working'
  );
  if (!ready.length || pending) return;

  state.zipBusy = true;
  renderZipButton();
  try {
    const taken = new Set();
    const zipEntries = ready.map((entry) => ({
      name: fileNameFor(entry, taken),
      blob: entry.result.blob
    }));
    const zip = await createZipBlob(zipEntries);
    const url = URL.createObjectURL(zip);
    triggerDownload(url, `kbfit-${state.targetKb}KB-${ready.length}-images.zip`);
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast(t('toast.downloadStarted'));
  } catch (error) {
    console.error('KBfit ZIP error', error);
    showToast(t('toast.zipFailed'), 'error');
  } finally {
    state.zipBusy = false;
    renderSummary();
  }
}

// ---------------------------------------------------------------------------
// Pro: checkout, activation, account
// ---------------------------------------------------------------------------

async function startCheckout() {
  if (state.checkoutBusy) return;
  state.checkoutBusy = true;
  els.checkoutBtn.disabled = true;

  // Static-host fallback: a hosted payment link (Stripe Payment Link, Gumroad, …).
  if (CONFIG.paymentLink) {
    window.open(CONFIG.paymentLink, '_blank', 'noopener,noreferrer');
    setFormStatus(els.checkoutStatus, '');
    state.checkoutBusy = false;
    els.checkoutBtn.disabled = false;
    return;
  }

  setFormStatus(els.checkoutStatus, t('checkout.opening'));
  try {
    const response = await fetch(CONFIG.checkoutEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (response.ok && data?.url) {
      window.location.assign(data.url);
      return;
    }
    if (
      response.status === 404 ||
      response.status === 405 ||
      response.status === 503 ||
      data?.error === 'payments_not_configured' ||
      !data
    ) {
      setFormStatus(els.checkoutStatus, t('checkout.notConfigured'), 'error');
    } else {
      setFormStatus(els.checkoutStatus, t('checkout.failed'), 'error');
    }
  } catch {
    setFormStatus(els.checkoutStatus, t('checkout.failed'), 'error');
  }
  state.checkoutBusy = false;
  els.checkoutBtn.disabled = false;
}

async function activateLicense(rawKey) {
  const raw = String(rawKey || '').trim();
  if (!raw) {
    return { ok: false, message: t('activate.empty') };
  }
  const result = await verifyLicense(raw, LICENSE_PUBLIC_JWK);
  if (result.ok) {
    const canonicalKey = LICENSE_PREFIX + licenseBodyFromInput(raw);
    state.pro = true;
    state.license = { key: canonicalKey, data: result.license };
    storage.set(CONFIG.storage.license, canonicalKey);
    clearWechatOrder();
    renderProUi();
    renderUsage();
    renderSummary();
    if (els.upgradeDialog.open) closeDialog(els.upgradeDialog);
    return { ok: true, message: t('activate.success') };
  }
  let key = 'activate.badFormat';
  if (result.reason === 'unsupported') key = 'activate.unsupported';
  else if (['signature', 'version', 'plan'].includes(result.reason)) key = 'activate.badSignature';
  return { ok: false, message: t(key) };
}

async function initLicense() {
  const saved = storage.get(CONFIG.storage.license);
  if (!saved) return;
  const result = await verifyLicense(saved, LICENSE_PUBLIC_JWK);
  if (result.ok) {
    state.pro = true;
    state.license = {
      key: LICENSE_PREFIX + licenseBodyFromInput(saved),
      data: result.license
    };
    clearWechatOrder();
    renderProUi();
    renderUsage();
    renderSummary();
  } else {
    storage.remove(CONFIG.storage.license);
  }
}

function deactivateLicense() {
  storage.remove(CONFIG.storage.license);
  state.pro = false;
  state.license = null;
  closeDialog(els.accountDialog);
  renderProUi();
  renderUsage();
  renderSummary();
  showToast(t('toast.deactivated'));
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

function bindEvents() {
  els.langToggle.addEventListener('click', () => {
    setLanguage(state.lang === 'zh' ? 'en' : 'zh');
  });

  els.headerProBtn.addEventListener('click', () => {
    if (state.pro) openAccountDialog();
    else openUpgradeDialog();
  });
  els.proCheckoutBtn.addEventListener('click', openUpgradeDialog);
  els.activateLink.addEventListener('click', openActivateDialog);
  els.checkoutBtn.addEventListener('click', startCheckout);
  els.payTabWechat.addEventListener('click', () => selectPayMethod('wechat'));
  els.payTabCard.addEventListener('click', () => selectPayMethod('card'));
  els.wechatCopyBtn.addEventListener('click', async () => {
    const ok = await copyText(getWechatOrder().code);
    showToast(ok ? t('wechat.copied') : t('toast.copyFailed'), ok ? '' : 'error');
  });
  els.upgradeActivateBtn.addEventListener('click', () => {
    closeDialog(els.upgradeDialog);
    openActivateDialog();
  });

  $$('[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => closeDialog(button.closest('dialog')));
  });
  for (const dialog of $$('dialog.modal')) {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeDialog(dialog);
    });
  }

  // Target size: presets and custom number.
  els.presetChips.addEventListener('click', (event) => {
    const button = event.target.closest('.chip');
    if (!button) return;
    const kb = Number(button.dataset.kb);
    if (!isIntegerInRange(kb, CONFIG.target.minKb, CONFIG.target.maxKb)) return;
    state.targetKb = kb;
    els.kbInput.value = String(kb);
    highlightTargetChips();
    savePrefs();
    queueAll();
  });
  els.kbInput.addEventListener('input', () => {
    const value = Number(els.kbInput.value);
    if (
      els.kbInput.value !== '' &&
      isIntegerInRange(value, CONFIG.target.minKb, CONFIG.target.maxKb)
    ) {
      state.targetKb = value;
      highlightTargetChips();
      savePrefs();
      scheduleQueue();
    }
  });
  els.kbInput.addEventListener('blur', () => {
    els.kbInput.value = String(state.targetKb);
    highlightTargetChips();
  });

  // Output format.
  els.formatGroup.addEventListener('click', (event) => {
    const button = event.target.closest('.seg-btn');
    if (!button || button.disabled) return;
    const format = button.dataset.format;
    if (format !== 'image/jpeg' && format !== 'image/webp') return;
    if (state.format === format) return;
    state.format = format;
    highlightFormats();
    savePrefs();
    if (state.images.length) queueAll();
  });

  // Optional max dimensions.
  const bindDimension = (input, prop) => {
    input.addEventListener('input', () => {
      const value = parseDimension(input.value);
      if (value === undefined) return;
      if (value === state[prop]) return;
      state[prop] = value;
      savePrefs();
      if (state.images.length) scheduleQueue(320);
    });
    input.addEventListener('blur', () => {
      input.value = state[prop] === null ? '' : String(state[prop]);
    });
  };
  bindDimension(els.maxWidthInput, 'maxWidth');
  bindDimension(els.maxHeightInput, 'maxHeight');

  // File picking.
  els.dropzone.addEventListener('click', () => els.fileInput.click());
  els.addMoreBtn.addEventListener('click', () => {
    const limit = state.pro ? CONFIG.limits.proBatch : CONFIG.limits.freeBatch;
    if (state.images.length >= limit) {
      if (state.pro) showToast(t('toast.proLimit', { limit }), 'error');
      else openUpgradeDialog();
      return;
    }
    els.fileInput.click();
  });
  els.fileInput.addEventListener('change', () => {
    if (els.fileInput.files?.length) addFiles(els.fileInput.files);
    els.fileInput.value = '';
  });
  els.clearAllBtn.addEventListener('click', clearAll);
  els.zipBtn.addEventListener('click', handleZipDownload);

  // Drag and drop anywhere on the tool card.
  const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
  els.toolCard.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    els.toolCard.classList.add('is-dragging');
  });
  els.toolCard.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    els.toolCard.classList.add('is-dragging');
  });
  els.toolCard.addEventListener('dragleave', (event) => {
    if (!els.toolCard.contains(event.relatedTarget)) {
      els.toolCard.classList.remove('is-dragging');
    }
  });
  els.toolCard.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    els.toolCard.classList.remove('is-dragging');
    if (event.dataTransfer?.files?.length) addFiles(event.dataTransfer.files);
  });
  document.addEventListener('dragover', (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  document.addEventListener('drop', (event) => {
    if (hasFiles(event)) event.preventDefault();
  });

  // Activation form.
  els.activateForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = els.activateForm.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    const result = await activateLicense(els.licenseInput.value);
    setFormStatus(els.activateStatus, result.message, result.ok ? 'success' : 'error');
    if (submit) submit.disabled = false;
    if (result.ok) {
      els.licenseInput.value = '';
      showToast(t('toast.activated'));
      window.setTimeout(() => {
        if (els.activateDialog.open) closeDialog(els.activateDialog);
        setFormStatus(els.activateStatus, '');
      }, 550);
    }
  });

  // Account dialog.
  els.accountCopyBtn.addEventListener('click', async () => {
    if (!state.license) return;
    const ok = await copyText(state.license.key);
    showToast(ok ? t('toast.copied') : t('toast.copyFailed'), ok ? '' : 'error');
  });
  els.accountDeactivateBtn.addEventListener('click', deactivateLicense);
}

function setupReveal() {
  const nodes = $$('.reveal');
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion || !('IntersectionObserver' in window)) {
    nodes.forEach((node) => node.classList.add('is-visible'));
    return;
  }
  document.documentElement.classList.add('has-reveal');
  const observer = new IntersectionObserver(
    (entries, instance) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        instance.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.08 }
  );
  nodes.forEach((node) => observer.observe(node));
}

async function checkWebpSupport() {
  const supported = await canEncodeWebp();
  state.webpSupported = supported;
  const webpBtn = els.formatGroup.querySelector('[data-format="image/webp"]');
  if (webpBtn) {
    webpBtn.disabled = !supported;
    webpBtn.title = supported ? '' : t('tool.webpUnavailable');
  }
  if (!supported && state.format === 'image/webp') {
    state.format = 'image/jpeg';
    savePrefs();
    highlightFormats();
    if (state.images.length) queueAll();
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function init() {
  loadPrefsIntoState();
  setLanguage(pickInitialLang(), { persist: false });
  syncControls();
  bindEvents();
  setupReveal();
  updateWorkspaceVisibility();
  // Keep the most recently chosen preset from a guide link when the visitor returns.
  savePrefs();
  if (state.maxWidth !== null || state.maxHeight !== null || state.format === 'image/webp') {
    els.fineTune.open = true;
  }
  initLicense().catch((error) => console.error('KBfit license init failed', error));
  checkWebpSupport().catch((error) => {
    console.error('KBfit WebP support check failed', error);
    state.webpSupported = false;
    refreshDynamicCopy();
  });
}

init();
