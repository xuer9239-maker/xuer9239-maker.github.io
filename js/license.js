// KBfit license format + offline verification.
// The same module is imported by the browser and by Node.js tooling/tests.
//
// Code format:  KBFIT-<16 char base64url payload><86 char base64url signature>
// Signed data:  "KBfit-license-v1\n" + payload (12 bytes)
// Signature:    ECDSA P-256 / SHA-256, raw IEEE P1363 (64 bytes)
// Payload:      [version:1][plan:1][issued day since 2025-01-01:2][order id:8]

export const LICENSE_PREFIX = 'KBFIT-';
export const LICENSE_VERSION = 1;
export const PRO_PLAN_BYTE = 1;
export const LICENSE_SIGNING_CONTEXT = 'KBfit-license-v1\n';
export const PAYLOAD_BYTES = 12;
export const SIGNATURE_BYTES = 64;
export const EPOCH_MS = Date.UTC(2025, 0, 1);
export const DAY_MS = 86_400_000;

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_LOOKUP = new Map([...B64_ALPHABET].map((char, index) => [char, index]));

/** Encode bytes as unpadded base64url. */
export function bytesToBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64_ALPHABET[b2 & 63];
  }
  return out;
}

/** Decode unpadded base64url. Throws on malformed input. */
export function base64UrlToBytes(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) {
    throw new Error('bad base64url');
  }
  const out = [];
  for (let i = 0; i < text.length; i += 4) {
    const c0 = B64_LOOKUP.get(text[i]);
    const c1 = B64_LOOKUP.get(text[i + 1]);
    if (c0 === undefined || c1 === undefined) throw new Error('bad base64url');
    const c2 = text[i + 2] !== undefined ? B64_LOOKUP.get(text[i + 2]) : undefined;
    const c3 = text[i + 3] !== undefined ? B64_LOOKUP.get(text[i + 3]) : undefined;
    out.push((c0 << 2) | (c1 >> 4));
    if (c2 !== undefined) {
      if (c2 === undefined) throw new Error('bad base64url');
      out.push(((c1 & 15) << 4) | (c2 >> 2));
      if (c3 !== undefined) out.push(((c2 & 3) << 6) | c3);
    }
  }
  return new Uint8Array(out);
}

/** Turn payload + signature bytes into the human-transportable license code. */
export function encodeLicenseCode(payload, signature) {
  return LICENSE_PREFIX + bytesToBase64Url(payload) + bytesToBase64Url(signature);
}

/** Remove whitespace and an optional prefix; returns the raw base64url body. */
export function licenseBodyFromInput(raw) {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\s+/g, '');
  if (/^kbfit-/i.test(text)) text = text.slice(6);
  return text;
}

/** Build the exact byte sequence that gets signed. */
export function licenseSigningBytes(payload) {
  const context = new TextEncoder().encode(LICENSE_SIGNING_CONTEXT);
  const out = new Uint8Array(context.length + payload.length);
  out.set(context, 0);
  out.set(payload, context.length);
  return out;
}

/**
 * Verify a KBfit Pro license completely offline.
 * @returns {Promise<{ok: true, license: object} | {ok: false, reason: string}>}
 */
export async function verifyLicense(raw, publicJwk) {
  try {
    if (!globalThis.crypto?.subtle) return { ok: false, reason: 'unsupported' };
    const body = licenseBodyFromInput(raw);
    if (!body || !publicJwk) return { ok: false, reason: 'format' };
    const payloadText = body.slice(0, 16);
    const signatureText = body.slice(16);
    if (payloadText.length !== 16) return { ok: false, reason: 'format' };
    const payload = base64UrlToBytes(payloadText);
    const signature = base64UrlToBytes(signatureText);
    if (payload.length !== PAYLOAD_BYTES || signature.length !== SIGNATURE_BYTES) {
      return { ok: false, reason: 'format' };
    }
    if (payload[0] !== LICENSE_VERSION) return { ok: false, reason: 'version' };
    if ((payload[1] & PRO_PLAN_BYTE) !== PRO_PLAN_BYTE) return { ok: false, reason: 'plan' };

    const key = await crypto.subtle.importKey(
      'jwk',
      publicJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      signature,
      licenseSigningBytes(payload)
    );
    if (!valid) return { ok: false, reason: 'signature' };

    const issuedDay = (payload[2] << 8) | payload[3];
    const orderId = [...payload.slice(4)]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    return {
      ok: true,
      license: {
        version: payload[0],
        plan: 'pro',
        issuedDay,
        issuedAt: new Date(EPOCH_MS + issuedDay * DAY_MS).toISOString(),
        orderId
      }
    };
  } catch {
    return { ok: false, reason: 'format' };
  }
}
