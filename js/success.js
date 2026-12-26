// Stripe success page: poll the site's license endpoint, verify the key offline,
// store it on this browser and show it for use on other devices.

import { CONFIG } from './config.js';
import { LICENSE_PUBLIC_JWK } from './license-key.js';
import { LICENSE_PREFIX, licenseBodyFromInput, verifyLicense } from './license.js';
import { applyI18n, normalizeLang, setActiveLang, t } from './i18n.js';
import { applySupportLinks } from './support.js';

const $ = (selector) => document.querySelector(selector);
const elements = {
  icon: $('#successIcon'),
  title: $('#successTitle'),
  lead: $('#successLead'),
  status: $('#successStatus'),
  keyPanel: $('#keyPanel'),
  key: $('#successKey'),
  copy: $('#copyKeyBtn'),
  activeNote: $('#activeNote'),
  retry: $('#retryBtn'),
  toastRegion: $('#toastRegion'),
  year: $('#year')
};

const ICONS = {
  loading: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 9 9"/></svg>',
  success: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.3 4.3L19 6.8"/></svg>',
  error: '<svg viewBox="0 0 24 24"><path d="M12 7v6M12 17v.2"/><circle cx="12" cy="12" r="9"/></svg>'
};

function pickLanguage() {
  const params = new URLSearchParams(window.location.search);
  if (params.has('lang')) return normalizeLang(params.get('lang'));
  try {
    const saved = window.localStorage.getItem(CONFIG.storage.lang);
    if (saved === 'en' || saved === 'zh') return saved;
  } catch {
    /* ignore */
  }
  return normalizeLang(navigator.language || 'en');
}

const lang = pickLanguage();
setActiveLang(lang);
document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
document.title = t('success.metaTitle');
applyI18n(document);
elements.year.textContent = String(new Date().getFullYear());
const supportContact = applySupportLinks(document);

let toastTimer = null;
function showToast(message, isError = false) {
  window.clearTimeout(toastTimer);
  elements.toastRegion.replaceChildren();
  const toast = document.createElement('div');
  toast.className = `toast${isError ? ' is-error' : ''}`;
  toast.textContent = message;
  elements.toastRegion.appendChild(toast);
  toastTimer = window.setTimeout(() => toast.remove(), 3600);
}

function setStatus(message, kind = '') {
  elements.status.textContent = message || '';
  elements.status.classList.toggle('is-error', kind === 'error');
  elements.status.classList.toggle('is-success', kind === 'success');
}

function setIcon(kind) {
  elements.icon.classList.toggle('is-loading', kind === 'loading');
  elements.icon.classList.toggle('is-success', kind === 'success');
  elements.icon.classList.toggle('is-error', kind === 'error');
  elements.icon.innerHTML = ICONS[kind] || ICONS.loading;
}

function showError(message) {
  setIcon('error');
  elements.title.textContent = t('success.errorTitle');
  elements.lead.hidden = true;
  elements.keyPanel.hidden = true;
  elements.retry.hidden = false;
  setStatus(message, 'error');
}

async function showKey(licenseKey) {
  const canonicalKey = LICENSE_PREFIX + licenseBodyFromInput(licenseKey);
  let stored = false;
  try {
    window.localStorage.setItem(CONFIG.storage.license, canonicalKey);
    stored = true;
  } catch {
    /* the key is still displayed below */
  }
  setIcon('success');
  elements.lead.hidden = true;
  setStatus('');
  elements.key.textContent = canonicalKey;
  elements.keyPanel.hidden = false;
  elements.activeNote.hidden = !stored;
  elements.retry.hidden = true;
}

async function copyKey() {
  const text = elements.key.textContent;
  try {
    await navigator.clipboard.writeText(text);
    showToast(t('toast.copied'));
    return;
  } catch {
    /* fall back */
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    showToast(ok ? t('toast.copied') : t('toast.copyFailed'), !ok);
  } catch {
    showToast(t('toast.copyFailed'), true);
  }
}

const sleep = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

async function pollForLicense() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get('session_id') || '';

  if (!sessionId) {
    showError(t('success.noSession', { contact: supportContact.label }));
    return;
  }

  setIcon('loading');
  setStatus(t('success.loading'));

  for (let attempt = 0; attempt < 45; attempt += 1) {
    try {
      const response = await fetch(
        `${CONFIG.licenseEndpoint}?session_id=${encodeURIComponent(sessionId)}`,
        { headers: { Accept: 'application/json' }, cache: 'no-store' }
      );
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      if (response.ok && data && typeof data.licenseKey === 'string') {
        const verified = await verifyLicense(data.licenseKey, LICENSE_PUBLIC_JWK);
        if (!verified.ok) {
          showError(t('success.keyInvalid', { contact: supportContact.label }));
          return;
        }
        await showKey(data.licenseKey);
        return;
      }

      if (response.status === 400 || response.status === 404) {
        showError(t('success.invalid', { contact: supportContact.label }));
        return;
      }
      if (response.status === 503 && data?.error === 'payments_not_configured') {
        showError(t('success.notConfigured'));
        return;
      }
      // 402 (payment not settled yet) or transient 5xx/network errors: keep waiting.
      setStatus(t('success.waiting'));
    } catch {
      setStatus(t('success.waiting'));
    }
    await sleep(1800);
  }
  showError(t('success.timeout', { contact: supportContact.label }));
}

$('#copyKeyBtn').addEventListener('click', copyKey);
$('#retryBtn').addEventListener('click', () => window.location.reload());
pollForLicense();
