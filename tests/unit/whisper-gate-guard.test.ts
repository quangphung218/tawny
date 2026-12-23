import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* #61: mọi request /inference tới whisper-server phải đi qua bộ xếp lượt (src/transcript/whisper-gate.ts), không thì đoạn của
   lời thoại trực tiếp lại phải chờ hết một request dài. Quét toàn bộ src/. */
const SRC = path.resolve(__dirname, '../../src');
const files = (dir: string): string[] => readdirSync(dir).flatMap(f => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.(ts|js|mjs)$/.test(f) ? [p] : []; });
const rel = (p: string) => path.relative(SRC, p).split(path.sep).join('/');
// Chỉ http.ts định nghĩa đường /inference; chỉ whisper.ts gọi nó (và chỉ bên trong callback của whisperGate.run/tryRun)
const ROUTE_OK = ['ai/http.ts'];
const CALLER_OK = ['ai/http.ts', 'transcript/whisper.ts'];

/** Thay comment bằng khoảng trắng cùng độ dài (giữ vị trí); chuỗi giữ nguyên */
function stripComments(s: string) {
  let out = ''; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '*') { const j = s.indexOf('*/', i + 2); const e = j < 0 ? s.length : j + 2; out += s.slice(i, e).replace(/[^\n]/g, ' '); i = e; continue; }
    if (c === '/' && s[i + 1] === '/' && s[i - 1] !== ':') { let e = s.indexOf('\n', i); if (e < 0) e = s.length; out += ' '.repeat(e - i); i = e; continue; }
    if (c === "'" || c === '"' || c === '`') { const e = skipString(s, i); out += s.slice(i, e); i = e; continue; }
    out += c; i++;
  }
  return out;
}
/** Vị trí ngay sau chuỗi bắt đầu ở i (', ", `; template có ${…} lồng nhau) */
function skipString(s: string, i: number): number {
  const q = s[i]; i++;
  while (i < s.length && s[i] !== q) {
    if (s[i] === '\\') { i += 2; continue; }
    if (q === '`' && s[i] === '$' && s[i + 1] === '{') { i = closeOf(s, i + 1) + 1; continue; }
    i++;
  }
  return i + 1;
}
/** Vị trí dấu đóng khớp với dấu mở ( hoặc { ở i, bỏ qua chuỗi */
function closeOf(s: string, i: number): number {
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === "'" || c === '"' || c === '`') { k = skipString(s, k) - 1; continue; }
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') { depth--; if (depth === 0) return k; }
  }
  return s.length;
}

export function violations(sources: Record<string, string>) {
  const out: string[] = [];
  for (const [f, raw] of Object.entries(sources)) {
    const code = stripComments(raw);
    // Chữ hiển thị (i18n/) chỉ nhắc tên route, không gọi
    if (/\/inference\b/.test(code) && !ROUTE_OK.includes(f) && !f.startsWith('i18n/')) out.push(`${f}: '/inference'`);
    if (f === 'ai/http.ts') continue;
    // Câu import (bỏ qua khi tìm chỗ dùng) và các tên trỏ tới whisperInference: import { … as x }, import * as ns
    const imports: [number, number][] = []; const names = new Set(['whisperInference']); const spaces: string[] = [];
    for (const m of code.matchAll(/\bimport\b[^;'"`]*?\bfrom\s*(['"])([^'"]*)\1/g)) {
      imports.push([m.index!, m.index! + m[0].length]);
      if (!/ai\/http$/.test(m[2])) continue;
      const named = /\{([^}]*)\}/.exec(m[0]);
      if (named) named[1].split(',').map(x => x.trim()).filter(x => /^whisperInference\b/.test(x)).forEach(x => names.add(x.split(/\s+as\s+/).pop()!.trim()));
      const ns = /\*\s*as\s+([\w$]+)/.exec(m[0]); if (ns) spaces.push(ns[1]);
    }
    // Lời gọi hợp lệ phải nằm trong dấu ngoặc của whisperGate.run(…) / whisperGate.tryRun(…), hay liveModelGate của server model nhanh (#330)
    const spans: [number, number][] = [];
    for (const m of code.matchAll(/\b(?:whisperGate|liveModelGate)\s*\.\s*(run|tryRun)\s*\(/g)) { const open = m.index! + m[0].length - 1; spans.push([open, closeOf(code, open)]); }
    const refs: number[] = [];
    for (const n of names) for (const m of code.matchAll(new RegExp(`(?<![\\w$.])${n.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))) refs.push(m.index!);
    for (const ns of spaces) for (const m of code.matchAll(new RegExp(`(?<![\\w$.])${ns}\\s*(\\.\\s*whisperInference\\b|\\[\\s*['"\`]whisperInference['"\`]\\s*\\])`, 'g'))) refs.push(m.index!);
    // Đường nào cũng phải nhắc tới chữ whisperInference (kể cả ns.whisperInference); dynamic import thì chữ đó vẫn hiện ra
    for (const m of code.matchAll(/\bwhisperInference\b/g)) if (!refs.some(r => m.index! >= r && m.index! < r + 80)) refs.push(m.index!);
    for (const at of refs) {
      if (imports.some(([a, b]) => at >= a && at < b)) continue;
      const line = code.slice(0, at).split('\n').length;
      if (!CALLER_OK.includes(f)) { out.push(`${f}:${line}: whisperInference ngoài transcript/whisper.ts`); continue; }
      if (!spans.some(([a, b]) => at > a && at < b)) out.push(`${f}:${line}: whisperInference ngoài whisperGate.run/tryRun`);
    }
  }
  return out;
}

describe('guard: request /inference đi qua whisperGate (#61)', () => {
  it('toàn bộ src/', () => {
    const src = Object.fromEntries(files(SRC).map(p => [rel(p), readFileSync(p, 'utf8')]));
    expect(violations(src)).toEqual([]);
  });

  const W = 'transcript/whisper.ts';
  it.each([
    ['gọi thẳng, không qua gate', { [W]: "import { whisperInference } from '../ai/http';\nasync function x() { const r = await whisperInference(u, fd, s); }" }],
    ['import alias', { [W]: "import { whisperRoot, whisperInference as wi } from '../ai/http';\nasync function x() { await wi(u, fd); }" }],
    ['xuống dòng trong import', { [W]: "import {\n  whisperInference,\n} from '../ai/http';\nasync function x() {\n  await whisperInference(\n    u, fd);\n}" }],
    ['gán qua biến', { [W]: "import { whisperInference } from '../ai/http';\nconst call = whisperInference;\nawait call(u, fd);" }],
    ['httpFetch thẳng tới /inference ở file khác', { 'recording/live-tap.ts': "await httpFetch(base + '/inference', { method: 'POST' });" }],
    ['template string /inference', { 'transcript/live.ts': 'await fetch(`${base}/inference`);' }],
    ['hàm send truyền cho gate nhưng gọi thẳng', { [W]: "import { whisperInference } from '../ai/http';\nconst send = async () => {\n  const res = await whisperInference(u, fd);\n};\nreturn await send();" }],
    // Hai probe của reviewer (20261206-034913)
    ['gọi thẳng ngay sau một lời gọi qua gate', { [W]: "import { whisperInference } from '../ai/http';\nawait whisperGate.run('file', s, async () => 1);\nconst r = await whisperInference(u, fd, s);" }],
    ['import * as http', { [W]: "import * as http from '../ai/http';\nawait http.whisperInference(u, fd);" }],
    ['import * as http, gọi bằng ngoặc vuông', { [W]: "import * as http from '../ai/http';\nawait http['whisperInference'](u, fd);" }],
    ['dynamic import', { [W]: "const { whisperInference: wi } = await import('../ai/http');\nawait wi(u, fd);" }],
    ['gọi trong ngoặc của lời gọi khác ngay sau gate', { [W]: "import { whisperInference } from '../ai/http';\nawait whisperGate.run('file', s, async () => 1); log(await whisperInference(u, fd));" }],
    ['file khác gọi whisperInference', { 'recording/live-tap.ts': "import { whisperInference } from '../ai/http';\nawait whisperInference(u, fd);" }],
  ])('bắt được: %s', (_name, src) => {
    expect(violations(src).length).toBeGreaterThan(0);
  });
  it.each([
    ['gọi trong whisperGate.run', "import { whisperInference } from '../ai/http';\nawait whisperGate.run('file', s, async () => {\n  const res = await whisperInference(u, fd, s);\n});"],
    ['gọi trong whisperGate.tryRun, có chuỗi chứa ngoặc', "import { whisperInference } from '../ai/http';\nawait whisperGate.tryRun(async () => { log(')'); return j(await whisperInference(u, fd, s)); });"],
    ['comment nhắc whisperInference', "// whisperInference gọi qua gate\nconst x = 1;"],
  ])('không bắt nhầm: %s', (_name, src) => {
    expect(violations({ [W]: src })).toEqual([]);
  });
});
