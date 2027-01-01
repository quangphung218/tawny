// Quét mã trong tests/e2e/ tìm ba lớp lỗi làm test đỏ dù sản phẩm đúng. tests/unit/e2e-timing.test.ts chạy bộ quét này trong `npm test`.
//   1. firstWindows: chọn cửa sổ Electron theo thứ tự. Cửa sổ nổi mở ra thì thứ tự đổi. Tìm cửa sổ theo URL.
//   2. msLimits, shortDeadlines: ngưỡng trên tính bằng mili giây, và { timeout } ngắn hơn mặc định, ngoài test @perf. Máy chậm thì đỏ.
//   3. fixedWaits: số lần chờ một khoảng cố định (waitForTimeout, setTimeout trong Promise) của mỗi file, so với mốc scripts/e2e-waits-baseline.json. Ít hơn mốc thì vẫn xanh.
//   node scripts/e2e-hygiene.mjs            in số lần chờ cố định so với mốc; nhiều hơn mốc thì thoát 1
//   node scripts/e2e-hygiene.mjs --update   hạ mốc xuống số hiện tại. Không bao giờ nâng mốc.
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
/** Tên được gọi: f(…), a.f(…), a['f'](…) */
const nameOf = n => { n = bare(n); return ts.isIdentifier(n) ? n.text : ts.isPropertyAccessExpression(n) ? n.name.text : ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) ? n.argumentExpression.text : ''; };
const called = n => (ts.isCallExpression(n) ? nameOf(n.expression) : '');
/** Giá trị mà hàm trả về: () => x, hay thân chỉ có return x; không phải hàm như vậy thì null */
const resultOf = n => { n = bare(n); if (!ts.isFunctionLike(n) || !n.body) return null; if (!ts.isBlock(n.body)) return n.body; const last = n.body.statements.at(-1); return last && ts.isReturnStatement(last) && last.expression ? last.expression : null; };
const target = n => { const e = bare(n.expression); return ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e) ? e.expression : null; };

/* ---------- 1. Cửa sổ theo thứ tự ---------- */
/** Số dòng của từng chỗ lấy cửa sổ theo thứ tự từ getAllWindows() của Electron hay app.windows() của Playwright: [0], .at(0), const [w] =,
    .find(…) không xem URL hay tiêu đề; cả khi danh sách đi qua biến, .filter(…) hay [...x]. */
export function firstWindows(code, name) {
  const sf = parse(code, name); const alias = new Set(); const fns = new Set(); const out = new Set();
  const byUrl = f => { const e = f && bare(f); if (!e) return false; const fn = ts.isIdentifier(e) ? declared.get(e.text) : e; return !!fn && /getURL|\burl\b|getTitle|\btitle\b/.test(fn.getText(sf)); };
  const declared = new Map(); walk(sf, n => { if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) declared.set(n.name.text, n.initializer); if (ts.isFunctionDeclaration(n) && n.name) declared.set(n.name.text, n); });
  const list = n => {
    n = bare(n);
    if (ts.isIdentifier(n)) return alias.has(n.text);
    if (ts.isArrayLiteralExpression(n)) return n.elements.some(e => ts.isSpreadElement(e) && list(e.expression));
    const f = called(n); if (!f) return false; const on = target(n); if (!on && fns.has(f)) return true;
    if (f === 'getAllWindows' || (f === 'windows' && on)) return true;
    if (f === 'filter' || f === 'map') return !!on && list(on) && !byUrl(n.arguments[0]);
    return ['slice', 'sort', 'toSorted', 'reverse', 'toReversed', 'concat'].includes(f) && !!on && list(on);
  };
  for (let size = -1; size !== alias.size + fns.size;) {
    size = alias.size + fns.size;
    walk(sf, n => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) { if (list(n.initializer)) alias.add(n.name.text); const v = resultOf(n.initializer); if (v && list(v)) fns.add(n.name.text); }
      if (ts.isFunctionDeclaration(n) && n.name) { const v = resultOf(n); if (v && list(v)) fns.add(n.name.text); }
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left) && list(n.right)) alias.add(n.left.text);
    });
  }
  walk(sf, n => {
    if (ts.isElementAccessExpression(n) && !ts.isStringLiteralLike(n.argumentExpression) && list(n.expression)) out.add(lineOf(sf, n));
    if (ts.isVariableDeclaration(n) && ts.isArrayBindingPattern(n.name) && n.initializer && list(n.initializer)) out.add(lineOf(sf, n));
    // for (const w of getAllWindows()) { …; break; }: chỉ dùng cửa sổ đầu
    if (ts.isForOfStatement(n) && list(n.expression) && has(n.statement, x => ts.isBreakStatement(x) || ts.isReturnStatement(x)) && !byUrl(n.statement)) out.add(lineOf(sf, n));
    const f = called(n); const on = f && target(n);
    if (on && ['at', 'shift', 'pop'].includes(f) && list(on)) out.add(lineOf(sf, n));
    if (on && ['find', 'findLast'].includes(f) && list(on) && !byUrl(n.arguments[0])) out.add(lineOf(sf, n));
  });
  return [...out];
}

/* ---------- 2. Ngưỡng trên tính bằng mili giây ---------- */
const CLOCK = new Set(['performance.now', 'Date.now', 'process.hrtime', 'process.hrtime.bigint', 'process.uptime']);
/** Đọc đồng hồ: performance.now(), Date.now(), +new Date(), new Date().getTime(), event.timeStamp */
const isClock = n => {
  n = bare(n);
  if (ts.isCallExpression(n)) return CLOCK.has(n.expression.getText().replace(/^(window|globalThis|self)\./, '')) || (['getTime', 'valueOf'].includes(called(n)) && !!target(n) && isNow(target(n)));
  if (ts.isPrefixUnaryExpression(n)) return isNow(n.operand);
  return ts.isPropertyAccessExpression(n) && n.name.text === 'timeStamp';
};
const isNow = n => { n = bare(n); return ts.isNewExpression(n) && n.expression.getText() === 'Date' && !n.arguments?.length; };
const isTest = n => ts.isCallExpression(n) && /^test(\.(only|skip|fixme|slow|fail))?$/.test(n.expression.getText()) && n.arguments.length > 1;
const isDescribe = n => ts.isCallExpression(n) && /^test\.describe(\.\w+)*$/.test(n.expression.getText());
const title = n => { const a = n.arguments[0]; return ts.isStringLiteralLike(a) ? a.text : a.getText().replace(/^`|`$/g, ''); };
/** Câu lệnh ngoài cùng chứa n (trong file hay trong describe): biến khai báo trong đó không lẫn với biến cùng tên của test khác */
const unitOf = n => { let u = n; for (let p = n; p.parent; p = p.parent) if (ts.isStatement(p) && (ts.isSourceFile(p.parent) || (ts.isBlock(p.parent) && p.parent.parent.parent && isDescribe(p.parent.parent.parent)))) { u = p; break; } return u; };

const ORDER = new Set([ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken]);
const compares = n => has(n, x => ts.isBinaryExpression(x) && ORDER.has(x.operatorToken.kind));
/** known: tên mang mốc giờ (stamps) và khoảng thời gian (spans) mà file khác đưa vào */
function timing(sf, known) {
  const stamps = new Set(known.stamps); const spans = new Set(known.spans);
  // Biến khai báo bên trong một câu lệnh ngoài cùng thì khoá theo câu lệnh đó; tên cấp file và tên thuộc tính (window.__t0, r.ms) dùng chung
  const local = new Map();
  walk(sf, n => {
    if (!(ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n)) || !ts.isIdentifier(n.name)) return;
    const u = unitOf(n); let top = false; if (ts.isVariableStatement(u)) { let p = n.parent; while (p !== u && !ts.isFunctionLike(p)) p = p.parent; top = p === u; }
    if (!top) { if (!local.has(u)) local.set(u, new Set()); local.get(u).add(n.name.text); }
  });
  const key = n => {
    n = bare(n);
    if (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) { const x = nameOf(n); return x ? '.' + x : key(n.expression); }
    if (!ts.isIdentifier(n)) return '';
    const u = unitOf(n); return local.get(u)?.has(n.text) ? `${u.pos}:${n.text}` : n.text;
  };
  // const now = () => performance.now()
  const clocks = new Set(); walk(sf, n => { const v = ts.isVariableDeclaration(n) && n.initializer ? resultOf(n.initializer) : ts.isFunctionDeclaration(n) && n.name ? resultOf(n) : null; if (v && isClock(v)) clocks.add(n.name.getText()); });
  const isStamp = n => isClock(n) || (ts.isCallExpression(bare(n)) && !target(bare(n)) && clocks.has(called(bare(n)))) || stamps.has(key(n));
  /** performance.measure(…), performance.getEntriesByName(…), và biến giữ kết quả đó */
  const measured = new Set(); const isMeasure = n => has(n, x => /^(measure|getEntriesBy(Name|Type))$/.test(called(x)) || (ts.isIdentifier(x) && measured.has(key(x))));
  walk(sf, n => { if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && !ts.isFunctionLike(bare(n.initializer)) && isMeasure(n.initializer)) measured.add(key(n.name)); });
  const inObserver = n => { for (let p = n; p; p = p.parent) if (ts.isNewExpression(p) && p.expression.getText() === 'PerformanceObserver') return true; return false; };
  const isSpan = n => (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.MinusToken && isStamp(n.left) && isStamp(n.right))
    || (ts.isPropertyAccessExpression(n) && n.name.text === 'duration' && (inObserver(n) || isMeasure(n.expression)))
    || ((ts.isIdentifier(n) || ts.isPropertyAccessExpression(n)) && !(n.parent && ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && spans.has(key(n)));
  const timed = n => has(n, isSpan);
  /** Hàm được gọi trả object viết thẳng ({ pages, ms }): chỉ trường mang thời gian mới tính */
  const objectFns = new Set(); walk(sf, n => { if (ts.isReturnStatement(n) && n.expression && ts.isObjectLiteralExpression(bare(n.expression))) { let p = n.parent; while (p && !ts.isFunctionLike(p)) p = p.parent; const d = p && (p.name || (p.parent && ts.isVariableDeclaration(p.parent) && p.parent.name)); if (d) objectFns.add(d.getText()); } });
  const fields = n => objectFns.has(called(bare(n)));
  /** const fast = ms < 100: biến giữ kết quả so */
  const verdicts = new Set(); const names = b => (ts.isIdentifier(b) ? [b] : b.elements.flatMap(e => (ts.isBindingElement(e) ? names(e.name) : [])));
  const assign = (to, value) => { if (isStamp(value)) { const k = key(to); if (k) stamps.add(k); } else if (timed(value)) { const k = key(to); if (k) { spans.add(k); if (ts.isBinaryExpression(bare(value)) && compares(value)) verdicts.add(k); } } };
  for (let size = -1; size !== stamps.size + spans.size;) {
    size = stamps.size + spans.size;
    walk(sf, n => {
      if (ts.isVariableDeclaration(n) && n.initializer) {
        if (ts.isIdentifier(n.name)) assign(n.name, n.initializer);
        // const { pages, ms } = await save(): chỉ trường mang thời gian, khi biết tên trường đó
        else if (timed(n.initializer)) { const all = names(n.name); const own = all.filter(x => spans.has('.' + (x.parent.propertyName?.getText() || x.text))); for (const x of own.length || fields(n.initializer) ? own : all) spans.add(key(x)); }
      }
      if (ts.isFunctionDeclaration(n) && n.name && n.body && timed(n.body)) spans.add(key(n.name));
      if (ts.isBinaryExpression(n) && [ts.SyntaxKind.EqualsToken, ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken, ts.SyntaxKind.BarBarEqualsToken].includes(n.operatorToken.kind)) assign(n.left, n.right);
      if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name)) { if (isStamp(n.initializer)) stamps.add('.' + n.name.text); else if (!ts.isFunctionLike(bare(n.initializer)) && timed(n.initializer)) spans.add('.' + n.name.text); }
      if (ts.isShorthandPropertyAssignment(n)) { const k = key(n.name); if (spans.has(k)) spans.add('.' + n.name.text); if (stamps.has(k)) stamps.add('.' + n.name.text); }
      if (['push', 'unshift'].includes(called(n)) && target(n) && n.arguments.some(timed)) { const k = key(target(n)); if (k) spans.add(k); }
    });
  }
  return { stamps, spans, timed, isVerdict: n => compares(n) || has(n, x => ts.isIdentifier(x) && verdicts.has(key(x))) };
}

const LESS = new Set(['toBeLessThan', 'toBeLessThanOrEqual']); const MORE = new Set(['toBeGreaterThan', 'toBeGreaterThanOrEqual']);
/** Test chứa n, và test đó hay describe bọc ngoài có tag @perf không */
function where(n) {
  let name = ''; let perf = false;
  for (let p = n; p; p = p.parent) if (isTest(p) || isDescribe(p)) { if (isTest(p) && !name) name = title(p); perf ||= p.arguments.slice(0, -1).some(a => /@perf\b/.test(a.getText())); }
  return { name, perf };
}
/** Hạn mặc định của expect trong Playwright. Hạn ngắn hơn là một ngưỡng mili giây: máy chậm thì đỏ */
const EXPECT_MS = 5000;
/** Mỗi { timeout: n } với n nhỏ hơn EXPECT_MS, viết bằng số hay bằng hằng trong file: { file, line, test, perf }. Bỏ qa/: bộ đó chạy tay, không chạy trên CI. */
export function shortDeadlines(files) {
  return Object.entries(files).filter(([f]) => !f.startsWith('qa/')).flatMap(([f, code]) => {
    const sf = parse(code, f); const nums = new Map(); const num = n => { n = bare(n); return ts.isNumericLiteral(n) ? Number(n.text) : ts.isIdentifier(n) ? nums.get(n.text) : undefined; };
    walk(sf, n => { if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isNumericLiteral(bare(n.initializer))) nums.set(n.name.text, Number(bare(n.initializer).text)); });
    const out = [];
    walk(sf, n => {
      const v = ts.isPropertyAssignment(n) && n.name.getText() === 'timeout' ? num(n.initializer) : ts.isShorthandPropertyAssignment(n) && n.name.text === 'timeout' ? nums.get('timeout') : undefined;
      if (v && v < EXPECT_MS) { const { name, perf } = where(n); out.push({ file: f, line: lineOf(sf, n), test: name, perf }); }
    });
    return out;
  });
}
/** files: kết quả của e2eFiles(). Mỗi chỗ kiểm "nhanh hơn chừng này": { file, line, test, perf }. Ngưỡng dưới ("chờ ít nhất 3 giây") không tính: máy chậm
    không làm nó đỏ. test: tên test chứa chỗ đó, '' khi nằm trong hàm dùng chung. */
export function msLimits(files) {
  const shared = { stamps: new Set(), spans: new Set() }; const parsed = Object.entries(files).map(([f, code]) => [f, parse(code, f)]); const exported = new Map();
  // File dùng chung: hàm export trả thời gian, và biến window.__x mà spec đọc
  for (const [f, sf] of parsed) {
    if (f.endsWith('.spec.ts')) continue; const t = timing(sf, { stamps: [], spans: [] }); const mine = new Set();
    for (const k of ['stamps', 'spans']) for (const x of t[k]) if (x.startsWith('.__')) shared[k].add(x);
    for (const s of sf.statements) if (s.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) for (const d of ts.isVariableStatement(s) ? s.declarationList.declarations : [s]) if (d.name && ts.isIdentifier(d.name) && t.spans.has(d.name.text)) mine.add(d.name.text);
    exported.set(f.replace(/\.ts$/, ''), mine);
  }
  return parsed.flatMap(([f, sf]) => {
    const spans = new Set(shared.spans);
    for (const s of sf.statements) if (ts.isImportDeclaration(s) && s.moduleSpecifier.text.startsWith('.') && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings)) {
      const from = exported.get(path.posix.join(path.posix.dirname(f), s.moduleSpecifier.text).replace(/\.ts$/, ''));
      for (const e of s.importClause.namedBindings.elements) if (from?.has((e.propertyName || e.name).text)) spans.add(e.name.text);
    }
    const { timed, isVerdict } = timing(sf, { stamps: shared.stamps, spans }); const out = [];
    const hit = n => {
      const { name, perf } = where(n);
      if (!out.some(o => o.line === lineOf(sf, n) && o.test === name)) out.push({ file: f, line: lineOf(sf, n), test: name, perf });
    };
    walk(sf, n => {
      // if (ms > 300) throw …
      if (ts.isIfStatement(n) && has(n.thenStatement, ts.isThrowStatement) && has(n.expression, x => ts.isBinaryExpression(x) && ORDER.has(x.operatorToken.kind) && timed(x))) hit(n);
      // assert(ms < 100), assert.ok(ms < 100)
      if (ts.isCallExpression(n) && /^assert(\.(ok|equal|strictEqual))?$/.test(n.expression.getText()) && n.arguments[0] && timed(n.arguments[0]) && isVerdict(n.arguments[0])) hit(n);
      const m = called(n); if (!m || !target(n)) return;
      // expect(x).not.toBe…: tìm lời gọi expect ở đầu chuỗi
      let e = bare(target(n)); let not = false; while (ts.isPropertyAccessExpression(e)) { not ||= e.name.text === 'not'; e = bare(e.expression); }
      if (!ts.isCallExpression(e) || !/^expect(\.(soft|poll))?$/.test(e.expression.getText())) return;
      const got = e.arguments[0]; const want = n.arguments[0]; if (!got) return;
      if ((not ? MORE : LESS).has(m) && timed(got)) hit(n);
      else if ((not ? LESS : MORE).has(m) && want && timed(want) && !timed(got)) hit(n);
      // expect(ms < 300).toBe(true), expect(ms.filter(x => x > 50)).toEqual([]), expect(longTasks).toEqual([])
      else if (!LESS.has(m) && !MORE.has(m) && timed(got) && (isVerdict(got) || (/^to(Strict)?Equal$/.test(m) && want && ts.isArrayLiteralExpression(bare(want)) && !bare(want).elements.length) || (m === 'toHaveLength' && want?.getText() === '0'))) hit(n);
    });
    return out;
  });
}

/* ---------- 3. Chờ một khoảng cố định ---------- */
/** new Promise(r => setTimeout(r, 500)), new Promise(r => { setTimeout(() => r(), 500); }) */
const isSleep = n => {
  n = bare(n); if (!ts.isNewExpression(n) || n.expression.getText() !== 'Promise' || !n.arguments?.[0] || !ts.isFunctionLike(n.arguments[0])) return false;
  const done = n.arguments[0].parameters[0]?.name.getText(); const body = n.arguments[0].body; const only = ts.isBlock(body) ? (body.statements.length === 1 && ts.isExpressionStatement(body.statements[0]) ? body.statements[0].expression : null) : body;
  return !!only && !!done && has(only, x => called(x) === 'setTimeout' && !!x.arguments[0] && has(x.arguments[0], y => ts.isIdentifier(y) && y.text === done));
};
const isSleepNode = n => ts.isNewExpression(n) && isSleep(n);
/** Số dòng của từng chỗ chờ cố định: waitForTimeout (gọi thẳng, page['waitForTimeout'], const { waitForTimeout } = page, truyền làm giá trị), setTimeout trong
    Promise, setTimeout của node:timers/promises, và lời gọi hàm chờ viết trong cùng file (const pause = ms => new Promise(…)) */
export function fixedWaits(code, name) {
  const sf = parse(code, name); const out = [];
  const pauses = new Set(); walk(sf, n => {
    const v = ts.isVariableDeclaration(n) && n.initializer ? resultOf(n.initializer) : ts.isFunctionDeclaration(n) && n.name ? resultOf(n) : null; if (v && isSleep(v)) pauses.add(n.name.getText());
    if (ts.isImportDeclaration(n) && /^(node:)?timers\/promises$/.test(n.moduleSpecifier.text) && n.importClause?.namedBindings && ts.isNamedImports(n.importClause.namedBindings)) for (const e of n.importClause.namedBindings.elements) if ((e.propertyName || e.name).text === 'setTimeout') pauses.add(e.name.text);
  });
  walk(sf, n => { if (((ts.isIdentifier(n) || ts.isStringLiteralLike(n)) && n.text === 'waitForTimeout') || isSleepNode(n) || (ts.isCallExpression(n) && !target(n) && pauses.has(called(n)))) out.push(lineOf(sf, n)); });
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
