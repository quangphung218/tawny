// @vitest-environment jsdom
import { mem, mountApp } from '../unit/helpers/env';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ROOT, readDevWhisper } from '../../scripts/whisper-dev-env.mjs';
import { killServers, startServer } from './server';
import { readWav, wer } from './wer-lib';

/* Lời thoại trực tiếp và lời thoại sau khi dừng của một cuộc họp hai kênh (#389, #393), với whisper-server thật:
     npx vitest run --config tests/wer/vitest.config.ts tests/wer/after-stop.test.ts
   Câu đọc bằng `say` ghép thành hai kênh. Âm thanh đi qua đúng đường của app: startLiveTap → finishLive → whisperTranscribe cả file.
   Biến môi trường: STOP_ONLY (chỉ chạy trường hợp có tên chứa chuỗi này), STOP_REPORT=<file> (ghi bảng và lời thoại).
   Thiếu whisper-server, model hay `say` thì bỏ qua. */
const h = vi.hoisted(() => ({ db: new Map<string, Blob>(), base: '' }));
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => ROOT, getPath: () => ROOT, on: () => {} } }));
vi.mock('../../src/config/platform', async orig => ({ ...(await orig<any>()), isDesktop: () => true }));
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async (id: string, b: Blob) => { h.db.set(id, b); }, get: async (id: string) => h.db.get(id), delPrefix: async () => {}, del: async (id: string) => { h.db.delete(id); } } }));
const { serverArgs } = await import('../../electron/whisper');
const { aiCfg } = await import('../../src/config/ai');
const { replaceState, state } = await import('../../src/core/state');
const meeting = await import('../../src/data/meeting-lang');
const { blankNote } = await import('../../src/data/query');
const { fresh } = await import('../../src/data/store');
const { finishLive, startLiveTap, stopLiveTap } = await import('../../src/recording/live-tap');
const { whisperTranscribe } = await import('../../src/transcript/whisper');

const ask = globalThis.fetch.bind(globalThis); const RATE = 16000; const dev = readDevWhisper(); const ready = !!dev && process.platform === 'darwin';
const VAD = path.join(ROOT, 'resources/whisper-dev/vad/ggml-silero-v5.1.2.bin');
const only = process.env.STOP_ONLY || '';
const out = (s: string) => { console.log(s); if (process.env.STOP_REPORT) appendFileSync(process.env.STOP_REPORT, s + '\n'); };
type Turn = [who: 'me' | 'them', lang: 'vi' | 'en', text: string];
const VOICE = { me: { vi: 'Linh', en: 'Daniel' }, them: { vi: 'Linh', en: 'Samantha' } };
const TALK: Turn[] = [['me', 'vi', 'Chào anh, hôm nay mình bàn ba việc, màn đặt bàn, ngày ra mắt và ngân sách quảng cáo.'], ['them', 'en', 'Good morning. I would like to start with the booking screen, because the design is almost ready.'], ['me', 'vi', 'Đồng ý. Bản thiết kế hiện có hai phương án, phương án một có lịch cả tháng.'], ['them', 'en', 'Which one do the customers prefer?'], ['me', 'vi', 'Khách hàng thích phương án hai vì nó đơn giản hơn.'], ['them', 'en', 'Then we go with option two. The launch date is the tenth of March.'], ['me', 'vi', 'Mình sẽ báo cho đội kiểm thử chiều nay.'],
  ['them', 'en', 'Great. I will finish the final design before Friday.'], ['me', 'vi', 'Ngân sách quảng cáo tháng này là năm mươi triệu.'], ['them', 'en', 'That is fine with me. Who will talk to the agency?'], ['me', 'vi', 'Bạn Hương sẽ gọi cho họ vào thứ hai.'], ['them', 'en', 'Please send me the contract when it is ready.'], ['me', 'vi', 'Được, mình gửi trong tuần này. Cảm ơn anh.'], ['them', 'en', 'Thank you. See you next week.']];
const EN = ['Good morning everyone, let us get started.', 'Last week the team finished the login page.', 'The customer wants to see a demo on Friday.', 'Our server costs went up a lot this month.', 'We need to understand the reason before we buy more machines.', 'I agree, but we will not move the release date.'].map(t => ['them', 'en', t] as Turn);
const VI = ['Tuần trước nhóm đã xong phần đăng nhập.', 'Khách hàng muốn xem bản thử vào thứ sáu.', 'Phần thanh toán còn hai lỗi chưa sửa.', 'Chi phí máy chủ tháng này tăng khá nhiều.', 'Chúng ta cần tìm hiểu nguyên nhân trước khi mua thêm.', 'Mình đồng ý, nhưng không lùi ngày phát hành.'].map(t => ['them', 'vi', t] as Turn);
const ME: Turn[] = [['me', 'vi', 'Mời mọi người bắt đầu phần báo cáo.'], ['me', 'vi', 'Cảm ơn, mình nghe phần tiếp theo nhé.']];
const MORE_VI = ['Hôm nay có tám người tham gia cuộc họp.', 'Bộ phận kinh doanh đã gửi báo cáo tháng mười.', 'Chúng ta sẽ xem lại kế hoạch vào tuần sau.', 'Phần mềm mới chạy ổn định hơn bản cũ.'].map(t => ['them', 'vi', t] as Turn);
const MORE_EN = ['The new office will open at the beginning of June.', 'Please write down every question that you want to discuss.', 'Two people from the design team are on holiday this week.', 'The test results look much better than last month.', 'We still have to choose a supplier for the new screens.', 'Let me share the numbers from the last three weeks.'].map(t => ['them', 'en', t] as Turn);
/** quiet: khoảng nghỉ giữa hai câu, giây (âm: nói chồng). file: bỏ ngôn ngữ nhận lúc ghi, như khi lời thoại trực tiếp lỗi */
const CASES: { name: string; turns: Turn[]; quiet: number; file?: boolean }[] = [
  { name: '14 lượt, nghỉ 0,9 giây', turns: TALK, quiet: 0.9 }, { name: '14 lượt, nói chồng 1,2 giây', turns: TALK, quiet: -1.2 },
  { name: 'Anh rồi Việt, nghỉ 0,9 giây', turns: [ME[0]!, ...EN, ME[1]!, ...VI], quiet: 0.9 }, { name: 'Việt rồi Anh, nghỉ 0,9 giây', turns: [ME[0]!, ...VI, ME[1]!, ...EN], quiet: 0.9 },
  { name: 'Anh rồi Việt liền nhau, nghỉ 0,5 giây', turns: [ME[0]!, ...EN, ...VI], quiet: 0.5 }, { name: 'Việt rồi Anh liền nhau, nghỉ 0,5 giây', turns: [ME[0]!, ...VI, ...EN], quiet: 0.5 },
  // Câu Việt ngay trước chỗ đổi: hỏi riêng thì whisper small không rõ tiếng gì (vi 0,07, en 0,21)
  { name: 'Câu cuối trước chỗ đổi nghe không rõ, Việt rồi Anh, nghỉ 0,5 giây', turns: [ME[0]!, ...VI.filter((_, i) => i !== 3), ...MORE_VI.slice(0, 3), VI[3]!, ...EN], quiet: 0.5 },
  // Phần tiếng Việt nằm ở nửa sau của đoạn 30 giây thứ hai, tiếng Anh ở cả hai phía
  { name: 'chỉ chép cả file, Anh rồi Việt rồi Anh', turns: [ME[0]!, ...EN, ...MORE_EN, ...EN.slice(0, 2), ...MORE_VI.slice(0, 3), ...EN, ...MORE_EN], quiet: 0.5, file: true },
  { name: 'chỉ tiếng Anh', turns: [ME[0]!, ...EN], quiet: 0.9 }, { name: 'chỉ chép cả file, Anh rồi Việt', turns: [ME[0]!, ...EN.slice(0, 4), ...VI], quiet: 0.7, file: true },
];
const DIR = path.join(tmpdir(), 'tawny-say'); mkdirSync(DIR, { recursive: true });
function say(voice: string, text: string): Float32Array {
  const f = path.join(DIR, `${createHash('sha1').update(`${voice}:${text}`).digest('hex')}.wav`); if (!existsSync(f)) execFileSync('say', ['-v', voice, '-o', f, '--data-format=LEI16@16000', text]);
  const s = readWav(readFileSync(f)).samples; const loud = (x: number) => Math.abs(x) >= 0.01; return s.slice(s.findIndex(loud), s.length - [...s].reverse().findIndex(loud));
}
afterAll(killServers);

describe.runIf(ready)('lời thoại sau khi dừng', { timeout: 120_000 }, () => {
  for (const c of CASES.filter(x => x.name.includes(only))) it(c.name, async () => {
    const clips = c.turns.map(([w, l, t]) => say(VOICE[w][l], t)); let end = RATE; const at = clips.map(x => { const p = end; end += x.length + Math.round(c.quiet * RATE); return p; }); const n = Math.max(...at.map((p, i) => p + clips[i]!.length)) + RATE;
    let seed = 1; const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed / 0x7fffffff - 0.5) * 0.002; };
    const ch = { me: Float32Array.from({ length: n }, noise), them: new Float32Array(n) }; c.turns.forEach(([w], i) => clips[i]!.forEach((v, k) => { ch[w][at[i]! + k]! += v; }));
    vi.stubGlobal('fetch', ask); const srv = await startServer(dev!.bin, (p, r) => serverArgs(dev!.model, p, r, VAD)); let requests = 0;
    // FormData của jsdom không gửi được bằng fetch của Node: tự ghép multipart
    vi.stubGlobal('fetch', async (_: string, o: any) => {
      requests++; const mark = `tawny${Math.random().toString(36).slice(2)}`; const body: Buffer[] = [];
      for (const [k, v] of o.body.entries()) { const file = typeof v !== 'string'; body.push(Buffer.from(`--${mark}\r\nContent-Disposition: form-data; name="${k}"${file ? '; filename="a.wav"\r\nContent-Type: audio/wav' : ''}\r\n\r\n`), file ? Buffer.from(await v.arrayBuffer()) : Buffer.from(v), Buffer.from('\r\n')); }
      return ask(`${srv.base}/inference`, { method: 'POST', headers: { 'content-type': `multipart/form-data; boundary=${mark}` }, body: Buffer.concat([...body, Buffer.from(`--${mark}--\r\n`)]) });
    });
    vi.stubGlobal('AudioContext', class { decodeAudioData() { return Promise.resolve({ sampleRate: RATE, numberOfChannels: 2, length: n, duration: n / RATE, getChannelData: (k: number) => (k ? ch.them : ch.me) }); } close() { return Promise.resolve(); } });
    let node: any; vi.stubGlobal('AudioWorkletNode', class { port: any = { postMessage() {}, onmessage: null }; constructor() { node = this; } disconnect() {} });
    mem.clear(); mountApp(); replaceState(fresh()); Object.assign(state.settings, { onboarded: true, language: 'vi', languageFollowsUi: true, autoEnhance: false }); aiCfg().stt.provider = 'local-stt';
    const note: any = blankNote('Họp'); note.recLang = 'vi'; note.tsource = 'whisper-pending'; note.audio = { id: 'a', mime: 'audio/webm', size: 10, duration: n / RATE, createdAt: Date.now(), channels: 'mic+system' }; h.db.set('a', new Blob(['x'])); state.notes.unshift(note);
    const report = (step: string, took: number) => {
      const said = (who: 'me' | 'them') => c.turns.filter(t => t[0] === who).map(t => t[2]).join(' '); const lines = note.transcript as any[]; const got = (who: 'me' | 'them') => lines.filter(l => (l[0] === 'me') === (who === 'me')).map(l => l[1]).join(' ');
      // Dòng có lời ở cả hai bên một lượt của người kia
      const across = lines.filter(l => c.turns.some(([w], i) => { const mine = l[0] === 'me' ? 'me' : 'them'; return w !== mine && l[2] < at[i]! / RATE && l[3] > (at[i]! + clips[i]!.length) / RATE; })).length;
      const right = (who: 'me' | 'them') => `${Math.round(100 * Math.max(0, 1 - (wer(said(who), got(who)) as any)))}%`;
      out(`| ${c.name} | ${step} | ${right('me')} | ${right('them')} | ${across} | ${requests} | ${(took / 1000).toFixed(1)} | ${JSON.stringify(note.trackLang?.them?.map((x: any) => [Math.round(x.from * 10) / 10, x.lang]) || [])} |`); requests = 0;
      if (process.env.STOP_REPORT) appendFileSync(`${process.env.STOP_REPORT}.lines`, `\n== ${c.name} · ${step}\n${lines.map(l => `${l[2]}-${l[3]} ${l[0]}: ${l[1]}`).join('\n')}\n`);
    };
    let redo = true;
    if (!c.file) {
      const { trackLang, lockTrackLang } = meeting; const auto = (meeting as any).trackLangAuto; const t0 = Date.now();
      const tap = (await startLiveTap({ audioWorklet: { addModule: async () => {} } } as any, { connect() {} } as any, true, { onLine: (l: any) => { note.transcript.push(l); note.transcript.sort((a: any, b: any) => a[2] - b[2]); }, onDrop: (l: any) => { note.transcript = note.transcript.filter((x: any) => x !== l); }, onFix: (l: any, text: string, to: number) => { l[1] = text; l[3] = to; return true; }, lang: (t: any, s: any) => trackLang(note, t, s), auto: (t: any, s: any) => auto(note, t, s), lock: (t: any, l: any, from: any) => lockTrackLang(note, t, l, from) } as any))!;
      // Nhanh hơn giờ thật, nhưng chờ server chép kịp như máy đủ mạnh
      for (let i = 0; i < n; i += 1600) { node.port.onmessage({ data: { mic: ch.me.slice(i, i + 1600), sys: ch.them.slice(i, i + 1600) } }); while ((tap.session as any).queue.length || (tap.session as any).busy) await new Promise(r => setTimeout(r, 2)); }
      stopLiveTap(tap); const r = await finishLive(tap); redo = !!r.redo; report('trực tiếp', Date.now() - t0); expect(r.ok).toBe(true);
    }
    // Chép cả file: app làm bước này khi redo; đo cả khi không cần, vì người dùng có nút "Chép lại"
    const t1 = Date.now(); await whisperTranscribe(note.id, { confirmed: true, bg: true, editsOk: true }); report(redo ? 'sau khi dừng' : 'bấm "Chép lại" (app không tự chép lại)', Date.now() - t1); expect(note.transcript.length).toBeGreaterThan(0);
    // Không gọi vi.unstubAllGlobals: nó gỡ cả localStorage giả của helpers/env
    srv.stop();
  });
});
