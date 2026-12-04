import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DEV_DIR, ROOT, readDevWhisper } from '../../scripts/whisper-dev-env.mjs';
import { inferenceFields, pickLang, firstSpeech, type WhisperLang } from '../../src/transcript/whisper-lang';
import { whisperLines } from '../../src/transcript/whisper-lines';
import { noisy, readWav, wer, writeWav } from './wer-lib';

/* Benchmark WER tiếng Việt (#62): npm run test:wer
   Chạy whisper-server thật (npm run whisper:dev) với đúng tham số app dùng (electron/whisper.ts serverArgs) và đúng trường form
   (src/transcript/whisper-lang.ts inferenceFields), lọc bằng whisperLines như app. Mỗi cấu hình chạy 5 câu say -v Linh,
   bản sạch và bản có nhiễu micro USB giả lập (seed cố định). In bảng WER + hệ số thời gian thực (RTF).
   WER_REPORT=<file.md> thì ghi bảng và chi tiết từng câu vào file đó (phần nhận xét của docs/reports/wer-<ngày>.md viết tay);
   WER_BASELINE_WRITE=1 thì ghi tests/wer/baseline.json.
   Cổng: WER cấu hình mặc định không được tăng quá 5 điểm so với baseline.json.
   Model: WER_MODELS_DIR (mặc định resources/whisper-dev/models), file ggml-large-v3-turbo-q5_0.bin và ggml-large-v3-q5_0.bin.
   Thiếu whisper-server hay model thì bỏ qua như tests/e2e/electron/whisper-dev.spec.ts. */

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => ROOT, getPath: () => ROOT, on: () => {} } }));
const { serverArgs } = await import('../../electron/whisper');

const FIX = path.join(import.meta.dirname, 'fixtures');
const BASELINE = path.join(import.meta.dirname, 'baseline.json');
const MODELS_DIR = process.env.WER_MODELS_DIR || path.join(DEV_DIR, 'models');
const TURBO = 'ggml-large-v3-turbo-q5_0.bin'; const LARGE = 'ggml-large-v3-q5_0.bin';
/** Cấu hình mặc định của app: model đóng gói (electron/whisper.ts DEFAULT_MODEL), tiếng Việt, VAD bật, không từ vựng */
const DEFAULT_ID = 'turbo · vi · vad';
const GATE_POINTS = 5;
const VOCAB = 'deploy, staging, API, dashboard, merge';

const dev = readDevWhisper();
const vad = dev?.vad && existsSync(dev.vad) ? dev.vad : '';
const has = (m: string) => existsSync(path.join(MODELS_DIR, m));
const ready = !!dev && existsSync(dev.bin) && has(TURBO);

type Lang = WhisperLang | 'auto' | 'auto-vi';
interface Cfg { id: string; model: string; lang: Lang; vad: boolean; vocab?: boolean }
const ALL: Cfg[] = [
  { id: DEFAULT_ID, model: TURBO, lang: 'vi', vad: true },
  { id: 'turbo · auto (whisper) · vad', model: TURBO, lang: 'auto', vad: true },
  { id: 'turbo · auto (nghiêng vi, #63) · vad', model: TURBO, lang: 'auto-vi', vad: true },
  { id: 'turbo · vi · không vad', model: TURBO, lang: 'vi', vad: false },
  { id: 'turbo · vi · vad · từ vựng', model: TURBO, lang: 'vi', vad: true, vocab: true },
  { id: 'large-v3 · vi · vad', model: LARGE, lang: 'vi', vad: true },
  { id: 'large-v3 · auto (whisper) · vad', model: LARGE, lang: 'auto', vad: true },
  { id: 'large-v3 · auto (nghiêng vi, #63) · vad', model: LARGE, lang: 'auto-vi', vad: true },
];
const CONFIGS = ALL.filter(c => has(c.model) && (!c.vad || vad));

const clips = readdirSync(FIX).filter(f => f.endsWith('.wav')).sort().map(f => {
  const id = f.replace(/\.wav$/, ''); const { samples } = readWav(readFileSync(path.join(FIX, f)));
  return { id, ref: readFileSync(path.join(FIX, id + '.txt'), 'utf8').trim(), clean: samples };
});
// Mỗi câu một bản sạch và một bản ồn (seed theo thứ tự câu)
const inputs = clips.flatMap((c, i) => [
  { id: c.id, kind: 'sạch', ref: c.ref, pcm: c.clean },
  { id: c.id, kind: 'ồn', ref: c.ref, pcm: noisy(c.clean, i + 1) },
]);

const procs: ChildProcess[] = [];
afterAll(() => { for (const p of procs) p.kill('SIGKILL'); });

function freePort(): Promise<number> {
  return new Promise((res, rej) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => res(p)); }); s.on('error', rej); });
}
async function startServer(model: string, useVad: boolean) {
  const port = await freePort(); const reqPath = '/' + 'a'.repeat(32);
  const p = spawn(dev!.bin, serverArgs(path.join(MODELS_DIR, model), port, reqPath, useVad ? vad : ''), { stdio: 'ignore' });
  procs.push(p);
  const base = `http://127.0.0.1:${port}${reqPath}`;
  for (let i = 0; i < 600; i++) {
    // Có --request-path thì / trả 404: có phản hồi HTTP là server đã nạp model xong
    try { await fetch(`http://127.0.0.1:${port}/`); return { base, stop: () => p.kill('SIGTERM') }; } catch { /* chưa sẵn sàng */ }
    await new Promise(r => setTimeout(r, 200));
  }
  p.kill('SIGKILL'); throw new Error(`whisper-server không chạy được với ${model}`);
}
async function infer(base: string, pcm: Float32Array, fields: [string, string][]) {
  const fd = new FormData(); fd.append('file', new Blob([new Uint8Array(writeWav(pcm))], { type: 'audio/wav' }), 'tawny.wav');
  for (const [k, v] of fields) fd.append(k, v);
  const r = await fetch(base + '/inference', { method: 'POST', body: fd });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

interface Row { id: string; model: string; clean: number; noisy: number; all: number; rtf: number; langs: string }
const rows: Row[] = [];
const detail: string[] = [];

describe.skipIf(!ready)('WER whisper tiếng Việt (#62)', () => {
  it('chạy mọi cấu hình, in bảng, giữ cổng so với baseline', async () => {
    const groups = new Map<string, Cfg[]>();
    for (const c of CONFIGS) { const k = `${c.model}|${c.vad}`; groups.set(k, [...(groups.get(k) || []), c]); }
    for (const [, cfgs] of groups) {
      const srv = await startServer(cfgs[0].model, cfgs[0].vad);
      // Lần đầu nạp model và biên dịch shader Metal: chạy nháp một câu, không tính giờ
      await infer(srv.base, inputs[0].pcm, inferenceFields('vi'));
      for (const c of cfgs) {
        const per = { sạch: [] as number[], ồn: [] as number[] }; let audio = 0; let took = 0; const langs: Record<string, number> = {};
        for (const x of inputs) {
          const t0 = performance.now();
          let lang: WhisperLang | 'auto' = c.lang === 'auto-vi' ? 'auto' : c.lang;
          if (c.lang === 'auto-vi') {
            const s0 = firstSpeech(x.pcm.length, i => x.pcm[i]);
            lang = pickLang(await infer(srv.base, x.pcm.subarray(s0, s0 + 30 * 16000), inferenceFields('auto', '', true)));
          }
          const data = await infer(srv.base, x.pcm, inferenceFields(lang, c.vocab ? VOCAB : ''));
          took += performance.now() - t0; audio += x.pcm.length / 16000;
          const got = String(lang === 'auto' ? data.language : lang); langs[got] = (langs[got] || 0) + 1;
          const hyp = whisperLines(data).map(l => l[1]).join(' ');
          const w = wer(x.ref, hyp); per[x.kind as 'sạch' | 'ồn'].push(w);
          detail.push(`| ${c.id} | ${x.id} | ${x.kind} | ${got} | ${(w * 100).toFixed(1)} | ${hyp.replace(/\|/g, '/')} |`);
        }
        const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length * 100;
        rows.push({ id: c.id, model: c.model, clean: avg(per['sạch']), noisy: avg(per['ồn']), all: avg([...per['sạch'], ...per['ồn']]), rtf: took / 1000 / audio, langs: Object.entries(langs).map(([k, v]) => `${k}×${v}`).join(', ') });
      }
      srv.stop();
    }
    const table = ['| Cấu hình | WER sạch % | WER ồn % | WER chung % | RTF | Ngôn ngữ dùng |', '| --- | ---: | ---: | ---: | ---: | --- |',
      ...rows.map(r => `| ${r.id} | ${r.clean.toFixed(1)} | ${r.noisy.toFixed(1)} | ${r.all.toFixed(1)} | ${r.rtf.toFixed(3)} | ${r.langs} |`)].join('\n');
    console.log('\n' + table + '\n');
    if (process.env.WER_REPORT) {
      const out = path.resolve(ROOT, process.env.WER_REPORT); mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out, `${table}\n\n## Chi tiết từng câu\n\n| Cấu hình | Câu | Bản | Ngôn ngữ | WER % | whisper nghe ra |\n| --- | --- | --- | --- | ---: | --- |\n${detail.join('\n')}\n`);
    }
    if (process.env.WER_BASELINE_WRITE) writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(rows.map(r => [r.id, +r.all.toFixed(1)])), null, 2) + '\n');
    expect(rows.length).toBeGreaterThanOrEqual(4);
    // Cổng: cấu hình mặc định không kém baseline quá 5 điểm
    const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};
    const def = rows.find(r => r.id === DEFAULT_ID)!;
    if (typeof base[DEFAULT_ID] === 'number') expect(def.all).toBeLessThanOrEqual(base[DEFAULT_ID] + GATE_POINTS);
  });
});
