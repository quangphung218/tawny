// @vitest-environment jsdom
import '../unit/helpers/env';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DEV_DIR, readDevWhisper, ROOT } from '../../scripts/whisper-dev-env.mjs';
import { replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { MeetLang, Note, TranscriptLine } from '../../src/data/types';
import { setList } from '../../src/desktop/model-status';
import { mergeTurns } from '../../src/transcript/live';
import { kickTranslate, trState } from '../../src/transcript/translate-note';
import { inferenceFields } from '../../src/transcript/whisper-lang';
import { whisperLines } from '../../src/transcript/whisper-lines';
import { killServers, startServer } from './server';

/* Dịch lời thoại sau cuộc họp (#287) với model thật: TRANSLATE_MODEL=<file .gguf> npm run test:translate-note
   20 câu mỗi chiều (en→vi, ja→vi, vi→en) đọc bằng `say`, chép bằng whisper-server thật, rồi dịch bằng đúng việc nền của app
   (src/transcript/translate-note.ts) qua electron/translate.ts. Chất lượng do người đọc bảng rồi chấm; test chỉ kiểm tên người còn nguyên.
   TEXT=1: dịch thẳng chữ gốc, bỏ bước chép lời, để tách lỗi dịch khỏi lỗi chép. HOUR=1: thêm lượt dịch lời thoại dài một giờ (khoảng 9.000 chữ) để đo thời gian. LIVE_REPORT=<file.md>: ghi kết quả. */
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-tr-note-'));
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => ROOT, getPath: () => tmp, on: () => {} }, ipcMain: { handle() {}, on() {} } }));
const { serverArgs } = await import('../../electron/whisper'); const tr = await import('../../electron/translate');
const sh = promisify(execFile); const BIN = process.env.LLAMA_BIN || path.join(ROOT, 'resources/llama/bin/llama-server');
const dev = readDevWhisper(path.join(process.env.WHISPER_DIR || DEV_DIR, 'whisper-dev.json')); const MODEL = process.env.TRANSLATE_MODEL || '';
const ready = !!dev && process.platform === 'darwin' && !!MODEL && existsSync(MODEL) && existsSync(BIN);
const NAMES = ['Lan', 'Trần Minh Đức', 'Mai Phương', 'Helen Park', 'Kenji Sato'];
const SAY: Record<MeetLang, { voice: string; lines: string[] }> = {
  en: { voice: 'Samantha', lines: ['Good morning everyone, let us get started.', 'Last week the team finished the login page.', 'The customer wants to see a demo on Friday.', 'I think we should agree on the design before we write any code.', 'Helen will send the list of issues this afternoon.', 'Our server costs went up a lot this month.', 'We need to understand the reason before we buy more machines.', 'The testing team asked for three more days.', 'Kenji found the bug in the payment service last night.', 'It only happens when two people pay at the same time.', 'Can you share your screen, please?', 'The contract with the new partner is not signed yet.', 'Let us move the release to the second week of January.', 'About forty percent of users never open the settings page.', 'Please do not deploy anything on Thursday night.', 'I will talk to Lan about the budget tomorrow.', 'The report is good, but the numbers on page three are wrong.', 'If the build fails again, we roll back to the old version.', 'Who is going to write the setup guide?', 'Thank you all, see you next Monday.'] },
  ja: { voice: 'Kyoko', lines: ['おはようございます。会議を始めましょう。', '先週、ログイン画面が完成しました。', 'お客様は金曜日にデモを見たいそうです。', '来週、ランさんに見積もりを送ります。', 'サーバーの費用が今月とても増えました。', 'テストにあと三日必要です。', '昨日の夜、佐藤さんが支払いの不具合を見つけました。', '二人が同時に支払うと、エラーになります。', '画面を共有していただけますか。', '新しい契約はまだ締結していません。', 'リリースを一月の第二週に延期しましょう。', '木曜日の夜は何も公開しないでください。', '予算については、明日ミンドゥックさんと相談します。', '報告書は良いですが、三ページの数字が間違っています。', 'もう一度失敗したら、前のバージョンに戻します。', '誰がマニュアルを書きますか。', '開発チームは来月二人増えます。', 'この機能は本当に必要でしょうか。', 'ヘレンさんの意見に賛成です。', 'ありがとうございました。また月曜日に会いましょう。'] },
  vi: { voice: 'Linh', lines: ['Chào mọi người, mình bắt đầu họp nhé.', 'Tuần trước nhóm đã làm xong trang đăng nhập.', 'Khách hàng muốn xem bản demo vào thứ sáu.', 'Mai gặp nhau ở văn phòng lúc chín giờ nhé.', 'Phương án này ổn nhưng hơi tốn tiền.', 'Chị Lan sẽ gửi báo giá trong chiều nay.', 'Chi phí máy chủ tháng này tăng nhiều quá.', 'Đội kiểm thử xin thêm ba ngày.', 'Tối qua anh Đức tìm ra lỗi ở phần thanh toán.', 'Lỗi chỉ xảy ra khi hai người trả tiền cùng lúc.', 'Bạn chia sẻ màn hình giúp mình được không?', 'Hợp đồng với đối tác mới vẫn chưa ký.', 'Mình dời ngày phát hành sang tuần thứ hai của tháng một.', 'Đừng triển khai gì vào tối thứ năm.', 'Khoảng bốn mươi phần trăm người dùng chưa bao giờ mở trang cài đặt.', 'Báo cáo tốt, nhưng số liệu ở trang ba bị sai.', 'Nếu lỗi nữa thì mình quay về phiên bản cũ.', 'Ai sẽ viết tài liệu hướng dẫn cài đặt?', 'Mình cần hiểu lý do trước khi mua thêm máy.', 'Cảm ơn mọi người, hẹn gặp lại vào thứ hai tuần sau.'] },
};
async function memory() {
  const { stdout } = await sh('ps', ['-axo', 'pid=,rss=,comm=']); const row = stdout.split('\n').find(l => l.trim().endsWith('/llama-server')); if (!row) return '–';
  const [pid, rss] = row.trim().split(/\s+/); const own = await sh('footprint', ['-p', pid!]).then(r => /Footprint:\s*([\d.]+\s*[KMG]B)/.exec(r.stdout)?.[1] || '?', () => '?'); return `RSS ${Math.round(Number(rss) / 1024)} MB, phần riêng ${own}`;
}
function wav(lang: MeetLang, i: number) { const f = path.join(tmp, `${lang}-${i}.wav`); execFileSync('say', ['-v', SAY[lang].voice, '-o', f, '--data-format=LEI16@16000', SAY[lang].lines[i]!]); return readFileSync(f); }
async function hear(base: string, lang: MeetLang, i: number) {
  const mark = '----tawny'; const part = (k: string, v: string) => `--${mark}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
  const body = Buffer.concat([Buffer.from(inferenceFields(lang).map(([k, v]) => part(k, v)).join('') + `--${mark}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n`), wav(lang, i), Buffer.from(`\r\n--${mark}--\r\n`)]);
  return whisperLines(await (await fetch(base + '/inference', { method: 'POST', headers: { 'Content-Type': `multipart/form-data; boundary=${mark}` }, body })).json(), 'spk2');
}
function note(lines: TranscriptLine[], lang: MeetLang): Note {
  const n = blankNote('Họp Contour') as Note; Object.assign(n, { attendees: ['me', ...NAMES], transcript: lines, tsource: 'whisper-local', whisper: { at: 0, model: '', seconds: 0, lang }, tr: { on: true } }); state.notes.unshift(n); return n;
}
async function translate(n: Note) { const t0 = performance.now(); kickTranslate(0); await vi.waitFor(() => expect(n.tr!.done).toBe(true), { timeout: 25 * 60_000, interval: 100 }); expect(trState(n).state).toBe('none'); return (performance.now() - t0) / 1000; }

afterAll(async () => { killServers(); await tr.quitTranslate(); });
describe.skipIf(!ready)('dịch lời thoại sau cuộc họp (#287)', () => {
  it('đo, in bảng', async () => {
    // fetch của Node không nhận AbortSignal của jsdom; phép đo không huỷ câu nào nên bỏ signal
    const real = fetch; vi.stubGlobal('fetch', (u: string, o: any = {}) => real(u, { ...o, signal: undefined }));
    vi.stubEnv('TAWNY_LLAMA_BIN', BIN); vi.stubEnv('TAWNY_LLAMA_MODEL', MODEL); await tr.setupTranslate(() => true, async () => MODEL);
    replaceState(fresh()); state.settings.onboarded = true; state.notes = [];
    (window as any).tawny = { platform: 'darwin', translate: { start: (w: any) => tr.startTranslate(w), line: (a: any) => tr.translateLine(a), abort() {}, stop: (w: any) => { void tr.stopTranslate(w); } } };
    setList({ models: [], bundled: null, free: 1, dir: '', ready: true, translate: { id: 'hy', state: 'ready', have: 1, total: 1, sizeMB: 1 } } as any);
    const srv = await startServer(dev!.bin, (port, p) => serverArgs(dev!.model, port, p, dev!.vad && existsSync(dev!.vad) ? dev!.vad : '')); const out: string[] = []; const heard: TranscriptLine[] = [];
    for (const lang of (process.env.LANGS || 'en,ja,vi').split(',') as MeetLang[]) {
      const lines: TranscriptLine[] = [];
      // Mỗi câu nói là một lượt nói riêng, như lời thoại đã gộp lượt của app (mergeTurns)
      for (let i = 0; i < SAY[lang].lines.length; i++) if (process.env.TEXT) lines.push(['spk2', SAY[lang].lines[i]!, i * 6, i * 6 + 4]); else lines.push(...mergeTurns(await hear(srv.base, lang, i)).map(l => [l[0], l[1], i * 6 + (l[2] || 0), i * 6 + (l[3] || 0)] as TranscriptLine));
      heard.push(...lines); const n = note(lines, lang); const s = await translate(n); const none = n.transcript.filter(l => !l[5]?.t).length;
      out.push(`### ${lang}: ${lines.length} dòng, ${s.toFixed(1)} s, ${none} dòng không có bản dịch`, ...n.transcript.map((l, i) => `${i + 1}. ${l[1]}\n   → ${l[5]?.t || '(không có)'}`), '');
    }
    if (!process.env.LANGS) {
      const days = ['Họp vào sáng thứ 2 nhé.', 'Thứ 3 mình nghỉ.', 'Tối thứ 4 có demo.', 'Gửi trước thứ 5.', 'Từ thứ 3 tới thứ 7 em bận.', 'Sáng thứ 6 mình gặp khách.', 'Hẹn gặp lại vào thứ hai tuần sau.', 'Đây là lần thứ 3 bị lỗi.'];
      const n = note(days.map((x, i) => ['me', x, i * 5, i * 5 + 3]), 'vi'); await translate(n); out.push('### Thứ trong tuần (chữ, không qua chép lời)', ...n.transcript.map(l => `${l[1]}\n   → ${l[5]?.t || '(không có)'}`), '');
    }
    srv.stop();
    if (process.env.HOUR) {
      // Khoảng 150 chữ mỗi phút, 9.000 chữ; mỗi dòng 2 câu như lời thoại đã gộp lượt nói
      const size = (l: TranscriptLine) => (/[ぁ-ん]/.test(l[1]) ? l[1].length / 2 : l[1].split(' ').length); const lines: TranscriptLine[] = []; let words = 0;
      for (let i = 0; words < 9000; i += 2) { const a = heard[i % heard.length]!, b = heard[(i + 1) % heard.length]!; lines.push(['spk2', `${a[1]} ${b[1]}`, i * 5, i * 5 + 8]); words += size(a) + size(b); }
      const n = note(lines, 'en'); let mem = ''; const timer = setTimeout(() => { void memory().then(m => { mem = m; }); }, 20_000); const s = await translate(n); clearTimeout(timer);
      out.push(`### Một giờ: ${lines.length} dòng, ${Math.round(words)} chữ, ${(s / 60).toFixed(1)} phút, ${n.transcript.filter(l => !l[5]?.t).length} dòng không có bản dịch. RAM: ${mem}`);
    }
    const all = out.join('\n'); console.log(all); if (process.env.LIVE_REPORT) writeFileSync(path.resolve(ROOT, process.env.LIVE_REPORT), all);
    for (const n of state.notes) for (const l of n.transcript) for (const w of ['Lan', 'Helen', 'Kenji', 'Đức']) if (l[5]?.t && new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, 'u').test(l[1])) expect(l[5].t, l[1]).toContain(w);
  });
});
