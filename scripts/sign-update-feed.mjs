#!/usr/bin/env node
/* Ký latest-mac.yml cho bộ cập nhật macOS (#198, electron/update-key.ts). release.yml chạy ở job publish:
     node scripts/sign-update-feed.mjs dist/latest-mac.yml
   Khoá bí mật Ed25519 (PEM PKCS#8) lấy từ biến TAWNY_UPDATE_SIGNING_KEY (secret của repo). Ký đúng byte của file bằng
   crypto.sign(null, data, key) và ghi chữ ký base64 vào <file>.sig. Rồi kiểm lại chữ ký bằng khoá công khai nhúng trong app
   (electron/update-key.ts): khoá secret không khớp thì báo lỗi và thoát 1, vì app sẽ không tự cài bản đó.
   Thiếu biến khi chạy cho một tag v* (GITHUB_REF=refs/tags/v…, job publish của release.yml): in ::error:: và thoát 1 (#242),
   vì release không có latest-mac.yml.sig thì bản macOS thôi tự cập nhật. Ngoài tag v* (chạy tay, thử): in ::warning:: và
   thoát 0.
   Chỉ dùng module có sẵn của Node (job publish không chạy npm ci). Không in khoá ra log. */
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

/** Khối PEM của UPDATE_PUBLIC_KEY trong electron/update-key.ts */
export function embeddedPublicKey(file = path.join(ROOT, 'electron', 'update-key.ts')) {
  const m = /UPDATE_PUBLIC_KEY = `(-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----\s*)`/.exec(readFileSync(file, 'utf8'));
  if (!m) throw new Error(`no UPDATE_PUBLIC_KEY in ${file}`);
  return m[1];
}

function main() {
  const file = process.argv[2];
  if (!file) { console.error('usage: sign-update-feed.mjs <latest-mac.yml>'); return 2; }
  const pem = process.env.TAWNY_UPDATE_SIGNING_KEY || '';
  if (!pem.trim()) {
    if (/^refs\/tags\/v/.test(process.env.GITHUB_REF || '')) {
      console.log(`::error::TAWNY_UPDATE_SIGNING_KEY is not set for the release of ${process.env.GITHUB_REF}; without latest-mac.yml.sig macOS copies stop updating themselves (electron/update-key.ts)`);
      return 1;
    }
    console.log('::warning::TAWNY_UPDATE_SIGNING_KEY is not set; latest-mac.yml is not signed, so macOS copies only announce this release and do not install it (electron/update-key.ts)');
    return 0;
  }
  let key;
  try { key = createPrivateKey(pem); } catch { console.log('::error::TAWNY_UPDATE_SIGNING_KEY is not a valid PEM private key'); return 1; }
  if (key.asymmetricKeyType !== 'ed25519') { console.log('::error::TAWNY_UPDATE_SIGNING_KEY is not an Ed25519 key'); return 1; }
  const data = readFileSync(file);
  const sig = sign(null, data, key);
  const out = file + '.sig';
  writeFileSync(out, sig.toString('base64'));
  if (!verify(null, data, createPublicKey(embeddedPublicKey()), sig)) {
    rmSync(out, { force: true });
    console.log('::error::TAWNY_UPDATE_SIGNING_KEY does not match UPDATE_PUBLIC_KEY in electron/update-key.ts; macOS copies would refuse this release');
    return 1;
  }
  console.log(`signed ${path.basename(file)} → ${path.basename(out)}`);
  return 0;
}

// Chạy trực tiếp (không phải import từ test). realpath: /var và /private/var trên macOS
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exitCode = main();
