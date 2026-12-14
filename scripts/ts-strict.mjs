// Đếm lỗi `tsc --strict` của renderer (tsconfig.json: src/, tests/) và so với mốc đã commit (#100).
//   node scripts/ts-strict.mjs                    so với mốc: tổng hay một thư mục nhiều lỗi hơn mốc thì thoát 1
//   node scripts/ts-strict.mjs --update           ghi số hiện tại làm mốc (chỉ khi không tăng)
//   node scripts/ts-strict.mjs --update --allow-increase   ghi cả khi tăng (phải nêu lý do trong PR)
//   --baseline <file>                             dùng file mốc khác (test)
// Thư mục không có trong mốc là thư mục đã sạch: thêm một lỗi strict vào đó là CI đỏ.
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE = path.join(ROOT, 'scripts', 'ts-strict-baseline.json');

/** Thư mục tính lỗi: hai đoạn đầu của đường dẫn (`src/ai`, `tests/unit`, `src/main.ts`). */
export function folderOf(file) {
  return file.replace(/\\/g, '/').split('/').slice(0, 2).join('/');
}

/** Đọc output `tsc --pretty false`: mỗi lỗi một dòng `file(dòng,cột): error TSxxxx: …`; dòng thụt vào là phần giải thích. */
export function parseTsc(out) {
  const errors = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^(\S.*?)\((\d+),(\d+)\): error (TS\d+):/);
    if (m) errors.push({ file: m[1].replace(/\\/g, '/'), line: Number(m[2]), code: m[4] });
  }
  return errors;
}

/** Đếm lỗi theo thư mục, khoá xếp theo tên để file mốc diff gọn. */
export function countByFolder(errors) {
  const folders = {};
  for (const e of errors) { const k = folderOf(e.file); folders[k] = (folders[k] || 0) + 1; }
  return { total: errors.length, folders: Object.fromEntries(Object.entries(folders).sort(([a], [b]) => a.localeCompare(b))) };
}

/** So số hiện tại với mốc. Thư mục không có trong mốc tính là mốc 0. */
export function compare(baseline, current) {
  const grown = []; const shrunk = [];
  if (current.total > baseline.total) grown.push({ key: 'total', was: baseline.total, now: current.total });
  else if (current.total < baseline.total) shrunk.push({ key: 'total', was: baseline.total, now: current.total });
  const keys = new Set([...Object.keys(baseline.folders), ...Object.keys(current.folders)]);
  for (const key of [...keys].sort()) {
    const was = baseline.folders[key] || 0; const now = current.folders[key] || 0;
    if (now > was) grown.push({ key, was, now }); else if (now < was) shrunk.push({ key, was, now });
  }
  return { grown, shrunk };
}

export function runTsc() {
  // TS 7 chỉ export `.` và `./package.json`, không export `bin/tsc`: lấy thư mục gói từ package.json.
  const tsc = path.join(path.dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin', 'tsc');
  const r = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json', '--noEmit', '--pretty', 'false', '--strict'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  const errors = parseTsc(out);
  // tsc thoát 0 (không lỗi), 1 (TS 7: có lỗi) hoặc 2 (TS ≤ 6 với --noEmit: có lỗi). TS 7 cũng thoát 1 khi tsconfig hỏng:
  // thoát khác 0 mà không đọc được lỗi nào (tsconfig hỏng, thiếu typescript) là chưa đếm được, không coi là sạch.
  if (r.error || ![0, 1, 2].includes(r.status) || (r.status !== 0 && !errors.length)) {
    throw new Error(`tsc không chạy được (status ${r.status}${r.error ? `, ${r.error.message}` : ''}):\n${out.slice(0, 2000)}`);
  }
  return errors;
}

const fmt = list => list.map(x => `  ${x.key}: ${x.was} → ${x.now}`).join('\n');

function main(argv) {
  const update = argv.includes('--update'); const allowIncrease = argv.includes('--allow-increase');
  const at = argv.indexOf('--baseline'); const file = at >= 0 ? path.resolve(argv[at + 1] || '') : BASELINE;
  const current = countByFolder(runTsc());
  const baseline = JSON.parse(readFileSync(file, 'utf8'));
  const { grown, shrunk } = compare(baseline, current);
  console.log(`tsc --strict (renderer): ${current.total} lỗi, mốc ${baseline.total}`);
  if (update) {
    if (grown.length && !allowIncrease) { console.error(`Không ghi mốc: số lỗi tăng\n${fmt(grown)}\nCố ý tăng thì thêm --allow-increase và ghi lý do trong PR.`); return 1; }
    writeFileSync(file, JSON.stringify({ total: current.total, folders: current.folders }, null, 2) + '\n');
    console.log(`Đã ghi ${path.relative(ROOT, file)}`);
    return 0;
  }
  if (grown.length) {
    console.error(`Lỗi strict tăng so với mốc ${path.relative(ROOT, file)}:\n${fmt(grown)}\nSửa lỗi mới (xem: npm run typecheck -- --strict); thư mục không có trong mốc phải sạch.`);
    return 1;
  }
  if (shrunk.length) console.log(`Ít lỗi hơn mốc, chạy \`npm run typecheck:strict -- --update\` để giữ mức mới:\n${fmt(shrunk)}`);
  return 0;
}

// realpath: gọi qua đường có symlink (macOS /tmp → /private/tmp) thì import.meta.url là đường thật
const entry = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : '';
if (import.meta.url === entry) process.exitCode = main(process.argv.slice(2));
