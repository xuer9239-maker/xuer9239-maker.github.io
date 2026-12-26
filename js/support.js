// Shared support-contact resolution.
// Prefer a support URL (e.g. a public issue tracker) when one is configured;
// otherwise fall back to the support email address.

import { CONFIG } from './config.js';

export function getSupportContact() {
  const url = String(CONFIG.supportUrl || '').trim();
  if (url) {
    return {
      href: url,
      label: CONFIG.supportLabel || 'Support',
      external: true
    };
  }
  const email = String(CONFIG.supportEmail || '').trim();
  return {
    href: email ? `mailto:${email}` : '#faq',
    label: email || 'Support',
    external: false
  };
}

export function applySupportLinks(root = document) {
  const contact = getSupportContact();
  root.querySelectorAll('[data-support-link]').forEach((link) => {
    if (!(link instanceof HTMLAnchorElement)) return;
    link.href = contact.href;
    link.textContent = contact.label;
    if (contact.external) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    } else {
      link.removeAttribute('target');
      link.removeAttribute('rel');
    }
  });
  return contact;
}

if (typeof document !== 'undefined') applySupportLinks(document);
