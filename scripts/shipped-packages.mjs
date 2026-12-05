// Gói npm nào đi vào bản đóng gói, và đi theo đường nào (#141):
//   - main process (electron/): `require` lúc chạy từ app.asar/node_modules. Phải nằm trong `dependencies` của package.json:
//     electron-builder chép mọi gói `dependencies` (và cây phụ thuộc của chúng) vào app.asar.
//   - renderer (src/): Vite gộp vào dist/assets lúc build. Phải nằm trong `devDependencies`, không thì electron-builder chép
//     cả gói vào app.asar lần nữa (v0.2.0: mermaid, @fontsource, idiomorph làm app.asar nặng 131 MB, 144 MB node_modules).
// scripts/third-party-notices.mjs dùng hai danh sách này để ghi giấy phép; scripts/check-packaged-launch.mjs dùng asarProblems
// để kiểm app.asar của bản đóng gói; tests/unit/shipped-packages.test.ts kiểm package.json khớp import trong mã.
import { closeSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
/** app.asar lớn hơn mức này là có gói thừa (v0.2.1: khoảng 9 MB; v0.2.0: 131 MB). */
export const MAX_ASAR_BYTES = 20 * 1024 * 1024;

/** Tên gói của một import: '@fontsource/baloo-2/500.css' → '@fontsource/baloo-2', 'mermaid' → 'mermaid'. */
export function packageOf(spec) {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

const BUILTINS = new Set(builtinModules);
// Tên gói npm hợp lệ, có thể kèm đường dẫn con; loại chuỗi khác trong dấu nháy ('./x', 'node:fs', ' from ' trong template)
const PACKAGE_SPEC = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(\/[\w.@/-]*)?$/;
const isBare = spec => PACKAGE_SPEC.test(spec) && !BUILTINS.has(packageOf(spec));

/** Gói npm mà một file TS/JS/CSS nhập: import … from, import '…', import('…'), export … from, require('…'), CSS @import. */
export function bareImports(source) {
  const out = new Set();
  const re = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*|@import\s+(?:url\(\s*)?)(['"])([^'"\n]+)\1/g;
  for (const m of source.matchAll(re)) if (isBare(m[2])) out.add(packageOf(m[2]));
  return out;
}

function walk(dir, exts) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, exts));
    else if (exts.some(x => e.name.endsWith(x)) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/** Gói npm mà mã trong `dir` nhập (dir tương đối ROOT), sắp theo tên. */
export function importsOf(dir, { root = ROOT, exts = ['.ts', '.mts', '.js', '.mjs', '.css'], ignore = [] } = {}) {
  const out = new Set();
  for (const f of walk(path.join(root, dir), exts)) for (const p of bareImports(readFileSync(f, 'utf8'))) out.add(p);
  for (const p of ignore) out.delete(p);
  return [...out].sort();
}

/** Gói renderer: Vite gộp vào dist/assets. */
export const rendererPackages = (root = ROOT) => importsOf('src', { root });
/** Gói main process: nạp từ app.asar/node_modules lúc chạy. Chỉ file .ts (tsc -p electron ra dist-electron; dev.mjs chỉ chạy
    lúc dev). 'electron' do Electron cung cấp, không phải gói chép vào. */
export const mainPackages = (root = ROOT) => importsOf('electron', { root, exts: ['.ts'], ignore: ['electron'] });

/** Khoá package-lock.json của gói `name` mà gói ở khoá `from` dùng (luật tìm node_modules của Node: lồng trước, rồi lên dần). */
function resolveKey(packages, from, name) {
  for (let dir = from; ; dir = dir.replace(/\/?node_modules\/(@[^/]+\/)?[^/]+$/, '')) {
    const key = `${dir ? `${dir}/` : ''}node_modules/${name}`;
    if (packages[key]) return key;
    if (!dir) return null;
  }
}

/** Mọi gói (khoá package-lock.json) trong cây phụ thuộc của `roots`, kể cả chính chúng. */
export function lockTree(lock, roots) {
  const packages = lock.packages;
  const seen = new Set();
  const queue = roots.map(r => resolveKey(packages, '', r)).filter(Boolean);
  while (queue.length) {
    const key = queue.shift();
    if (seen.has(key)) continue;
    seen.add(key);
    const p = packages[key];
    if (p.link && p.resolved) queue.push(p.resolved);
    const deps = { ...p.dependencies, ...p.optionalDependencies, ...p.peerDependencies };
    for (const name of Object.keys(deps)) {
      const k = resolveKey(packages, key, name);
      if (k) queue.push(k);
    }
  }
  return [...seen].sort();
}

const nameOfKey = key => key.replace(/^.*node_modules\//, '');

/** Tên mọi gói trong node_modules của app.asar (cả node_modules lồng nhau), đọc từ header asar. */
export function asarPackages(asarFile) {
  const fd = openSync(asarFile, 'r');
  let header;
  try {
    // Định dạng asar: UInt32 4, UInt32 cỡ pickle header, rồi pickle: UInt32 cỡ payload, Int32 độ dài chuỗi, chuỗi JSON
    const head = Buffer.alloc(16);
    readSync(fd, head, 0, 16, 0);
    const len = head.readInt32LE(12);
    const json = Buffer.alloc(len);
    readSync(fd, json, 0, len, 16);
    header = JSON.parse(json.toString('utf8'));
  } finally { closeSync(fd); }
  const out = new Set();
  const visit = (node, inModules) => {
    for (const [name, child] of Object.entries(node.files || {})) {
      if (!child.files) continue;
      if (inModules && name.startsWith('@')) {
        for (const [sub, c] of Object.entries(child.files)) if (c.files) { out.add(`${name}/${sub}`); visit(c, false); }
      } else if (inModules) { out.add(name); visit(child, false); }
      else visit(child, name === 'node_modules');
    }
  };
  visit(header, false);
  return [...out].sort();
}

/** Gói được phép trong app.asar: cây phụ thuộc của `dependencies` trong package.json. */
export function allowedAsarPackages(root = ROOT) {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  return new Set(lockTree(lock, Object.keys(pkg.dependencies || {})).map(nameOfKey));
}

/** Lỗi của app.asar: quá MAX_ASAR_BYTES, hoặc node_modules có gói ngoài cây `dependencies`. Trả danh sách lỗi. */
export function asarProblems(asarFile, { allowed = allowedAsarPackages(), maxBytes = MAX_ASAR_BYTES } = {}) {
  let size;
  try { size = statSync(asarFile).size; } catch { return [`không có ${asarFile}`]; }
  const problems = [];
  const mb = n => `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (size > maxBytes) problems.push(`${asarFile} nặng ${mb(size)}, quá ${mb(maxBytes)}: có gói thừa trong app.asar`);
  let found;
  try { found = asarPackages(asarFile); } catch (e) { return [...problems, `không đọc được header của ${asarFile}: ${e.message}`]; }
  const extra = found.filter(n => !allowed.has(n));
  if (extra.length) {
    problems.push(`app.asar/node_modules có ${extra.length} gói ngoài cây dependencies của package.json (gói renderer do Vite gộp phải ở devDependencies): ${extra.slice(0, 10).join(', ')}${extra.length > 10 ? `, +${extra.length - 10} gói` : ''}`);
  }
  return problems;
}
