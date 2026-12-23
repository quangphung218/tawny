import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DEV_DIR, ROOT, readDevWhisper } from '../../scripts/whisper-dev-env.mjs';
import type { TranscriptLine } from '../../src/data/types';
import { LiveModel } from '../../src/recording/live-model';
import { LiveSession } from '../../src/transcript/live';
import { type Segment, SEG_RATE } from '../../src/transcript/segmenter';
import { speakerOf } from '../../src/transcript/channels';
import { inferenceFields } from '../../src/transcript/whisper-lang';
import { whisperLines } from '../../src/transcript/whisper-lines';
import { infer, killServers, startServer } from './server';
import { readWav, wer } from './wer-lib';

/* Độ trễ lời thoại trực tiếp (#330): npm run test:live-latency
   Câu đọc bằng `say` (macOS) ghép thành khoảng 60 giây tiếng nói, khoảng nghỉ giữa các câu cố định. Đưa vào đúng LiveSession của
   app theo khối 100 ms; mỗi đoạn gửi whisper-server thật với đúng tham số và trường form của app.
   Đồng hồ là đồng hồ ảo: âm thanh chạy theo mốc của nó, mỗi request chiếm đúng số mili giây đo được. Một lượt vì thế chỉ tốn
   thời gian của whisper, không phải chờ hết 60 giây, và độ trễ bằng như khi ghi thật (LiveSession gửi một request một lúc).
   Chữ của dòng xem trước không vào kết quả, chỉ thời gian nó giữ server: cứ PREVIEW_REAL lượt gửi thật một lượt, các lượt giữa
   dùng lại thời gian của lượt đó.
   Độ trễ của một câu = lúc đoạn chứa cuối câu ra chữ − lúc câu nói xong.

   Biến môi trường: LIVE_RUNS (số lượt mỗi trường hợp, mặc định 1), LIVE_ONLY (chỉ chạy trường hợp có tên chứa chuỗi này),
   LIVE_MODEL (file trong WER_MODELS_DIR, mặc định model của whisper:dev), LIVE_REPORT=<file.md> (ghi bảng và lời thoại),
   LIVE_SLOW_MS (giả model đang chọn chậm: mỗi request tới nó tốn thêm chừng ấy mili giây; LiveModel của app chuyển sang server nhanh,
   ở đây là cùng server không cộng thêm), LIVE_GATE=1 (đỏ khi độ trễ vượt mục tiêu của #330, hay khi thiếu điều kiện để đo).
   Thiếu whisper-server, model hay `say` thì bỏ qua. */
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => ROOT, getPath: () => ROOT, on: () => {} } }));
const { serverArgs } = await import('../../electron/whisper');

const RUNS = Number(process.env.LIVE_RUNS) || 1;
const ONLY = process.env.LIVE_ONLY || '';
const SLOW = Number(process.env.LIVE_SLOW_MS) || 0;
const dev = readDevWhisper();
const MODEL = dev && process.env.LIVE_MODEL ? path.join(process.env.WER_MODELS_DIR || path.join(DEV_DIR, 'models'), process.env.LIVE_MODEL) : dev?.model || '';
const ready = !!dev && process.platform === 'darwin' && existsSync(MODEL);

type Lang = 'vi' | 'en';
const VOICE: Record<Lang, string> = { vi: 'Linh', en: 'Samantha' };
const TEXT: Record<Lang, string[]> = {
  vi: ['Chào cả nhà, mình bắt đầu họp nhé.', 'Tuần trước nhóm đã xong phần đăng nhập.', 'Khách hàng muốn xem bản thử vào thứ sáu.', 'Mình nghĩ nên chốt giao diện trước rồi mới làm báo cáo.',
    'Phần thanh toán còn hai lỗi chưa sửa.', 'Bạn Hương sẽ gửi danh sách lỗi trong chiều nay.', 'Chi phí máy chủ tháng này tăng khá nhiều.', 'Chúng ta cần tìm hiểu nguyên nhân trước khi mua thêm.',
    'Đội kiểm thử xin thêm ba ngày để chạy lại toàn bộ kịch bản.', 'Mình đồng ý, nhưng không lùi ngày phát hành.', 'Anh Nam liên hệ bên đối tác để hỏi về hợp đồng mới.', 'Tài liệu hướng dẫn phải viết lại phần cài đặt.',
    'Có ai gặp khó khăn gì không?', 'Máy của em chạy chậm khi mở nhiều cửa sổ.', 'Vậy chiều nay mình cùng xem lại phần đó.', 'Cuộc họp tiếp theo vào sáng thứ hai.', 'Cảm ơn mọi người đã tham gia.'],
  en: ['Good morning everyone, let us get started.', 'Last week the team finished the login page.', 'The customer wants to see a demo on Friday.', 'I think we should agree on the design before we build the report.',
    'The payment flow still has two open bugs.', 'Helen will send the list of issues this afternoon.', 'Our server costs went up a lot this month.', 'We need to understand the reason before we buy more machines.',
    'The testing team asked for three more days to run every scenario again.', 'I agree, but we will not move the release date.', 'Michael will call the partner about the new contract.', 'The setup guide needs a complete rewrite.',
    'Does anyone have a problem to share?', 'My computer gets slow when I open many windows.', 'Then we will look at that together after lunch.', 'The next meeting is on Monday morning.', 'Thank you all for joining today.'],
};
/** Khoảng nghỉ giữa hai câu (giây). 1,2: nói bình thường; 0,45 trở xuống: nói liền mạch */
const PAUSES = [1.2, 0.45, 0.2, 0];

const PREVIEW_REAL = 6;
const CACHE = path.join(DEV_DIR, 'live-latency');
/** Câu đọc bằng `say`, bỏ phần im ở hai đầu; giữ lại trong CACHE để lần sau không đọc lại */
function speak(lang: Lang, i: number): Float32Array {
  mkdirSync(CACHE, { recursive: true });
  const f = path.join(CACHE, `${lang}-${i}-${Buffer.from(TEXT[lang][i]).toString('base64url').slice(0, 24)}.wav`);
  if (!existsSync(f)) execFileSync('say', ['-v', VOICE[lang], '-o', f, '--data-format=LEI16@16000', TEXT[lang][i]]);
  const { samples } = readWav(readFileSync(f));
  const loud = (k: number) => { let s = 0; for (let j = k; j < k + 160; j++) s += samples[j] ** 2; return Math.sqrt(s / 160) > 0.004; };
  let a = 0; while (a + 160 < samples.length && !loud(a)) a += 160;
  let b = samples.length - 160; while (b > a && !loud(b)) b -= 160;
  return samples.slice(a, b + 160);
}
interface Clip { pcm: Float32Array; ends: number[]; ref: string }
/** Bản ghi hai kênh (#287): mic là giọng Bạn (cộng tiếng lọt vào), sys là giọng người khác */
interface Duo { mic: Float32Array; sys: Float32Array; me: Clip; them: Clip }
/** lead: giây im ở đầu, khác nhau giữa các lượt để ranh giới bước của segmenter rơi vào chỗ khác */
function clip(lang: Lang, pause: number, lead: number): Clip {
  const parts = TEXT[lang].map((_, i) => speak(lang, i)); const gap = Math.round(pause * SEG_RATE);
  const n = Math.round(lead * SEG_RATE) + parts.reduce((s, p) => s + p.length + gap, 0) + 2 * SEG_RATE;
  const pcm = new Float32Array(n); const ends: number[] = [];
  // Nền rất nhỏ như micro thật, thấp hơn ngưỡng có tiếng của segmenter
  let x = 12345; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; pcm[i] = (x / 0x7fffffff - 0.5) * 0.002; }
  let at = Math.round(lead * SEG_RATE);
  for (const p of parts) { for (let i = 0; i < p.length; i++) pcm[at + i] += p[i]; at += p.length; ends.push(at / SEG_RATE); at += gap; }
  return { pcm, ends, ref: TEXT[lang].join(' ') };
}

interface Run { delays: number[]; lines: TranscriptLine[]; segs: { start: number; sec: number; ms: number; text: string }[]; wer: number; tail: number; ok: boolean }
/** Hai người, Bạn nói tiếng Việt và người khác nói tiếng Anh: lần lượt, cùng lúc, hay chỉ người khác nói mà tiếng lọt vào micro */
const DUOS = ['nói lần lượt', 'cùng nói', 'tiếng lọt vào micro'] as const;
function duo(kind: (typeof DUOS)[number], lead: number): Duo {
  const at = { me: Math.round(lead * SEG_RATE), them: Math.round(lead * SEG_RATE) }; const put: { track: 'me' | 'them'; at: number; pcm: Float32Array }[] = []; const count = 10;
  for (let i = 0; i < count; i++) {
    const me = speak('vi', i), them = speak('en', i); const gap = 0.45 * SEG_RATE;
    if (kind === 'nói lần lượt') { put.push({ track: 'me', at: at.me, pcm: me }); const t = at.me + me.length + gap; put.push({ track: 'them', at: t, pcm: them }); at.me = t + them.length + gap; continue; }
    if (kind === 'cùng nói') { put.push({ track: 'me', at: at.me, pcm: me }); at.me += me.length + gap; }
    put.push({ track: 'them', at: at.them, pcm: them }); at.them += them.length + gap;
  }
  const n = Math.max(...put.map(p => p.at + p.pcm.length)) + 2 * SEG_RATE; const mic = new Float32Array(n), sys = new Float32Array(n);
  let x = 12345; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; mic[i] = (x / 0x7fffffff - 0.5) * 0.002; }
  for (const p of put) { const to = p.track === 'me' ? mic : sys; for (let i = 0; i < p.pcm.length; i++) to[p.at + i] += p.pcm[i]; }
  if (kind === 'tiếng lọt vào micro') { const d = Math.round(0.09 * SEG_RATE), d2 = Math.round(0.13 * SEG_RATE); for (let i = d2; i < n; i++) mic[i] += 0.3 * sys[i - d] + 0.12 * sys[i - d2]; }
  const side = (track: string, lang: Lang): Clip => { const mine = put.filter(p => p.track === track); return { pcm: mic, ends: mine.map(p => (p.at + p.pcm.length) / SEG_RATE), ref: mine.length ? TEXT[lang].slice(0, count).join(' ') : '' }; };
  return { mic, sys, me: side('me', 'vi'), them: side('them', 'en') };
}

/** Một lượt ghi trên đồng hồ ảo */
async function record(base: string, lang: Lang, c: Clip, duo?: Duo): Promise<Run> {
  const mic = duo ? duo.mic : c.pcm; const langOf = (seg: Segment): Lang => (seg.track === 'them' ? 'en' : seg.track === 'me' ? 'vi' : lang);
  let now = 0; let real = 0; const due: { at: number; go: () => void }[] = [];
  const segs: Run['segs'] = []; const lines: TranscriptLine[] = []; const shown: { to: number; at: number; track?: string }[] = [];
  const send = async (seg: Segment, reuse: number, extra: number) => {
    const from = now; let ms = reuse; let data: any = null;
    if (!reuse) {
      real++; const t0 = performance.now();
      try { data = await infer(base, seg.pcm, inferenceFields(langOf(seg))); } finally { real--; }
      ms = performance.now() - t0;
    }
    await new Promise<void>(go => due.push({ at: from + ms + extra, go }));
    return { data, ms };
  };
  const model = new LiveModel(async () => (SLOW ? 'fast' : ''));
  const ask = (seg: Segment, signal: AbortSignal, final: boolean, reuse = 0) => model.run(async fast => {
    const extra = fast ? 0 : SLOW; const r = await send(seg, reuse, extra); if (!fast) model.timed(r.ms + extra); return r;
  }, final, signal);
  let previews = 0; let previewMs = 0;
  const s = new LiveSession({
    async transcribe(seg, prev, signal) {
      const { data, ms } = await ask(seg, signal, true);
      segs.push({ start: seg.start, sec: seg.pcm.length / SEG_RATE, ms, text: String(data.text || '').replace(/\s+/g, ' ').trim() }); shown.push({ to: seg.start + seg.pcm.length / SEG_RATE, at: now, track: seg.track });
      return whisperLines(data, speakerOf(seg.track), prev);
    },
    async preview(seg, signal) { previewMs = (await ask(seg, signal, false, previews++ % PREVIEW_REAL ? previewMs : 0)).ms; return 'xem trước'; },
    onLine: l => { lines.push(l); }, onPartial: () => {}, now: () => now,
  });
  const turn = () => new Promise(r => setImmediate(r));
  /** Trả kết quả các request đã xong tính tới mốc `to`, theo thứ tự; request mới gửi trong lúc đó cũng được tính */
  const advance = async (to: number) => {
    for (;;) {
      await turn(); while (real) await turn();
      due.sort((a, b) => a.at - b.at);
      if (!due.length || due[0].at > to) break;
      const d = due.shift()!; now = Math.max(now, d.at); d.go(); await turn();
    }
    now = Math.max(now, to);
  };
  const STEP = SEG_RATE / 10;
  for (let i = 0; i < mic.length; i += STEP) { await advance((i + STEP) / SEG_RATE * 1000); s.feed(mic.slice(i, i + STEP), duo ? duo.sys.slice(i, i + STEP) : null); }
  const stop = now; let end = false;
  const fin = s.finish(600_000).then(r => { end = true; return r; });
  while (!end) { await advance(due.length ? Math.max(now, due[0].at) : now); }
  const res = await fin;
  const late = (x: Clip, track?: string) => x.ends.map(e => { const hit = shown.find(h => h.to >= e - 0.1 && h.track === track); return hit ? hit.at / 1000 - e : Infinity; });
  const said = (who: string) => lines.filter(l => (l[0] === 'me') === (who === 'me')).map(l => l[1]).join(' ');
  const delays = duo ? [...late(duo.me, 'me'), ...late(duo.them, 'them')] : late(c);
  const off = duo ? [duo.me, duo.them].map((x, i) => (x.ref ? wer(x.ref, said(i ? 'them' : 'me')) * 100 : said('me').split(' ').filter(Boolean).length)) : [];
  if (duo) console.log(`   WER Bạn ${duo.me.ref ? off[0].toFixed(1) : `(im) ${off[0]} chữ thừa`}, người khác ${off[1].toFixed(1)}`);
  return { delays, lines, segs, wer: duo ? (duo.me.ref ? (off[0] + off[1]) / 2 : off[1]) : wer(c.ref, lines.map(l => l[1]).join(' ')) * 100, tail: (now - stop) / 1000, ok: res.ok };
}

const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; };
afterAll(killServers);

it.runIf(!!process.env.LIVE_GATE)('LIVE_GATE: máy có đủ whisper-server, model và say để đo', () => { expect(ready).toBe(true); });

describe.skipIf(!ready)('độ trễ lời thoại trực tiếp (#330)', () => {
  it('đo từng trường hợp, in bảng', async () => {
    const vad = dev!.vad && existsSync(dev!.vad) ? dev!.vad : '';
    const srv = await startServer(dev!.bin, (port, p) => serverArgs(MODEL, port, p, vad));
    const table = ['| Lời nói | Trung vị (s) | 95 % (s) | Chậm nhất (s) | WER % | Số đoạn mỗi lượt | ms mỗi đoạn | Xong sau khi dừng (s) |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
    const detail: string[] = []; const late: string[] = [];
    // Lần đầu biên dịch shader Metal: chạy nháp, không tính
    await infer(srv.base, speak('vi', 0), inferenceFields('vi'));
    const cases = [...(['vi', 'en'] as Lang[]).flatMap(lang => PAUSES.map(pause => ({ id: `${lang} · nghỉ ${String(pause).replace('.', ',')} s`, pause, make: (lead: number) => record(srv.base, lang, clip(lang, pause, lead)) }))),
      ...DUOS.map(kind => ({ id: `hai track · ${kind}`, pause: 0.45, make: (lead: number) => { const d = duo(kind, lead); return record(srv.base, 'vi', d.me, d); } }))];
    for (const { id, pause, make } of cases) {
      if (ONLY && !id.includes(ONLY)) continue;
      const runs: Run[] = [];
      for (let k = 0; k < RUNS; k++) runs.push(await make(0.5 + k * 0.137));
      const d = runs.flatMap(r => r.delays); const segs = runs.flatMap(r => r.segs); const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
      expect(runs.every(r => r.ok)).toBe(true);
      const med = pct(d, 0.5); const p95 = pct(d, 0.95);
      table.push(`| ${id} | ${med.toFixed(1)} | ${p95.toFixed(1)} | ${Math.max(...d).toFixed(1)} | ${avg(runs.map(r => r.wer)).toFixed(1)} | ${(segs.length / RUNS).toFixed(1)} | ${avg(segs.map(s => s.ms)).toFixed(0)} | ${Math.max(...runs.map(r => r.tail)).toFixed(1)} |`);
      console.log(table[table.length - 1]);
      if (med > (pause >= 0.8 ? 3 : 5) || p95 > 8) late.push(id);
      detail.push(`### ${id}\n\n${runs[0].lines.map(l => `- [${l[2]} → ${l[3]}] ${l[1]}`).join('\n')}\n\nTừng đoạn, trước khi bỏ chữ lặp (đầu + dài, giây):\n\n${runs[0].segs.map(s => `- ${s.start.toFixed(1)}+${s.sec.toFixed(1)}: ${s.text}`).join('\n')}\n`);
    }
    srv.stop();
    console.log(`\nModel ${path.basename(MODEL)}, ${RUNS} lượt mỗi trường hợp\n\n${table.join('\n')}\n`);
    if (process.env.LIVE_REPORT) writeFileSync(path.resolve(ROOT, process.env.LIVE_REPORT), `${table.join('\n')}\n\n${detail.join('\n')}`);
    if (process.env.LIVE_GATE) expect(late).toEqual([]);
  });
});
