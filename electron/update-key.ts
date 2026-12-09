import { createPublicKey, verify, type KeyObject } from 'node:crypto';

/* Chữ ký của latest-mac.yml (#198). release.yml ký đúng byte của latest-mac.yml bằng khoá bí mật Ed25519 (secret
   TAWNY_UPDATE_SIGNING_KEY, scripts/sign-update-feed.mjs) và tải latest-mac.yml.sig (base64) lên cùng release. App macOS chỉ
   đọc sha512, size, version từ latest-mac.yml sau khi chữ ký đúng với khoá công khai dưới đây. Chữ ký thiếu hay sai thì không
   tự cài, chỉ báo và mở trang release.
   scripts/sign-update-feed.mjs đọc khoá này từ file này (regex trên khối PEM): đổi khoá thì đổi ở đây và đổi secret. */
export const UPDATE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEATtvQzgz7HNtKiMIg2javyzUIRE5UrXpjCisjKrZLKNM=
-----END PUBLIC KEY-----
`;

/** Tên file chữ ký cạnh latest-mac.yml */
export const SIG_SUFFIX = '.sig';
/** Chữ ký Ed25519 dài 64 byte */
const SIG_BYTES = 64;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Khoá công khai Ed25519 từ PEM (SPKI). PEM hỏng hay khoá không phải Ed25519: null */
export function publicKeyOf(pem: string): KeyObject | null {
  try {
    const k = createPublicKey(pem);
    return k.asymmetricKeyType === 'ed25519' ? k : null;
  } catch { return null; }
}

/** data có chữ ký sig (base64, có thể kèm khoảng trắng hay xuống dòng ở cuối) của khoá key không. Sai định dạng: false */
export function verifyFeed(data: Uint8Array, sig: string, key: KeyObject | null): boolean {
  if (!key) return false;
  const s = sig.trim();
  if (!BASE64.test(s)) return false;
  const raw = Buffer.from(s, 'base64');
  if (raw.length !== SIG_BYTES) return false;
  try { return verify(null, data, key, raw); } catch { return false; }
}
