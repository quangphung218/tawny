import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* #61: mọi request /inference tới whisper-server phải đi qua bộ xếp lượt (src/transcript/whisper-gate.ts), không thì đoạn của
   lời thoại trực tiếp lại phải chờ hết một request dài. Quét toàn bộ src/. */
const SRC = path.resolve(__dirname, '../../src');
const files = (dir: string): string[] => readdirSync(dir).flatMap(f => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.(ts|js|mjs)$/.test(f) ? [p] : []; });
const rel = (p: string) => path.relative(SRC, p).split(path.sep).join('/');
// Chỉ http.ts định nghĩa đường /inference; chỉ whisper.ts gọi nó
const ROUTE_OK = ['ai/http.ts'];
const CALLER_OK = ['ai/http.ts', 'transcript/whisper.ts'];
// Mỗi chỗ gọi trong whisper.ts nằm ngay trong callback của whisperGate.run/tryRun (hoặc hàm send truyền cho chúng)
const GATED = /(whisperGate\.(run|tryRun)\([^]*?|const send = async \(\) => \{[^]*?)$/;

export function violations(sources: Record<string, string>) {
  const out: string[] = [];
  for (const [f, s] of Object.entries(sources)) {
    // Bỏ comment; chữ hiển thị (i18n/) chỉ nhắc tên route, không gọi
    const code = s.replace(/\/\*[^]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    if (/\/inference\b/.test(code) && !ROUTE_OK.includes(f) && !f.startsWith('i18n/')) out.push(`${f}: '/inference'`);
    const imp = /import\s*\{([^}]*)\}\s*from\s*['"][^'"]*ai\/http['"]/.exec(s);
    const names = imp ? imp[1].split(',').map(x => x.trim()).filter(x => /^whisperInference\b/.test(x)).map(x => x.split(/\s+as\s+/).pop()!.trim()) : [];
    if (/\bwhisperInference\b/.test(s) && !CALLER_OK.includes(f)) out.push(`${f}: whisperInference`);
    if (f !== 'transcript/whisper.ts') continue;
    for (const name of names) {
      const re = new RegExp(`\\b${name}\\b`, 'g'); let m;
      while ((m = re.exec(s))) {
        if (s.slice(Math.max(0, m.index - 12), m.index).includes('import') || /\{[^}]*$/.test(s.slice(Math.max(0, m.index - 80), m.index)) && s.slice(m.index).match(/^[\w\s,]*\}\s*from/)) continue;
        // Gán qua biến (const f = whisperInference) cũng tính là một chỗ gọi
        const before = s.slice(Math.max(0, m.index - 300), m.index);
        // Hàm send chỉ được truyền cho whisperGate, không gọi thẳng send()
        const after = s.slice(m.index, m.index + 800);
        const viaSend = /const send = async \(\) => \{[^]*?$/.test(before) && !/whisperGate\.(run|tryRun)\([^]*?$/.test(before);
        const sendOk = !viaSend || (/whisperGate\.(run|tryRun)\([^()]*\bsend\)/.test(after) && !/\bsend\(\)/.test(after));
        if (!GATED.test(before) || !sendOk) out.push(`${f}:${s.slice(0, m.index).split('\n').length}: ${name} ngoài whisperGate`);
      }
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
    ['hàm send gọi thẳng', { [W]: "import { whisperInference } from '../ai/http';\nconst send = async () => {\n  const res = await whisperInference(u, fd);\n};\nreturn await send();" }],
    ['file khác gọi whisperInference', { 'recording/live-tap.ts': "import { whisperInference } from '../ai/http';\nawait whisperInference(u, fd);" }],
  ])('bắt được: %s', (_name, src) => {
    expect(violations(src).length).toBeGreaterThan(0);
  });
  it('không bắt nhầm: gọi trong whisperGate.run', () => {
    expect(violations({ [W]: "import { whisperInference } from '../ai/http';\nawait whisperGate.run('file', s, async () => {\n  const res = await whisperInference(u, fd, s);\n});" })).toEqual([]);
  });
});
