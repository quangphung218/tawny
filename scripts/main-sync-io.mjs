// Đếm lời gọi fs/child_process đồng bộ trong electron/ theo từng file và so với mốc đã commit (#245, #216).
// Tiến trình chính bị chặn thì mọi cửa sổ đứng: không IPC, không menu, không vẽ lại.
//   node scripts/main-sync-io.mjs                    so với mốc: file nào nhiều lời gọi hơn mốc thì thoát 1
//   node scripts/main-sync-io.mjs --update           ghi số hiện tại làm mốc (chỉ khi không tăng)
//   node scripts/main-sync-io.mjs --update --allow-increase   ghi cả khi tăng (phải nêu lý do trong PR)
// File không có trong mốc là file sạch: thêm một lời gọi đồng bộ vào đó là đỏ.
// Bỏ qua `.d.ts`, `*.test.ts`, `*.spec.ts` và script không phải .ts (`electron/dev.mjs` chạy lúc dev).
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from '@typescript/typescript6'; // TS 7 không có JS API; gói tương thích chính thức giữ API 6.0

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE = path.join(ROOT, 'scripts', 'main-sync-io-baseline.json');

export const SYNC = new Set([
  // fs
  'readFileSync', 'writeFileSync', 'appendFileSync', 'existsSync', 'statSync', 'lstatSync', 'fstatSync', 'readdirSync',
  'mkdirSync', 'mkdtempSync', 'renameSync', 'unlinkSync', 'rmSync', 'rmdirSync', 'copyFileSync', 'cpSync', 'accessSync',
  'realpathSync', 'readlinkSync', 'symlinkSync', 'linkSync', 'openSync', 'opendirSync', 'readSync', 'writeSync', 'fsyncSync',
  'fdatasyncSync', 'closeSync', 'truncateSync', 'ftruncateSync', 'chmodSync', 'chownSync', 'utimesSync', 'futimesSync',
  // child_process
  'execSync', 'execFileSync', 'spawnSync',
]);

/**
 * Tìm mọi lời gọi (hay tham chiếu dùng như giá trị) tới hàm đồng bộ trong một file mã.
 * Bắt `fs.readFileSync(…)`, `readFileSync(…)` import tên riêng, alias `import { readFileSync as r }`,
 * `const { readFileSync: r } = require('fs')`, `fs['readFileSync']`, và hàm truyền làm đối số (`.filter(existsSync)`).
 * Không đếm dòng import, tên khai báo, chữ trong comment hay chuỗi.
 * @returns {number[]} số dòng (từ 1) của từng chỗ
 */
export function findSync(code, name = 'x.ts') {
  const sf = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true);
  const alias = new Map(); // tên cục bộ → tên hàm đồng bộ
  const lines = [];
  const hit = node => lines.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
  const resolved = id => alias.get(id) ?? id;

  // Lượt 1: gom alias từ import và destructuring.
  const collect = node => {
    if (ts.isImportSpecifier(node) && node.propertyName && SYNC.has(node.propertyName.text)) alias.set(node.name.text, node.propertyName.text);
    if (ts.isBindingElement(node) && node.propertyName && ts.isIdentifier(node.propertyName) && ts.isIdentifier(node.name) && SYNC.has(node.propertyName.text)) {
      alias.set(node.name.text, node.propertyName.text);
    }
    ts.forEachChild(node, collect);
  };
  collect(sf);

  // Lượt 2: đếm chỗ dùng.
  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node)) return;
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && SYNC.has(node.argumentExpression.text)) hit(node);
    if (ts.isIdentifier(node) && SYNC.has(resolved(node.text))) {
      const p = node.parent;
      const isDeclName = p && p.name === node && !ts.isPropertyAccessExpression(p) && !ts.isShorthandPropertyAssignment(p);
      const isBindingKey = p && ts.isBindingElement(p) && p.propertyName === node;
      const isObjectKey = p && ts.isPropertyAssignment(p) && p.name === node;
      const isTypeName = p && (ts.isQualifiedName(p) || ts.isTypeReferenceNode(p) || ts.isTypeQueryNode(p));
      if (!isDeclName && !isBindingKey && !isObjectKey && !isTypeName) hit(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return lines;
}

export const countSync = (code, name) => findSync(code, name).length;

/** Mọi file .ts của electron/ (cả thư mục con), trừ khai báo kiểu và test. Đường dẫn dạng `electron/x.ts`. */
export function mainFiles(root = ROOT) {
  const out = [];
  const walk = rel => {
    for (const e of readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(r); continue; }
      if (r.endsWith('.ts') && !/\.(d|test|spec)\.ts$/.test(r)) out.push(r);
    }
  };
  walk('electron');
  return out.sort();
}

/** Số lời gọi theo file (bỏ file 0) và số dòng của từng chỗ. */
export function scan(root = ROOT) {
  const files = {}; const where = {};
  for (const f of mainFiles(root)) {
    const lines = findSync(readFileSync(path.join(root, f), 'utf8'), f);
    if (lines.length) { files[f] = lines.length; where[f] = lines; }
  }
  const total = Object.values(files).reduce((a, b) => a + b, 0);
  return { total, files, where };
}

/** So với mốc. File không có trong mốc tính là mốc 0. */
export function compare(baseline, current) {
  const grown = []; const shrunk = [];
  const keys = new Set([...Object.keys(baseline.files), ...Object.keys(current.files)]);
  for (const key of [...keys].sort()) {
    const was = baseline.files[key] || 0; const now = current.files[key] || 0;
    if (now > was) grown.push({ key, was, now }); else if (now < was) shrunk.push({ key, was, now });
  }
  return { grown, shrunk };
}

export const UPDATE_HINT = 'npm run lint:sync-io -- --update';
export const fmt = (list, where = {}) => list.map(x => `  ${x.key}: ${x.was} → ${x.now}${where[x.key] ? ` (dòng ${where[x.key].join(', ')})` : ''}`).join('\n');

function main(argv) {
  const update = argv.includes('--update'); const allowIncrease = argv.includes('--allow-increase');
  const current = scan();
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const { grown, shrunk } = compare(baseline, current);
  console.log(`electron/: ${current.total} lời gọi đồng bộ, mốc ${baseline.total}`);
  if (update) {
    if (grown.length && !allowIncrease) { console.error(`Không ghi mốc: số lời gọi tăng\n${fmt(grown, current.where)}\nCố ý tăng thì thêm --allow-increase và ghi lý do trong PR.`); return 1; }
    writeFileSync(BASELINE, JSON.stringify({ total: current.total, files: current.files }, null, 2) + '\n');
    console.log(`Đã ghi ${path.relative(ROOT, BASELINE)}`);
    return 0;
  }
  if (grown.length) { console.error(`Lời gọi đồng bộ tăng so với mốc:\n${fmt(grown, current.where)}\nDùng fs/promises trong tiến trình chính.`); return 1; }
  if (shrunk.length) { console.error(`Ít lời gọi hơn mốc, chạy \`${UPDATE_HINT}\` để giữ mức mới:\n${fmt(shrunk)}`); return 1; }
  return 0;
}

const entry = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : '';
if (import.meta.url === entry) process.exitCode = main(process.argv.slice(2));
