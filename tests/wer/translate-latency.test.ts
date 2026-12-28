import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DEV_DIR, ROOT, readDevWhisper } from '../../scripts/whisper-dev-env.mjs';
import type { TranscriptLine } from '../../src/data/types';
import { speakerOf } from '../../src/transcript/channels';
import { LiveSession } from '../../src/transcript/live';
import { SEG_RATE } from '../../src/transcript/segmenter';
import { namesIn } from '../../src/data/terms';
import { lineTr, linesBefore, Translator } from '../../src/transcript/translate';
import { inferenceFields } from '../../src/transcript/whisper-lang';
import { whisperLines } from '../../src/transcript/whisper-lines';
import { infer, killServers, startServer } from './server';
import { readWav } from './wer-lib';

/* Độ trễ dịch trực tiếp (#287): npm run test:translate-latency
   Câu tiếng Anh đọc bằng `say` (macOS) đưa vào LiveSession và Translator của app như tiếng của "Người khác". whisper-server và llama-server
   là bản thật, llama-server chạy qua electron/translate.ts. Khác với live-latency.test.ts, ở đây dùng ĐỒNG HỒ THẬT: hai model tranh nhau một GPU
   nên không giả thời gian được. Bốn lượt (20 câu có nghỉ, nói liền 60 giây; có dịch và không dịch), khoảng 5 phút.
   Trễ chép = lúc câu gốc hiện − lúc câu nói xong. Trễ dịch = lúc bản dịch hiện − lúc câu nói xong.

   Biến môi trường: TRANSLATE_MODEL=<file .gguf> (bắt buộc), WHISPER_DIR=<thư mục whisper-dev khác>, LIVE_ONLY (tên trường hợp chứa chuỗi này),
   LIVE_REPORT=<file.md>. Thiếu server, model hay `say` thì bỏ qua. */
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-tr-latency-'));
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => ROOT, getPath: () => tmp, on: () => {} }, ipcMain: { handle() {}, on() {} } }));
const { serverArgs } = await import('../../electron/whisper'); const tr = await import('../../electron/translate');
const sh = promisify(execFile);

const DIR = process.env.WHISPER_DIR || DEV_DIR; const dev = readDevWhisper(path.join(DIR, 'whisper-dev.json')); const MODEL = process.env.TRANSLATE_MODEL || '';
const ready = !!dev && process.platform === 'darwin' && !!MODEL && existsSync(MODEL) && existsSync(path.join(ROOT, 'resources/llama/bin/llama-server'));
const TEXT = ['Good morning everyone, let us get started.', 'Last week the team finished the login page.', 'The customer wants to see a demo on Friday.', 'I think we should agree on the design before we build the report.', 'The payment flow still has two open bugs.',
  'Helen will send the list of issues this afternoon.', 'Our server costs went up a lot this month.', 'We need to understand the reason before we buy more machines.', 'The testing team asked for three more days to run every scenario again.', 'I agree, but we will not move the release date.',
  'Michael will call the partner about the new contract.', 'The setup guide needs a complete rewrite.', 'Does anyone have a problem to share?', 'My computer gets slow when I open many windows.', 'Then we will look at that together after lunch.',
  'The next meeting is on Monday morning.', 'Please do not deploy anything on Thursday night.', 'About forty percent of users never open the settings page.', 'If the build fails again, roll back to the last version.', 'Thank you all for joining today.'];
const NAMES = ['Helen', 'Michael'];

function speak(i: number): Float32Array {
  const f = path.join(tmp, `${i}.wav`); if (!existsSync(f)) { mkdirSync(tmp, { recursive: true }); execFileSync('say', ['-v', 'Samantha', '-o', f, '--data-format=LEI16@16000', TEXT[i]!]); }
  const { samples } = readWav(readFileSync(f)); const loud = (k: number) => { let s = 0; for (let j = k; j < k + 160; j++) s += samples[j]! ** 2; return Math.sqrt(s / 160) > 0.004; };
  let a = 0; while (a + 160 < samples.length && !loud(a)) a += 160; let b = samples.length - 160; while (b > a && !loud(b)) b -= 160; return samples.slice(a, b + 160);
}
/** seconds: nói liền tới khi đủ chừng ấy giây; 0 thì mỗi câu một lần */
function clip(pause: number, seconds = 0) {
  const parts: Float32Array[] = []; let sec = 0; for (let i = 0; seconds ? sec < seconds : i < TEXT.length; i++) { const p = speak(i % TEXT.length); parts.push(p); sec += p.length / SEG_RATE; }
  const gap = Math.round(pause * SEG_RATE); const pcm = new Float32Array(parts.reduce((s, p) => s + p.length + gap, SEG_RATE)); let at = SEG_RATE / 2; const ends: number[] = [];
  for (const p of parts) { pcm.set(p, at); at += p.length; ends.push(at / SEG_RATE); at += gap; } return { pcm, ends };
}
const pctl = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]! : NaN; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function gpu() { const { stdout } = await sh('ioreg', ['-r', '-d', '1', '-c', 'IOAccelerator']); return Number(/"Device Utilization %"=(\d+)/.exec(stdout)?.[1] || 0); }
/** Bộ nhớ của tiến trình (MB): RSS (gồm file model đang map), rồi phần riêng của tiến trình theo lệnh footprint */
async function memory(name: string) { const { stdout } = await sh('ps', ['-axo', 'rss=,comm=']); const rss = stdout.split('\n').filter(l => l.trim().endsWith(`/${name}`)).map(l => parseInt(l, 10) / 1024); return `${Math.round(Math.max(0, ...rss))} (riêng ${Math.round(await footprint(name))})`; }
async function footprint(name: string) { try { const { stdout } = await sh('footprint', ['-p', name]); const m = /Footprint:\s*([\d.]+)\s*(KB|MB|GB)/.exec(stdout); return m ? Number(m[1]) * ({ KB: 1 / 1024, MB: 1, GB: 1024 } as any)[m[2]!] : NaN; } catch { return NaN; } }

async function record(base: string, c: ReturnType<typeof clip>, translate: boolean) {
  const lines: TranscriptLine[] = []; const shown = new Map<TranscriptLine, number>(); const done = new Map<TranscriptLine, number>(); const seg: number[] = []; const use: number[] = []; let t0 = 0; const now = () => (performance.now() - t0) / 1000;
  const abort = new Map<number, AbortController>(); let aborts = 0;
  const t = translate ? new Translator({ send: a => { const x = new AbortController(); abort.set(a.id, x); return Promise.race([tr.translateLine(a).then(x => x || ''), new Promise<string>(r => x.signal.addEventListener('abort', () => { r(''); }))]); }, abort: id => { aborts++; abort.get(id)?.abort(); }, onChange: l => { done.set(l, now()); } }) : null;
  const s = new LiveSession({
    async transcribe(x, prev) { const a = performance.now(); const data = await infer(base, x.pcm, inferenceFields('en')); seg.push(performance.now() - a); return whisperLines(data, speakerOf('them'), prev); },
    onLine: l => { lines.push(l); shown.set(l, now()); t?.add(l, linesBefore(lines, l, () => true), { names: namesIn(l[1], NAMES) }); }, onBusy: on => t?.hold(on),
  });
  t0 = performance.now(); const STEP = SEG_RATE / 10; let live = true; const watch = (async () => { while (live) { use.push(await gpu().catch(() => 0)); await wait(1000); } })();
  for (let i = 0; i < c.pcm.length; i += STEP) { await wait((i + STEP) / SEG_RATE * 1000 - (performance.now() - t0)); s.feed(new Float32Array(STEP), c.pcm.slice(i, i + STEP)); }
  await s.finish(60_000); await wait(translate ? 4000 : 0); live = false; await watch; t?.stop();
  const end = (l: TranscriptLine) => c.ends.reduce((a, e) => (Math.abs(e - l[3]!) < Math.abs(a - l[3]!) ? e : a));
  const ok = lines.filter(l => lineTr(l)?.tr);
  return { lines, orig: lines.map(l => shown.get(l)! - end(l)), trans: ok.map(l => done.get(l)! - end(l)), after: ok.map(l => done.get(l)! - shown.get(l)!), lost: translate ? lines.length - ok.length : 0, aborts, seg, use };
}

afterAll(async () => { killServers(); await tr.quitTranslate(); });
describe.skipIf(!ready)('độ trễ dịch trực tiếp (#287)', () => {
  it('đo, in bảng', async () => {
    vi.stubEnv('TAWNY_LLAMA_BIN', path.join(ROOT, 'resources/llama/bin/llama-server')); vi.stubEnv('TAWNY_LLAMA_MODEL', MODEL); await tr.setupTranslate(() => true, async () => MODEL);
    const srv = await startServer(dev!.bin, (port, p) => serverArgs(dev!.model, port, p, dev!.vad && existsSync(dev!.vad) ? dev!.vad : '')); await infer(srv.base, speak(0), inferenceFields('en'));
    const out = ['| Lời nói | Dịch | Chép: trung vị / 95 % (s) | Dịch: trung vị / 95 % / chậm nhất (s) | Riêng model dịch: trung vị (s) | Câu không có bản dịch | Lượt nhường whisper | ms mỗi đoạn whisper | GPU trung bình % | RAM llama / whisper (MB) |', '| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |']; const text: string[] = [];
    for (const [name, pause, seconds] of [['20 câu, nghỉ 1,2 s', 1.2, 0], ['nói liền 60 s', 0, 60]] as const) for (const on of [false, true]) {
      if (process.env.LIVE_ONLY && !`${name} ${on ? 'có' : 'không'}`.includes(process.env.LIVE_ONLY)) continue;
      if (on) { const a = performance.now(); expect(await tr.startTranslate()).toBe(true); text.push(`Nạp model: ${((performance.now() - a) / 1000).toFixed(1)} s`); }
      const r = await record(srv.base, clip(pause, seconds), on); const f = (a: number[], p: number) => pctl(a, p).toFixed(1); const mem = on ? `${await memory('llama-server')} / ${await memory('whisper-server')}` : `– / ${await memory('whisper-server')}`;
      if (on) { await tr.stopTranslate(); expect(tr.translateRunning()).toBe(false); }
      out.push(`| ${name} | ${on ? 'có' : 'không'} | ${f(r.orig, .5)} / ${f(r.orig, .95)} | ${on ? `${f(r.trans, .5)} / ${f(r.trans, .95)} / ${f(r.trans, 1)}` : '–'} | ${on ? f(r.after, .5) : '–'} | ${on ? `${r.lost}/${r.lines.length}` : '–'} | ${on ? r.aborts : '–'} | ${(r.seg.reduce((s, v) => s + v, 0) / r.seg.length).toFixed(0)} | ${(r.use.reduce((s, v) => s + v, 0) / r.use.length).toFixed(0)} | ${mem} |`); console.log(out.at(-1));
      if (on) text.push(`### ${name}`, ...r.lines.map((l, i) => `- ${l[1]}\n  → ${lineTr(l)?.tr || '(không có)'} (chép ${r.orig[i]!.toFixed(1)} s)`));
    }
    // Đề bài dài nhất app gửi được: phải vừa ngữ cảnh -c 2048
    expect(await tr.startTranslate()).toBe(true); const long = 'The testing team asked for three more days to run every scenario again. '; const words = Array.from({ length: 40 }, (_, i) => `Person${i}`);
    const big = (await tr.translateLine({ id: 1, text: (words.join(' ') + ' ' + long.repeat(20)).slice(0, 1200), before: Array(5).fill(long.repeat(6).slice(0, 400)), names: words })) || ''; text.push(`Đề bài dài nhất → ${big.length} chữ: ${big.slice(0, 120)}`); await tr.stopTranslate();
    srv.stop(); const log = readFileSync(path.join(tmp, 'logs', 'llama-server.log'), 'utf8'); expect(log.length).toBeGreaterThan(100); expect(log).not.toMatch(/testing team|scenario|Person\d/);
    const all = `${out.join('\n')}\n\n${text.join('\n')}\n`; console.log(all); if (process.env.LIVE_REPORT) writeFileSync(path.resolve(ROOT, process.env.LIVE_REPORT), all);
  });
});
