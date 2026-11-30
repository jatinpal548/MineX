/**
 * TOTP (Time-based One-Time Password) — RFC 6238.
 *
 * Pure TypeScript, zero dependencies. Uses the Web Crypto API for HMAC-SHA1
 * and `atob`/`String.fromCharCode` for base32, so it runs identically in the
 * browser and in Node.js. Compatible with Google Authenticator, Authy, and
 * Microsoft Authenticator.
 *
 * Why hand-roll instead of a library: the mobile app bundles this same file
 * via the monorepo, and we want a single source of truth that never pulls in
 * a package with native code (which breaks Expo's build pipeline).
 */

const DIGITS = 6;
const PERIOD = 30; // seconds per step
const ALGORITHM = 'SHA-1';

/* --------------------------------- base32 -------------------------------- */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(input: string): Uint8Array<ArrayBuffer> {
  const cleaned = input.replace(/=+$/g, '').toUpperCase();
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]!);
    if (idx === -1) throw new Error(`Invalid base32 character: ${cleaned[i]}`);
    value = (value << 5) | idx;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

/* --------------------------------- crypto -------------------------------- */

async function hmacSha1(key: BufferSource, data: BufferSource): Promise<Uint8Array> {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (!cryptoApi?.subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  const imported = await cryptoApi.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: ALGORITHM },
    false,
    ['sign'],
  );
  const signature = await cryptoApi.subtle.sign('HMAC', imported, data);
  return new Uint8Array(signature);
}

/* ---------------------------------- TOTP --------------------------------- */

export interface TotpCode {
  code: string;
  /** ISO timestamp of the window this code is valid for. */
  validFrom: string;
  /** ISO timestamp at which this code expires. */
  validUntil: string;
}

/**
 * Generate the current TOTP code for a secret.
 *
 * `stepOffset` lets a caller request a neighbouring window (e.g. -1 to check
 * the previous step, which tolerates clock skew). Defaults to 0.
 */
export async function generateTotp(
  secret: string,
  stepOffset = 0,
): Promise<TotpCode> {
  const key = base32Decode(secret);
  const step = Math.floor(Date.now() / 1000 / PERIOD) + stepOffset;

  const data = new Uint8Array(8);
  let s = step;
  for (let i = 7; i >= 0; i--) {
    data[i] = s & 0xff;
    s = Math.floor(s / 256);
  }

  const mac = await hmacSha1(key, data);
  const offset = mac[mac.length - 1]! & 0xf;
  const binary =
    (((mac[offset]! & 0x7f) << 24) |
      ((mac[offset + 1]! & 0xff) << 16) |
      ((mac[offset + 2]! & 0xff) << 8) |
      (mac[offset + 3]! & 0xff)) %
    Math.pow(10, DIGITS);

  const code = String(binary).padStart(DIGITS, '0');
  const validFrom = new Date(step * PERIOD * 1000).toISOString();
  const validUntil = new Date((step + 1) * PERIOD * 1000).toISOString();
  return { code, validFrom, validUntil };
}

/** Verify a user-supplied code, allowing ±1 step for clock skew. */
export async function verifyTotp(secret: string, code: string): Promise<boolean> {
  const normalized = String(code).trim();
  if (!/^\d{6}$/.test(normalized)) return false;
  for (const offset of [-1, 0, 1]) {
    const generated = await generateTotp(secret, offset);
    if (generated.code === normalized) return true;
  }
  return false;
}

/** Generate a random base32 secret (16 bytes = 128 bits of entropy). */
export function generateTotpSecret(): string {
  const bytes = new Uint8Array(16);
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (!cryptoApi?.getRandomValues) {
    throw new Error('crypto.getRandomValues is unavailable.');
  }
  cryptoApi.getRandomValues(bytes);
  let out = '';
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32_ALPHABET.charAt((value >>> bits) & 31);
    }
  }
  if (bits > 0) out += BASE32_ALPHABET.charAt((value << (5 - bits)) & 31);
  return out;
}

/** Build a Google Authenticator / Authy otpauth URI. */
export function buildOtpAuthUri(
  secret: string,
  account: string,
  issuer: string,
): string {
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(PERIOD),
  });
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?${params}`;
}
