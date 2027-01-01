// Quét mã trong tests/e2e/ tìm ba lớp lỗi làm test đỏ dù sản phẩm đúng. tests/unit/e2e-timing.test.ts chạy bộ quét này trong `npm test`.
//   1. firstWindows: chọn cửa sổ Electron theo thứ tự. Cửa sổ nổi mở ra thì thứ tự đổi. Tìm cửa sổ theo URL.
//   2. msLimits, shortDeadlines: ngưỡng trên tính bằng mili giây, và { timeout } ngắn hơn mặc định, ngoài test @perf. Máy chậm thì đỏ.
//   3. fixedWaits: số lần chờ một khoảng cố định (waitForTimeout, setTimeout trong Promise) của mỗi file, so với mốc scripts/e2e-waits-baseline.json. Ít hơn mốc thì vẫn xanh.
//   node scripts/e2e-hygiene.mjs            in số lần chờ cố định so với mốc; nhiều hơn mốc thì thoát 1
//   node scripts/e2e-hygiene.mjs --update   hạ mốc xuống số hiện tại. Không bao giờ nâng mốc.
// Mỗi luật ở đây từng bắt một chỗ thật trong lịch sử của tests/e2e. Gặp cách viết mới gây lỗi thật thì mới thêm luật.
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from '@typescript/typescript6'; // TS 7 không có JS API; gói tương thích chính thức giữ API 6.0

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE = path.join(ROOT, 'scripts', 'e2e-waits-baseline.json');

/** Mọi file .ts của tests/e2e (cả qa/ và file dùng chung): đường dẫn tính từ tests/e2e → mã */
export function e2eFiles(root = ROOT) {
  const dir = path.join(root, 'tests', 'e2e');
  return Object.fromEntries(readdirSync(dir, { recursive: true }).map(f => String(f).split(path.sep).join('/')).filter(f => f.endsWith('.ts')).sort()
    .map(f => [f, readFileSync(path.join(dir, f), 'utf8')]));
}

const parse = (code, name = 'x.ts') => ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true);
const lineOf = (sf, n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
const walk = (n, f) => { f(n); ts.forEachChild(n, c => walk(c, f)); };
const has = (n, f) => { let r = false; walk(n, x => { r ||= !!f(x); }); return r; };
/** Bỏ ngoặc, `!`, `as`, `await` bọc ngoài */
const bare = n => { while (ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isAsExpression(n) || ts.isAwaitExpression(n)) n = n.expression; return n; };
/** Tên được gọi: f(…), a.f(…) */
const called = n => { if (!ts.isCallExpression(n)) return ''; const f = bare(n.expression); return ts.isIdentifier(f) ? f.text : ts.isPropertyAccessExpression(f) ? f.name.text : ''; };
/** a trong a.f(…) */
const target = n => { const f = bare(n.expression); return ts.isPropertyAccessExpression(f) ? f.expression : null; };

/* ---------- 1. Cửa sổ theo thứ tự ---------- */
/** Số dòng của từng getAllWindows()[0], và getAllWindows().find(…) mà hàm tìm không xem URL */
export function firstWindows(code, name) {
  const sf = parse(code, name); const out = []; const all = n => called(bare(n)) === 'getAllWindows';
  walk(sf, n => { if ((ts.isElementAccessExpression(n) && all(n.expression)) || (called(n) === 'find' && target(n) && all(target(n)) && !/getURL/.test(n.arguments[0].getText(sf)))) out.push(lineOf(sf, n)); });
  return out;
}

/* ---------- 2. Ngưỡng trên tính bằng mili giây ---------- */
const isClock = n => /^(performance|Date)\.now\(\)$/.test(bare(n).getText());
const isTest = n => ts.isCallExpression(n) && /^test(\.\w+)?$/.test(n.expression.getText()) && n.arguments.length > 1 && ts.isFunctionLike(n.arguments.at(-1));
/** Tên của test chứa n, và test đó có @perf ở tag hay ở tên không. n nằm trong hàm dùng chung thì tên là '' */
function where(n) { for (let p = n; p; p = p.parent) if (isTest(p)) return { test: p.arguments[0].getText().slice(1, -1), perf: p.arguments.slice(0, -1).some(a => /@perf\b/.test(a.getText())) }; return { test: '', perf: false }; }
/** Câu lệnh ngoài cùng chứa n: biến khai báo trong một test không lẫn với biến cùng tên của test khác */
const unitOf = n => { while (!ts.isSourceFile(n.parent)) n = n.parent; return n; };

/** Tên mang mốc giờ (stamps) và khoảng thời gian (spans) trong một file; shared: các tên đó ở file dùng chung */
function timing(sf, shared = { stamps: [], spans: [] }) {
  const stamps = new Set(shared.stamps); const spans = new Set(shared.spans); const local = new Map();
  walk(sf, n => { if ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n)) && ts.isIdentifier(n.name)) { const u = unitOf(n); if (!local.has(u)) local.set(u, new Set()); local.get(u).add(n.name.text); } });
  // Thuộc tính (window.__t0, r.ms) dùng chung cho cả file; biến thì theo câu lệnh ngoài cùng
  const key = n => { n = bare(n); if (ts.isPropertyAccessExpression(n)) return '.' + n.name.text; if (ts.isElementAccessExpression(n)) return key(n.expression); if (!ts.isIdentifier(n)) return ''; const u = unitOf(n); return local.get(u)?.has(n.text) ? `${u.pos}:${n.text}` : n.text; };
  const isStamp = n => isClock(n) || stamps.has(key(n));
  const inObserver = n => { for (let p = n; p; p = p.parent) if (ts.isNewExpression(p) && p.expression.getText() === 'PerformanceObserver') return true; return false; };
  const timed = x => has(x, n => (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.MinusToken && isStamp(n.left) && isStamp(n.right))
    || (ts.isPropertyAccessExpression(n) && n.name.text === 'duration' && inObserver(n))
    || ((ts.isIdentifier(n) || ts.isPropertyAccessExpression(n)) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && spans.has(key(n))));
  const assign = (to, value) => { const k = key(to); if (k && isStamp(value)) stamps.add(k); else if (k && timed(value)) spans.add(k); };
  for (let size = -1; size !== stamps.size + spans.size;) {
    size = stamps.size + spans.size;
    walk(sf, n => {
      if (ts.isVariableDeclaration(n) && n.initializer) {
        if (ts.isIdentifier(n.name)) assign(n.name, n.initializer);
        // const { pages, ms } = await save(): chỉ trường mang thời gian
        else for (const e of n.name.elements) if (ts.isBindingElement(e) && ts.isIdentifier(e.name) && spans.has('.' + (e.propertyName || e.name).getText())) spans.add(key(e.name));
      }
      if (ts.isFunctionDeclaration(n) && n.name && n.body && timed(n.body)) spans.add(key(n.name));
      if (ts.isBinaryExpression(n) && [ts.SyntaxKind.EqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken].includes(n.operatorToken.kind)) assign(n.left, n.right);
      if (ts.isPropertyAssignment(n) && isStamp(n.initializer)) stamps.add('.' + n.name.getText());
      else if (ts.isPropertyAssignment(n) && !ts.isFunctionLike(bare(n.initializer)) && timed(n.initializer)) spans.add('.' + n.name.getText());
      if (ts.isShorthandPropertyAssignment(n) && spans.has(key(n.name))) spans.add('.' + n.name.text);
      if (called(n) === 'push' && target(n) && n.arguments.some(timed)) spans.add(key(target(n)));
    });
  }
  return { stamps, spans, timed };
}
/** files: kết quả của e2eFiles(). Mỗi expect(thời gian).toBeLessThan…(…): { file, line, test, perf } */
export function msLimits(files) {
  const shared = { stamps: [], spans: [] };
  for (const [f, code] of Object.entries(files)) if (!f.endsWith('.spec.ts') && code.includes('.now()')) { const t = timing(parse(code, f)); for (const k of ['stamps', 'spans']) shared[k].push(...[...t[k]].filter(x => x.startsWith('.__'))); }
  return Object.entries(files).flatMap(([f, code]) => {
    const sf = parse(code, f); const { timed } = timing(sf, shared); const out = [];
    walk(sf, n => { const e = /^toBeLessThan/.test(called(n)) && target(n) && bare(target(n)); if (e && called(e) === 'expect' && timed(e.arguments[0])) out.push({ file: f, line: lineOf(sf, n), ...where(n) }); });
    return out;
  });
}

/** Mỗi { timeout: số } ngắn hơn 5 giây, hạn mặc định của expect: { file, line, test, perf }. Bỏ qa/: bộ đó chạy tay, không chạy trên CI. */
export function shortDeadlines(files) {
  return Object.entries(files).filter(([f]) => !f.startsWith('qa/')).flatMap(([f, code]) => {
    const sf = parse(code, f); const out = [];
    walk(sf, n => { if (ts.isPropertyAssignment(n) && n.name.getText() === 'timeout' && ts.isNumericLiteral(n.initializer) && Number(n.initializer.text) < 5000) out.push({ file: f, line: lineOf(sf, n), ...where(n) }); });
    return out;
  });
}

/* ---------- 3. Chờ một khoảng cố định ---------- */
const isSleep = n => ts.isNewExpression(n) && n.expression.getText() === 'Promise' && /^\(?(\w+)\)? => (\{ )?setTimeout\((\(\) => )?\1\b[^;]*;?( \})?$/.test(n.arguments?.[0]?.getText() || '');
/** Số dòng của từng waitForTimeout, new Promise(r => setTimeout(r, …)), và lời gọi hàm chờ trong cùng file (const pause = ms => new Promise(…)) */
export function fixedWaits(code, name) {
  const sf = parse(code, name); const out = []; const pauses = new Set();
  walk(sf, n => { if (ts.isVariableDeclaration(n) && n.initializer && ts.isArrowFunction(n.initializer) && isSleep(n.initializer.body)) pauses.add(n.name.getText()); });
  walk(sf, n => { if ((ts.isIdentifier(n) && n.text === 'waitForTimeout') || isSleep(n) || (ts.isCallExpression(n) && pauses.has(n.expression.getText()))) out.push(lineOf(sf, n)); });
  return out;
}
export function countWaits(files) { return Object.fromEntries(Object.entries(files).map(([f, code]) => [f, fixedWaits(code, f).length]).filter(([, n]) => n)); }
/** File có nhiều lời gọi hơn mốc. File không có trong mốc là 0. */
export const moreWaits = (baseline, now) => Object.entries(now).filter(([f, n]) => n > (baseline[f] || 0)).map(([f, n]) => `${f}: ${baseline[f] || 0} → ${n}`);
/** Mốc mới: số nhỏ hơn trong hai số; file không còn lời gọi nào thì bỏ */
export const lowerBaseline = (baseline, now) => Object.fromEntries(Object.entries(baseline).map(([f, n]) => [f, Math.min(n, now[f] || 0)]).filter(([, n]) => n));

function main(argv) {
  const now = countWaits(e2eFiles()); const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')); const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  const more = moreWaits(baseline, now); console.log(`tests/e2e: ${sum(now)} lần chờ cố định, mốc ${sum(baseline)}`);
  if (argv.includes('--update')) { writeFileSync(BASELINE, JSON.stringify(lowerBaseline(baseline, now), null, 2) + '\n'); console.log(`Đã ghi ${path.relative(ROOT, BASELINE)}`); }
  if (more.length) console.error(`Nhiều lần chờ cố định hơn mốc:\n  ${more.join('\n  ')}`);
  return more.length ? 1 : 0;
}
const entry = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : '';
if (import.meta.url === entry) process.exitCode = main(process.argv.slice(2));
