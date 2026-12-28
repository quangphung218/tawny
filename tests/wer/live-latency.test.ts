import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DEV_DIR, ROOT, readDevWhisper } from '../../scripts/whisper-dev-env.mjs';
import type { TranscriptLine } from '../../src/data/types';
import { LiveModel } from '../../src/recording/live-model';
import { LiveSession, mergeTurns } from '../../src/transcript/live';
import { type Segment, SEG_RATE, Segmenter } from '../../src/transcript/segmenter';
import { speakerOf } from '../../src/transcript/channels';
import { wavChunks } from '../../src/transcript/whisper-chunks';
import { inferenceFields } from '../../src/transcript/whisper-lang';
import { whisperLines } from '../../src/transcript/whisper-lines';
import { infer, killServers, startServer } from './server';
import { readWav, wer, writeWav } from './wer-lib';

/* Độ trễ lời thoại trực tiếp (#330): npm run test:live-latency
   Câu đọc bằng `say` (macOS) ghép thành khoảng 60 giây tiếng nói, khoảng nghỉ giữa các câu cố định. Đưa vào đúng LiveSession của
   app theo khối 100 ms; mỗi đoạn gửi whisper-server thật với đúng tham số và trường form của app.
   Đồng hồ là đồng hồ ảo: âm thanh chạy theo mốc của nó, mỗi request chiếm đúng số mili giây đo được. Một lượt vì thế chỉ tốn
   thời gian của whisper, không phải chờ hết 60 giây, và độ trễ bằng như khi ghi thật (LiveSession gửi một request một lúc).
   Độ trễ của một câu = lúc đoạn chứa cuối câu ra chữ − lúc câu nói xong.

   Biến môi trường: LIVE_RUNS (số lượt mỗi trường hợp, mặc định 1), LIVE_ONLY (chỉ chạy trường hợp có tên chứa chuỗi này),
   LIVE_MODEL (file trong WER_MODELS_DIR, mặc định model của whisper:dev), LIVE_REPORT=<file.md> (ghi bảng và lời thoại),
   LIVE_FAST_MODEL (model nhỏ ở server thứ hai như app: LIVE_MODEL không theo kịp thì các đoạn sau tới server này; bảng có thêm WER của lượt
   chép lại cả bản ghi bằng LIVE_MODEL sau khi dừng), LIVE_MINUTES (chỉ đo một bản ghi dài chừng ấy phút, các khoảng nghỉ xen nhau),
   LIVE_SLOW_MS (giả model đang chọn chậm: mỗi request tới nó tốn thêm chừng ấy mili giây; LiveModel của app chuyển sang server nhanh,
   ở đây là cùng server không cộng thêm), LIVE_NO_VAD=1 (không dùng model VAD; app luôn dùng khi có),
   LIVE_GATE=1 (đỏ khi độ trễ vượt mục tiêu của #330, hay khi thiếu điều kiện để đo).
   Thiếu whisper-server, model hay `say` thì bỏ qua. */
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => ROOT, getPath: () => ROOT, on: () => {} } }));
const { serverArgs } = await import('../../electron/whisper');

const RUNS = Number(process.env.LIVE_RUNS) || 1;
const ONLY = process.env.LIVE_ONLY || '';
const SLOW = Number(process.env.LIVE_SLOW_MS) || 0;
const MINUTES = Number(process.env.LIVE_MINUTES) || 0;
const dev = readDevWhisper();
const modelFile = (name: string) => path.join(process.env.WER_MODELS_DIR || path.join(DEV_DIR, 'models'), name);
const MODEL = process.env.LIVE_MODEL ? modelFile(process.env.LIVE_MODEL) : dev?.model || '';
const FAST = process.env.LIVE_FAST_MODEL ? modelFile(process.env.LIVE_FAST_MODEL) : '';
const ready = !!dev && process.platform === 'darwin' && existsSync(MODEL) && (!FAST || existsSync(FAST));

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
/** Câu có khoảng nghỉ 0,45 giây ở giữa một con số (chỗ `|`), chữ đúng của câu, và con số phải có trong lời thoại sau khi gộp dòng */
const NUMBERS: Record<Lang, [say: string, ref: string, want: RegExp][]> = {
  vi: [['Tổng ngân sách của dự án là một trăm | hai mươi triệu đồng cho năm sau.', 'Tổng ngân sách của dự án là 120 triệu đồng cho năm sau.', /120 triệu|120[.,]000[.,]000/],
    ['Doanh thu của cửa hàng là hai trăm | năm mươi triệu đồng trong quý này.', 'Doanh thu của cửa hàng là 250 triệu đồng trong quý này.', /250 triệu|250[.,]000[.,]000/],
    ['Số khách hàng mới đã tăng hai mươi lăm | phần trăm so với tháng trước.', 'Số khách hàng mới đã tăng 25% so với tháng trước.', /25,? ?(%|phần trăm)/],
    ['Công ty đang có ba trăm | bốn mươi nhân viên ở Hà Nội.', 'Công ty đang có 340 nhân viên ở Hà Nội.', /340 nhân viên/],
    ['Cuộc họp với khách hàng bắt đầu lúc chín giờ | ba mươi phút sáng mai.', 'Cuộc họp với khách hàng bắt đầu lúc 9 giờ 30 phút sáng mai.', /(9|chín) giờ,? (30|ba mươi)|9[:h]30/i]],
  en: [['The budget for this project is one hundred | and twenty thousand dollars this year.', 'The budget for this project is $120,000 this year.', /120,000/],
    ['The partner paid us for the license three | hundred thousand dollars last week.', 'The partner paid us for the license $300,000 last week.', /300,000/],
    ['The number of new users went up by twenty five | percent compared to last month.', 'The number of new users went up by 25% compared to last month.', /25 ?(%|percent)/],
    ['The cost of our servers is twenty | five thousand dollars per month.', 'The cost of our servers is $25,000 per month.', /25,000/],
    ['Our company now has three hundred | and forty people in the office.', 'Our company now has 340 people in the office.', /340 people/]],
};
/** Khoảng nghỉ giữa hai câu (giây). Từ 0,45: lời nói có nghỉ (trung vị tối đa 3 giây); ngắn hơn: nói liền mạch (5 giây) */
const PAUSES = [1.2, 0.45, 0.2, 0];

const CACHE = path.join(DEV_DIR, 'live-latency');
/** Câu trong TEXT. inside: giây nghỉ ở giữa câu */
function speak(lang: Lang, i: number, inside = 0): Float32Array {
  const words = TEXT[lang][i].split(' '); const half = Math.ceil(words.length / 2);
  const said = inside ? `${words.slice(0, half).join(' ')} [[slnc ${inside * 1000}]] ${words.slice(half).join(' ')}` : TEXT[lang][i];
  return sayTo(lang, `${lang}-${i}-${inside ? `${inside}-` : ''}${Buffer.from(TEXT[lang][i]).toString('base64url').slice(0, 24)}.wav`, said);
}
/** Câu đọc bằng `say`, bỏ phần im ở hai đầu; giữ lại trong CACHE để lần sau không đọc lại */
function sayTo(lang: Lang, name: string, said: string): Float32Array {
  mkdirSync(CACHE, { recursive: true }); const f = path.join(CACHE, name);
  if (!existsSync(f)) execFileSync('say', ['-v', VOICE[lang], '-o', f, '--data-format=LEI16@16000', said]);
  const { samples } = readWav(readFileSync(f));
  const loud = (k: number) => { let s = 0; for (let j = k; j < k + 160; j++) s += samples[j] ** 2; return Math.sqrt(s / 160) > 0.004; };
  let a = 0; while (a + 160 < samples.length && !loud(a)) a += 160;
  let b = samples.length - 160; while (b > a && !loud(b)) b -= 160;
  return samples.slice(a, b + 160);
}
interface Clip { pcm: Float32Array; ends: number[]; ref: string }
/** Bản ghi hai kênh (#287): mic là giọng Bạn (cộng tiếng lọt vào), sys là giọng người khác */
interface Duo { mic: Float32Array; sys: Float32Array; me: Clip; them: Clip }
/** lead: giây im ở đầu, khác nhau giữa các lượt để ranh giới bước của segmenter rơi vào chỗ khác.
    minutes: lặp lại các câu cho đủ chừng ấy phút, khoảng nghỉ đổi lần lượt theo PAUSES */
function clip(lang: Lang, pause: number, lead: number, minutes = 0, inside = 0, numbers = false): Clip {
  const texts = numbers ? NUMBERS[lang].map(x => x[1]) : TEXT[lang];
  const base = numbers ? NUMBERS[lang].map(([say], i) => sayTo(lang, `${lang}-so-${i}-${Buffer.from(say).toString('base64url').slice(-24)}.wav`, say.replace('|', '[[slnc 450]]'))) : texts.map((_, i) => speak(lang, i, inside)); const said: number[] = []; const gaps: number[] = []; let n = Math.round((lead + 2) * SEG_RATE);
  for (let i = 0; minutes ? n < minutes * 60 * SEG_RATE : i < base.length; i++) { said.push(i % base.length); gaps.push(Math.round((minutes ? PAUSES[(i * 7 + (i >> 3)) % PAUSES.length] : pause) * SEG_RATE)); n += base[i % base.length].length + gaps[i]; }
  const pcm = new Float32Array(n); const ends: number[] = [];
  // Nền rất nhỏ như micro thật, thấp hơn ngưỡng có tiếng của segmenter
  let x = 12345; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; pcm[i] = (x / 0x7fffffff - 0.5) * 0.002; }
  let at = Math.round(lead * SEG_RATE);
  said.forEach((k, j) => { const p = base[k]; for (let i = 0; i < p.length; i++) pcm[at + i] += p[i]; at += p.length; ends.push(at / SEG_RATE); at += gaps[j]; });
  return { pcm, ends, ref: said.map(k => texts[k]).join(' ') };
}

/** Độ trễ của một câu tách làm ba phần, cộng lại bằng độ trễ: chờ segmenter đóng đoạn, chờ request trước xong, whisper chép */
interface Split { cut: number; queue: number; whisper: number }
interface Run { delays: number[]; split: Split[]; lines: TranscriptLine[]; segs: { start: number; sec: number; ms: number; text: string }[]; wer: number; tail: number; ok: boolean; again: number; fixed: number; used: boolean; lost: number }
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
async function record(base: string, lang: Lang, c: Clip, duo?: Duo, fastBase = ''): Promise<Run> {
  const mic = duo ? duo.mic : c.pcm; const langOf = (seg: Segment): Lang => (seg.track === 'them' ? 'en' : seg.track === 'me' ? 'vi' : lang);
  let now = 0; let real = 0; let again = 0; let fixed = 0; const due: { at: number; go: () => void }[] = [];
  const segs: Run['segs'] = []; const lines: TranscriptLine[] = []; const shown: { to: number; sent: number; at: number; track?: string }[] = [];
  // Segmenter thứ hai nghe cùng mẫu, chỉ để biết giờ đóng của từng đoạn (bản ghi một track)
  const shadow = new Segmenter(); const closed: { to: number; at: number }[] = [];
  const heard = new Uint8Array(mic.length);
  const send = async (seg: Segment, extra: number, to = base) => {
    const from = now; let data: any = null;
    real++; const t0 = performance.now();
    try { data = await infer(to, seg.pcm, inferenceFields(langOf(seg))); } finally { real--; }
    const ms = performance.now() - t0;
    await new Promise<void>(go => due.push({ at: from + ms + extra, go }));
    return { data, ms };
  };
  const model = new LiveModel(async () => fastBase || (SLOW ? base : ''));
  const ask = (seg: Segment, signal: AbortSignal) => model.run(async fast => {
    const extra = fast ? 0 : SLOW; const r = await send(seg, extra, fast || base); if (!fast) model.timed(r.ms + extra); return r;
  }, signal);
  const s = new LiveSession({
    async transcribe(seg, prev, signal) {
      const sent = now; const { data, ms } = await ask(seg, signal); heard.fill(1, Math.round(seg.start * SEG_RATE), Math.round(seg.start * SEG_RATE) + seg.pcm.length);
      segs.push({ start: seg.start, sec: seg.pcm.length / SEG_RATE, ms, text: String(data.text || '').replace(/\s+/g, ' ').trim() }); 
      // Đoạn phải gửi lại riêng: chữ chỉ hiện sau request thứ hai
      const to = seg.start + seg.pcm.length / SEG_RATE; const first = seg.again ? shown.find(h => h.to === to && h.track === seg.track) : undefined;
      if (first) { first.at = now; again++; } else shown.push({ to, sent, at: now, track: seg.track });
      return whisperLines(data, speakerOf(seg.track), prev);
    },
    onLine: l => { lines.push(l); },
    onFix: (l, text, end) => { l[1] = text; l[3] = end; fixed++; return true; },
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
  for (let i = 0; i < mic.length; i += STEP) { await advance((i + STEP) / SEG_RATE * 1000); if (!duo) for (const g of shadow.push(mic.slice(i, i + STEP))) closed.push({ to: g.start + g.pcm.length / SEG_RATE, at: now }); s.feed(mic.slice(i, i + STEP), duo ? duo.sys.slice(i, i + STEP) : null); }
  const stop = now; let end = false;
  const fin = s.finish(600_000).then(r => { end = true; return r; });
  while (!end) { await advance(due.length ? Math.max(now, due[0].at) : now); }
  const res = await fin;
  const late = (x: Clip, track?: string) => x.ends.map(e => { const hit = shown.find(h => h.to >= e - 0.1 && h.track === track); return hit ? hit.at / 1000 - e : Infinity; });
  const split = duo ? [] : c.ends.flatMap(e => {
    const hit = shown.find(h => h.to >= e - 0.1); if (!hit) return [];
    // Đoạn cuối đóng lúc dừng ghi
    const shut = Math.min(hit.sent, closed.find(x => x.to >= e - 0.1)?.at ?? stop) / 1000;
    return [{ cut: shut - e, queue: hit.sent / 1000 - shut, whisper: (hit.at - hit.sent) / 1000 }];
  });
  const said = (who: string) => lines.filter(l => (l[0] === 'me') === (who === 'me')).map(l => l[1]).join(' ');
  const delays = duo ? [...late(duo.me, 'me'), ...late(duo.them, 'them')] : late(c);
  const off = duo ? [duo.me, duo.them].map((x, i) => (x.ref ? wer(x.ref, said(i ? 'them' : 'me')) * 100 : said('me').split(' ').filter(Boolean).length)) : [];
  if (duo) console.log(`   WER Bạn ${duo.me.ref ? off[0].toFixed(1) : `(im) ${off[0]} chữ thừa`}, người khác ${off[1].toFixed(1)}`);
  return { delays, split, lines, segs, wer: duo ? (duo.me.ref ? (off[0] + off[1]) / 2 : off[1]) : wer(c.ref, lines.map(l => l[1]).join(' ')) * 100, tail: (now - stop) / 1000, ok: res.ok, again, fixed, used: model.used, lost: lostSpeech(mic, heard) };
}

/** Giây có tiếng (khung 32 ms) mà không request nào chứa */
function lostSpeech(pcm: Float32Array, heard: Uint8Array): number {
  let n = 0;
  for (let k = 0; k + 512 <= pcm.length; k += 512) { let e = 0; let got = 0; for (let i = k; i < k + 512; i++) { e += pcm[i] ** 2; got += heard[i]; } if (got < 512 && Math.sqrt(e / 512) > 0.01) n++; }
  return n * 512 / SEG_RATE;
}
/** Chép lại cả bản ghi sau khi dừng bằng model đang chọn, chia đoạn như app (whisper.ts); trả WER và số giây */
async function redo(base: string, lang: Lang, c: Clip) {
  const t0 = performance.now(); const text: string[] = [];
  for (const x of await wavChunks(new Blob([new Uint8Array(writeWav(c.pcm))]))) text.push(...whisperLines(await infer(base, c.pcm.slice(x.from, x.to), inferenceFields(lang))).map(l => l[1]));
  return `${(wer(c.ref, text.join(' ')) * 100).toFixed(1)} (${((performance.now() - t0) / 1000).toFixed(0)} s)`;
}

/** Lời thoại sau khi dừng ghi */
const final = (r: Run) => mergeTurns(r.lines.map(l => [...l] as TranscriptLine)).map(l => l[1]).join(' ');
const duoCase = (id: string) => id.startsWith('hai track');
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; };
afterAll(killServers);

it.runIf(!!process.env.LIVE_GATE)('LIVE_GATE: máy có đủ whisper-server, model và say để đo', () => { expect(ready).toBe(true); });

describe.skipIf(!ready)('độ trễ lời thoại trực tiếp (#330)', () => {
  it('đo từng trường hợp, in bảng', async () => {
    const vad = !process.env.LIVE_NO_VAD && dev!.vad && existsSync(dev!.vad) ? dev!.vad : '';
    const srv = await startServer(dev!.bin, (port, p) => serverArgs(MODEL, port, p, vad));
    const fast = FAST ? await startServer(dev!.bin, (port, p) => serverArgs(FAST, port, p, vad)) : null;
    const table = ['| Lời nói | Trung vị (s) | 95 % (s) | Chậm nhất (s) | WER % | Số đoạn mỗi lượt | ms mỗi đoạn | Xong sau khi dừng (s) | Chờ cắt / chờ hàng / whisper (s, trung bình) | Gửi lại mỗi lượt | Sửa dòng trước mỗi lượt | Dấu kết câu | Con số đúng | Chép lại sau khi dừng, WER % |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |'];
    const detail: string[] = []; const late: string[] = [];
    // Lần đầu biên dịch shader Metal: chạy nháp, không tính
    for (const x of [srv, fast]) if (x) await infer(x.base, speak('vi', 0), inferenceFields('vi'));
    if (MINUTES) {
      for (const lang of ['vi', 'en'] as Lang[]) {
        if (ONLY && !lang.includes(ONLY)) continue;
        const c = clip(lang, 0, 0.5, MINUTES); const run = await record(srv.base, lang, c, undefined, fast?.base);
        const line = `${lang} · ${(c.pcm.length / SEG_RATE / 60).toFixed(1)} phút, ${c.ends.length} câu: trung vị ${pct(run.delays, 0.5).toFixed(1)} s, 95 % ${pct(run.delays, 0.95).toFixed(1)} s, chậm nhất ${Math.max(...run.delays).toFixed(1)} s, WER ${run.wer.toFixed(1)} %, ${run.segs.length} request (${run.again} lần gửi lại), tiếng nói không được gửi ${run.lost.toFixed(2)} s, hàng chờ trống sau khi dừng ${run.tail.toFixed(1)} s`;
        console.log(line); if (process.env.LIVE_REPORT) appendFileSync(path.resolve(ROOT, process.env.LIVE_REPORT), `${line}\n`);
        expect(run.ok).toBe(true); expect(run.lost).toBe(0); expect(run.tail).toBeLessThan(10);
      }
      srv.stop(); fast?.stop(); return;
    }
    const cases = [...(['vi', 'en'] as Lang[]).flatMap(lang => PAUSES.map(pause => ({ id: `${lang} · nghỉ ${String(pause).replace('.', ',')} s`, pause, make: (lead: number) => record(srv.base, lang, clip(lang, pause, lead), undefined, fast?.base), after: () => redo(srv.base, lang, clip(lang, pause, 0.5)) }))),
      ...(['vi', 'en'] as Lang[]).map(lang => ({ id: `${lang} · dừng 0,45 s giữa câu`, pause: 1.2, make: (lead: number) => record(srv.base, lang, clip(lang, 1.2, lead, 0, 0.45), undefined, fast?.base), after: () => redo(srv.base, lang, clip(lang, 1.2, 0.5, 0, 0.45)) })),
      ...(['vi', 'en'] as Lang[]).map(lang => ({ id: `${lang} · nghỉ 0,45 s giữa con số`, pause: 1.2, make: (lead: number) => record(srv.base, lang, clip(lang, 1.2, lead, 0, 0, true), undefined, fast?.base), after: () => redo(srv.base, lang, clip(lang, 1.2, 0.5, 0, 0, true)) })),
      ...DUOS.map(kind => ({ id: `hai track · ${kind}`, pause: 0.45, make: (lead: number) => { const d = duo(kind, lead); return record(srv.base, 'vi', d.me, d, fast?.base); }, after: async () => '' }))];
    for (const { id, pause, make, after } of cases) {
      if (ONLY && !id.includes(ONLY)) continue;
      const runs: Run[] = [];
      for (let k = 0; k < RUNS; k++) runs.push(await make(0.5 + k * 0.137));
      const d = runs.flatMap(r => r.delays); const segs = runs.flatMap(r => r.segs); const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
      expect(runs.every(r => r.ok)).toBe(true);
      const sp = runs.flatMap(r => r.split); const parts = sp.length ? (['cut', 'queue', 'whisper'] as const).map(k => avg(sp.map(x => x[k])).toFixed(1)).join(' / ') : '';
      const med = pct(d, 0.5); const p95 = pct(d, 0.95);
      table.push(`| ${id} | ${med.toFixed(1)} | ${p95.toFixed(1)} | ${Math.max(...d).toFixed(1)} | ${avg(runs.map(r => r.wer)).toFixed(1)} | ${(segs.length / RUNS).toFixed(1)} | ${avg(segs.map(s => s.ms)).toFixed(0)} | ${Math.max(...runs.map(r => r.tail)).toFixed(1)} | ${parts} | ${avg(runs.map(r => r.again)).toFixed(1)} | ${avg(runs.map(r => r.fixed)).toFixed(1)} | ${duoCase(id) ? '' : avg(runs.map(r => (final(r).match(/[.?!](?=\s|$)/g) || []).length)).toFixed(1)} | ${id.endsWith('con số') ? `${runs.reduce((s, r) => s + NUMBERS[id.slice(0, 2) as Lang].filter(x => x[2].test(final(r))).length, 0)}/${runs.length * 5}` : ''} | ${runs.some(r => r.used) ? await after() : ''} |`);
      console.log(table[table.length - 1]);
      if (med > (pause >= 0.45 ? 3 : 5) || p95 > 8) late.push(id);
      detail.push(`### ${id}\n\n${runs[0].lines.map(l => `- [${l[2]} → ${l[3]}] ${l[1]}`).join('\n')}\n\nTừng đoạn, trước khi bỏ chữ lặp (đầu + dài, giây):\n\n${runs[0].segs.map(s => `- ${s.start.toFixed(1)}+${s.sec.toFixed(1)}: ${s.text}`).join('\n')}\n`);
    }
    srv.stop(); fast?.stop();
    console.log(`\nModel ${path.basename(MODEL)}, ${RUNS} lượt mỗi trường hợp\n\n${table.join('\n')}\n`);
    if (process.env.LIVE_REPORT) writeFileSync(path.resolve(ROOT, process.env.LIVE_REPORT), `${table.join('\n')}\n\n${detail.join('\n')}`);
    if (process.env.LIVE_GATE) expect(late).toEqual([]);
  });
});
