import { mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanAnswer } from '../../electron/translate-text';
import { aiCfg } from '../../src/config/ai';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeBackup, readBackup, restoreBackup } from '../../src/data/backup';
import { migrate } from '../../src/data/migrate';
import { notesOk } from '../../src/data/note-check';
import { blankNote } from '../../src/data/query';
import { save } from '../../src/data/save';
import { fresh } from '../../src/data/store';
import { addTerm, keepWords, removeTerm } from '../../src/data/terms';
import type { TranscriptLine } from '../../src/data/types';
import { models, setList } from '../../src/desktop/model-status';
import { onClick, wipeAll } from '../../src/events/click';
import { onContentClick } from '../../src/events/content';
import { noteMarkdown } from '../../src/export';
import { sendDoc } from '../../src/export/send-doc';
import { sharePage } from '../../src/export/share-page';
import { setLocale } from '../../src/i18n';
import { proc } from '../../src/processing';
import { render } from '../../src/router';
import { transcriptPaneHtml, transcriptSrt, transcriptTxt } from '../../src/screens/editor';
import { submitTerm } from '../../src/screens/transcript-tr';
import { readOnly } from '../../src/screens/trash';
import { assignSpeakers } from '../../src/transcript/diarize';
import { closeFindBar, commitEdit, findInput, findStep, openFindBar, replaceAll, replaceOne, startEdit } from '../../src/transcript/edit';
import { mergeTurns } from '../../src/transcript/live';
import { initNoteTranslate, stopNoteTranslate, termChanged, termDropped, translateNote, trState, yieldTranslate } from '../../src/transcript/translate-note';
import { differsFromCaption, forModel, lineTranslation, pieces, targetOf, trReady, trView } from '../../src/transcript/translated';

/* #287 mục 3: dịch lời thoại sau cuộc họp. window.tawny giả, câu trả lời do test quyết định; server thật ở translate-server.test.ts, model thật ở tests/wer */
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
const click = (el: Element | null) => { expect(el).not.toBeNull(); const e = { target: el, preventDefault() {} } as any; onClick(e); onContentClick(e); };
let n: any; let row: any; let calls: string[]; let asks: { a: any; done: (tr: string | null) => void }[]; let auto: ((a: any) => string | null) | null; let startOk: boolean; let copied: string;
const list = () => ({ models: [], bundled: null, free: 9e9, dir: '', ready: true, translate: row }) as any;
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const L = (who: string, text: string, t: number, end = t + 2): TranscriptLine => [who, text, t, end];
const vi1 = (a: any) => `${a.to === 'en' ? 'EN' : 'VI'} ${a.text}`;
const trs = () => n.transcript.map((l: any) => lineTranslation(l)?.t ?? null);
const EN = ['Good morning.', 'We ship on Friday.', 'Lan will test it.'];

let hooked = false;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-10-02T13:45:00') }); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.uiLang = 'en'; state.notes = [];
  calls = []; asks = []; auto = vi1; startOk = true; copied = ''; row = { id: 'hy', state: 'ready', have: 1, total: 1, sizeMB: 1348 };
  (window as any).tawny = { platform: 'darwin',
    whisperModels: { list: async () => list(), onProgress() {}, async download() { calls.push('download'); row = { ...row, state: 'downloading', have: 0, total: 100 }; return list(); }, async pause() { calls.push('pause'); row = { ...row, state: 'partial' }; return list(); } },
    translate: { start: async (w: string) => { calls.push('start ' + w); return startOk; }, line: (a: any) => { let done!: (t: string | null) => void; const p = new Promise<string | null>(r => { done = r; }); asks.push({ a, done }); if (auto) done(auto(a)); return p; },
      abort: (id: number) => { calls.push('abort ' + id); asks.find(x => x.a.id === id)?.done(null); }, stop: (w: string) => { calls.push('stop ' + w); } } };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => { copied = s; } } });
  Object.assign(rec, { active: false, starting: false, noteId: null }); Object.assign(ui, { chatOpen: false, noteTab: 'mine', tBar: null, tEdit: null, tFind: null, reviewing: null, current: null, scroll: {} }); proc.noteId = null;
  n = blankNote('Weekly'); Object.assign(n, { tsource: 'whisper-local', attendees: ['me', 'Lan'], whisper: { at: 0, model: '', seconds: 1, lang: 'en' }, transcript: EN.map((x, i) => L('spk2', x, i * 5)) }); state.notes.push(n);
  history.replaceState(null, '', '#/note/' + n.id); setList(list()); if (!hooked) { hooked = true; initNoteTranslate(); } render();
});
afterEach(async () => { setLocale('en'); auto = () => null; state.notes = []; rec.active = false; proc.noteId = null; asks.forEach(x => x.done(null)); await tick(20_000); models.list = null; delete (window as any).tawny; vi.useRealTimers(); });
const run = async (ms = 5000) => { n.tr = { ...n.tr, on: true }; save(); await tick(ms); };

describe('việc dịch', () => {
  it('dịch mọi dòng rồi mới có công tắc cách xem; server chỉ chạy trong lúc dịch; câu trước gửi kèm, tên được giữ', async () => {
    expect($('.t-tr-view')).toBeNull(); auto = null; await run(1300);
    expect(asks).toHaveLength(1); expect($('#t-tr')!.textContent).toContain('Translating 0/3'); expect($('.t-tr-view')).toBeNull();
    for (let i = 0; i < 3; i++) { asks[i]!.done(vi1(asks[i]!.a)); await tick(); }
    expect(trs()).toEqual(EN.map(x => 'VI ' + x)); expect(asks[2]!.a).toMatchObject({ before: EN.slice(0, 2), names: ['Lan'], to: 'vi', note: true }); expect(n.tr.done).toBe(true);
    await tick(3000); expect(calls.filter(c => c.startsWith('start'))).toEqual(['start note']); expect(calls.at(-1)).toBe('stop note'); expect($('.t-tr-view')).not.toBeNull(); expect(trView(n)).toBe('orig');
  });
  it('chưa bật dịch thì không làm gì', async () => { save(); await tick(10_000); expect(calls).toEqual([]); });
  it.each<[string, () => void, () => void]>([
    ['đang ghi', () => { rec.active = true; }, () => { rec.active = false; }], ['đang tóm tắt', () => { proc.noteId = 'x'; }, () => { proc.noteId = null; }], ['hộp Xem lại đang mở', () => { ui.reviewing = { id: n.id } as any; }, () => { ui.reviewing = null; }],
    ['còn chờ chép lại cả file', () => { (window as any).tawny.whisper = { endpoint: 'http://127.0.0.1:9/a' }; aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = ''; n.whisperQueue = { at: 1 }; }, () => { delete n.whisperQueue; }],
  ])('chờ khi %s, xong thì dịch', async (_name, on, off) => {
    on(); await run(20_000); expect(asks).toHaveLength(0); off(); await tick(5000); expect(trs()).toEqual(EN.map(x => 'VI ' + x));
  });
  it('bản chờ chép lại mà không còn tự chạy được: vẫn dịch, không chờ mãi', async () => { n.whisperQueue = { at: 1, stopped: true }; await run(); expect(n.tr.done).toBe(true); });
  it('bản ghi mới bắt đầu giữa chừng: huỷ câu đang dịch ngay, trả server; hết ghi thì dịch lại đúng câu đó', async () => {
    auto = null; await run(1300); asks[0]!.done('VI 1'); await tick(); expect(asks).toHaveLength(2);
    rec.active = true; yieldTranslate(); await tick(); expect(calls).toContain('abort ' + asks[1]!.a.id); expect(calls.at(-1)).toBe('stop note'); await tick(30_000); expect(asks).toHaveLength(2); expect(trs()).toEqual(['VI 1', null, null]);
    rec.active = false; auto = vi1; await tick(5000); expect(asks[2]!.a.text).toBe(EN[1]); expect(trs()).toEqual(['VI 1', 'VI ' + EN[1], 'VI ' + EN[2]]);
  });
  it('bản ghi rất ngắn, bắt đầu rồi dừng trong lúc việc dịch đang nghỉ giữa hai lần thử: xin lại server rồi dịch tiếp, không báo lỗi', async () => {
    let up = false; const tr = (window as any).tawny.translate; const { start, line, stop } = tr; tr.start = (w: string) => { up = true; return start(w); }; tr.stop = (w: string) => { up = false; stop(w); }; tr.line = (a: any) => (up ? line(a) : Promise.resolve(null));
    auto = null; await run(1300); rec.active = true; yieldTranslate(); await tick(50); rec.active = false; auto = vi1; await tick(10_000); expect(trs()).toEqual(EN.map(x => 'VI ' + x)); expect(toasts()).toEqual([]);
  });
  it('bị bản ghi mới cắt ngang nhiều lần, hay lỗi lẻ tẻ xen giữa các câu dịch được: không coi là hỏng', async () => {
    auto = null; await run(1300); for (let i = 0; i < 4; i++) { rec.active = true; yieldTranslate(); await tick(3000); rec.active = false; await tick(4000); }
    expect(asks).toHaveLength(5); expect(asks.at(-1)!.a.text).toBe(EN[0]); expect(toasts()).toEqual([]); n.transcript = Array.from({ length: 5 }, (_, i) => L('spk2', `Line ${i}.`, i * 5)); let k = 0; auto = a => (k++ % 2 ? vi1(a) : null); asks.at(-1)!.done(null); await tick(20_000); expect(trs()).not.toContain(null); expect(toasts()).toEqual([]);
  });
  it('app thoát giữa chừng: phần đã dịch nằm trong dữ liệu đã lưu, lần sau dịch tiếp phần còn lại', async () => {
    n.transcript = Array.from({ length: 30 }, (_, i) => L('spk2', `Line number ${i}.`, i * 5)); auto = null; await run(1300);
    for (let i = 0; i < 12; i++) { asks[i]!.done('VI ' + i); await tick(600); }
    const disk = JSON.parse(mem.get('tawny-v1')!).notes[0]; const kept = disk.transcript.filter((l: any) => l[5]).length; expect(kept).toBeGreaterThanOrEqual(8); expect(disk.tr).toEqual({ on: true });
    // Mở lại app: state đọc từ đĩa, là object khác
    const was = asks.length; const late = asks.at(-1)!; replaceState({ ...state, notes: [disk] } as any); n = state.notes[0]; late.done('muộn'); auto = vi1; save(); await tick(10_000);
    expect(asks.length - was).toBe(30 - kept); expect(trs().slice(0, 3)).toEqual(['VI 0', 'VI 1', 'VI 2']); expect(trs()).not.toContain('muộn'); expect(trs()).not.toContain(null);
  });
  it('dừng: câu đang dịch bị huỷ, xem được phần đã dịch; Dịch tiếp thì chạy nốt', async () => {
    auto = null; await run(1300); asks[0]!.done('VI 1'); await tick(); stopNoteTranslate(n); await tick(10_000);
    expect(asks).toHaveLength(2); expect(trState(n)).toMatchObject({ state: 'stopped', done: 1, total: 3 }); expect(trReady(n)).toBe(true); render(); expect($('#t-tr')!.textContent).toContain('Translated 1/3');
    auto = vi1; click($('[data-action="t-tr-start"]')); await tick(5000); expect(n.tr.done).toBe(true); expect(trs()[0]).toBe('VI 1');
  });
  it('chưa có model: hỏi tải; tải xong thì tự dịch; không đụng cài đặt dịch lúc ghi', async () => {
    row.state = 'none'; row.have = 0; setList(list()); translateNote(n); expect($('#modal-title')!.textContent).toBe('Download the translation model?'); expect(calls).toEqual([]);
    $('[data-action="confirm-ok"]')!.click(); await tick(); expect(calls).toEqual(['download']); expect(recCfg().translate).toBeFalsy(); expect(trState(n).state).toBe('loading');
    row = { ...row, state: 'ready' }; setList(list()); await tick(5000); expect(n.tr.done).toBe(true);
  });
  it.each(['network', 'stalled'])('mất mạng khi tải model (%s): dải báo mất mạng, không quay về phần trăm; có mạng lại thì tải tiếp rồi dịch', async error => {
    n.tr = { on: true }; row = { ...row, state: 'downloading', have: 10, total: 100 }; setList(list()); render(); const text = () => $('#t-tr [data-tr-status]')!; expect(text().textContent).toBe('Downloading the translation model 10%');
    row = { ...row, state: 'partial', error }; setList(list()); expect(text().textContent).toBe('Offline'); expect(text().title).toMatch(/The download continues when/); const stop = $('[data-action="t-tr-stop"]')!; stop.focus();
    setList(list()); expect(text().textContent).toBe('Offline'); expect(document.activeElement).toBe(stop); render(); expect(text().textContent).toBe('Offline');
    row = { ...row, state: 'downloading', error: undefined, have: 40 }; setList(list()); expect(text().textContent).toBe('Downloading the translation model 40%'); expect(text().title).toBe(''); row = { ...row, have: 60 }; setList(list()); expect(text().textContent).toBe('Downloading the translation model 60%');
    row = { ...row, state: 'ready' }; setList(list()); await tick(5000); expect(n.tr.done).toBe(true);
  });
  it.each<[string, () => void]>([
    ['bỏ tên', () => click($('[data-action="term-remove"][data-value="Lan"]'))],
    ['thêm tên', () => { const i = $<HTMLInputElement>('#term-new')!; i.value = 'Friday'; submitTerm(i.form!, n); }],
  ])('%s khi model đã bị xoá: bản dịch cũ còn hiện; có model lại thì dịch lại', async (_name, act) => {
    n.transcript = [L('spk2', 'Lan is off on Friday.', 0), L('spk2', 'Good job.', 5)]; auto = () => 'VI cũ'; await run(); n.tr.view = 'tr'; const from = asks.length; row = { ...row, state: 'none', have: 0 }; setList(list()); render();
    click($('[data-action="t-menu"]')); click($('[data-action="terms-open"]')); act(); await tick(5000); expect(asks).toHaveLength(from); expect(trs()).toEqual(['VI cũ', 'VI cũ']); expect($('.t-line .t-text')!.textContent).toBe('VI cũ'); expect(notesOk(JSON.parse(mem.get('tawny-v1')!).notes)).toBe(true);
    auto = () => 'VI mới'; row = { ...row, state: 'ready' }; setList(list()); await tick(5000); expect(asks.slice(from).map(x => x.a.text)).toEqual(['Lan is off on Friday.']); expect(trs()).toEqual(['VI mới', 'VI cũ']); await tick(10_000); expect(asks).toHaveLength(from + 1);
  });
  it.each<[string, string[], string, () => void]>([
    ['bỏ tên', ['Lan'], '[]', () => { const old = keepWords(n); removeTerm(n, 'Lan'); termDropped(n, old); }], ['thêm tên', [], '["Lan"]', () => { addTerm(n, 'Lan'); termChanged(n, 'Lan'); }],
  ])('%s đúng lúc dòng có tên đó đang được dịch: dòng được dịch lại theo danh sách mới', async (_name, terms, want, change) => {
    n.attendees = ['me']; n.speakers = {}; n.terms = { add: terms, del: [] }; n.transcript = [L('spk2', 'Lan will test it.', 0), L('spk2', 'We ship on Friday.', 5)]; delete n.tr; auto = null; const from = asks.length; await run(1300);
    change(); save(); for (let i = from; i < from + 3; i++) { expect(asks[i]).toBeDefined(); asks[i]!.done(`VI ${i - from}`); await tick(); } await tick(5000);
    const sent = asks.slice(from).filter(x => x.a.text === 'Lan will test it.'); expect(sent).toHaveLength(2); expect(JSON.stringify(sent[1]!.a.names)).toBe(want); expect(asks).toHaveLength(from + 3); expect(n.tr.done).toBe(true);
  });
  it('bỏ tên có trong mọi dòng khi đang xem Bản dịch: công tắc và bản dịch cũ ở lại trong lúc dịch lại', async () => {
    n.transcript = [L('spk2', 'Lan one.', 0), L('spk2', 'Lan two.', 5), L('spk2', 'Lan three.', 10)]; await run(); n.tr.view = 'tr'; render(); auto = null; const from = asks.length;
    click($('[data-action="t-menu"]')); click($('[data-action="terms-open"]')); click($('[data-action="term-remove"][data-value="Lan"]')); await tick(1300); const text = () => [...document.querySelectorAll('.t-line .t-text')].map(x => x.textContent);
    expect($('#t-tr')!.textContent).toContain('Translating 0/3'); expect($('[data-action="t-tr-view"][data-value="tr"]')!.getAttribute('aria-pressed')).toBe('true'); expect(text()).toEqual(['VI Lan one.', 'VI Lan two.', 'VI Lan three.']);
    asks[from]!.done('Làn một.'); await tick(); expect(text()).toEqual(['Làn một.', 'VI Lan two.', 'VI Lan three.']); auto = vi1; asks[from + 1]!.done('Làn hai.'); await tick(5000); expect(n.tr.done).toBe(true); expect(trState(n).state).toBe('none');
  });
  it('bấm Dừng dịch lúc mất mạng: lượt tải cũng dừng, không tự tải tiếp khi có mạng', async () => {
    row.state = 'none'; row.have = 0; setList(list()); translateNote(n); $('[data-action="confirm-ok"]')!.click(); await tick(); row = { ...row, state: 'partial', error: 'network' }; setList(list()); stopNoteTranslate(n); await tick(); expect(calls).toEqual(['download', 'pause']);
  });
  it.each<[string, () => void, (string | null)[]]>([
    // [bỏ tên nào, chuẩn bị, các dòng được dịch lại]
    ['Lan', () => {}, ['Lan will test it.']],
    ['Trần Quốc Dũng', () => { n.attendees.push('Trần Quốc Dũng'); n.transcript = [L('spk2', 'Dũng will call.', 0), L('spk2', 'Lan is here.', 5), L('spk2', 'Trần Quốc Dũng is late.', 10)]; }, ['Dũng will call.', 'Trần Quốc Dũng is late.']],
    ['Lan', () => { n.transcript = [L('spk2', 'ランさんに送ります。', 0), L('spk2', 'Landing page is done.', 5)]; }, ['ランさんに送ります。']],
    ['Weekly', () => { n.title = 'Contour Weekly'; n.terms = { add: ['Weekly'], del: [] }; }, []],
  ])('bỏ tên %s khỏi danh sách: chỉ các dòng có tên đó được dịch lại', async (word, set, want) => {
    set(); await run(); expect(n.tr.done).toBe(true); const from = asks.length; render(); click($('[data-action="t-menu"]')); click($('[data-action="terms-open"]')); click($(`[data-action="term-remove"][data-value="${word}"]`)); await tick(5000);
    expect(asks.slice(from).map(x => x.a.text)).toEqual(want); expect(trs()).not.toContain(null); for (const x of asks.slice(from)) expect(x.a.names).not.toContain(word);
  });
  it.each<[string, number, () => void, (string | null)[]]>([
    // model trả câu không dùng được hai lần (có và không có câu trước): ghi lại, hiện câu gốc, không hỏi lại mãi
    ['câu trả về không dùng được', 5, () => { auto = () => ''; }, ['', '', '']],
    ['server không chạy được', 0, () => { startOk = false; }, [null, null, null]],
    ['ba dòng liên tiếp, mỗi dòng ba lần không có câu trả lời', 9, () => { auto = () => null; }, [null, null, null]],
  ])('%s', async (_n, sent, set, want) => {
    set(); const seen: string[] = []; n.tr = { on: true }; save(); for (let i = 0; i < 30; i++) { await tick(1000); seen.push(...toasts()); } await tick(30_000); expect(asks).toHaveLength(sent); expect(trs()).toEqual(want); expect(seen.some(x => x.includes('was not translated'))).toBe(want[0] === null);
    // Người dùng bấm Dịch lần nữa thì thử lại
    startOk = true; auto = vi1; translateNote(n); await tick(5000); expect(trs()).toEqual(EN.map(x => 'VI ' + x));
  });
  it('một dòng luôn quá hạn: bỏ qua dòng đó, mọi dòng khác vẫn dịch xong và xem được; bấm Dịch hay sửa dòng thì thử lại', async () => {
    n.transcript = Array.from({ length: 10 }, (_, i) => L('spk2', `Line ${i}.`, i * 5)); auto = a => (a.text === 'Line 2.' ? null : vi1(a)); render(); await run(15_000);
    expect(trs().map((x: any, i: number) => (x ? '' : i)).filter((x: any) => x !== '')).toEqual([2]); expect(n.tr.done).toBe(true); expect(toasts()).toEqual([]); expect($('.t-tr-view')).not.toBeNull(); expect(trState(n).state).toBe('none'); expect(asks.filter(x => x.a.text === 'Line 2.')).toHaveLength(3);
    save(); await tick(10_000); expect(asks.filter(x => x.a.text === 'Line 2.')).toHaveLength(3); // không hỏi lại mãi trong phiên
    click($('[data-action="t-tr-view"][data-value="tr"]')); expect($('.t-line[data-i="2"] .t-text')!.textContent).toBe('Line 2.');
    n.transcript[2][1] = 'Line two.'; save(); await tick(5000); expect(trs()[2]).toBe('VI Line two.');
    n.transcript[4][1] = 'Line 2.'; save(); await tick(10_000); expect(trs()[4]).toBeNull(); auto = vi1; translateNote(n); await tick(5000); expect(trs()).not.toContain(null);
  });
  it('các dòng quá hạn rải rác, giữa chúng có dòng dịch được: không bỏ ghi chú', async () => {
    n.transcript = Array.from({ length: 10 }, (_, i) => L('spk2', `Line ${i}.`, i * 5)); auto = a => (/[1357]\.$/.test(a.text) ? null : vi1(a)); await run(30_000); expect(trs().filter(Boolean)).toHaveLength(6); expect(n.tr.done).toBe(true); expect(toasts()).toEqual([]);
  });
  it('ba dòng đầu đều không có câu trả lời: dừng ở đó, không thử cả ghi chú; bấm Dịch lại thì một dòng hỏng nữa chưa đủ để dừng', async () => {
    n.transcript = Array.from({ length: 10 }, (_, i) => L('spk2', `Line ${i}.`, i * 5)); auto = () => null; await run(30_000); expect(asks).toHaveLength(9); expect(trState(n).state).toBe('none');
    auto = a => (a.text === 'Line 0.' ? null : vi1(a)); translateNote(n); await tick(15_000); expect(trs().filter(Boolean)).toHaveLength(9);
  });
  it('ba dòng liền nhau không có câu trả lời sau khi đã dịch một phần: phần đã dịch xem được, có nút Dịch tiếp; bấm thì các dòng sau được dịch', async () => {
    n.transcript = Array.from({ length: 10 }, (_, i) => L('spk2', `Line ${i}.`, i * 5)); auto = a => (/[345]\.$/.test(a.text) ? null : vi1(a)); render(); await run(30_000); expect(trs().filter(Boolean)).toHaveLength(3);
    expect($('.t-tr-view')).not.toBeNull(); expect($('#t-tr')!.textContent).toContain('3/10'); click($('[data-action="t-tr-view"][data-value="tr"]')); expect($('.t-line[data-i="0"] .t-text')!.textContent).toBe('VI Line 0.');
    const b = $<HTMLButtonElement>('[data-action="t-tr-start"]')!; b.focus(); click(b); expect((document.activeElement as HTMLElement).dataset.action).toBe('t-tr-stop'); await tick(30_000); expect(trs().map((x: any, i: number) => (x ? -1 : i)).filter((i: number) => i >= 0)).toEqual([3, 4, 5]); expect(n.tr.done).toBe(true);
  });
  it('ghi chú ngắn, không dòng nào có câu trả lời: báo lỗi, không coi là dịch xong', async () => { n.transcript = n.transcript.slice(0, 2); auto = () => null; const seen: string[] = []; n.tr = { on: true }; save(); for (let i = 0; i < 12; i++) { await tick(1000); seen.push(...toasts()); } expect(seen.some(x => x.includes('was not translated'))).toBe(true); expect(n.tr.done).toBeUndefined(); });
  it('model bị xoá giữa chừng: dừng, không báo lỗi', async () => { auto = null; await run(1300); row = { ...row, state: 'none' }; setList(list()); asks[0]!.done(null); await tick(20_000); expect(toasts()).toEqual([]); expect(asks.length).toBeLessThanOrEqual(2); });
  it('câu hỏng khi kèm câu trước: hỏi lại không kèm câu trước', async () => { auto = a => (a.before.length ? '' : vi1(a)); await run(); expect(trs()).toEqual(EN.map(x => 'VI ' + x)); });
});

describe('bản dịch gắn với chữ của dòng', () => {
  beforeEach(async () => { await run(); asks = []; });
  it('sửa một dòng: bản dịch cũ thôi hiện ngay, chỉ dòng đó được dịch lại', async () => {
    auto = null; click($('[data-action="t-tr-view"][data-value="tr"]')); startEdit(n.id, 1); const f = $('[data-tedit]')!; expect(f.textContent).toBe(EN[1]); f.textContent = 'We ship on Monday.'; commitEdit();
    expect(trs()).toEqual(['VI ' + EN[0], null, 'VI ' + EN[2]]); expect($('.t-line[data-i="1"] .t-text')!.textContent).toBe('We ship on Monday.'); expect(trReady(n)).toBe(true);
    await tick(2000); expect(asks.map(x => x.a.text)).toEqual(['We ship on Monday.']); asks[0]!.done('VI thứ Hai'); await tick(3000); expect($('.t-line[data-i="1"] .t-text')!.textContent).toBe('VI thứ Hai');
  });
  it('đang gõ ở ô sửa mà bản dịch của chính dòng đó tới: ô sửa và chữ đang gõ còn nguyên', async () => {
    auto = null; click($('[data-action="t-tr-view"][data-value="both"]')); n.transcript[1][1] = 'We ship soon.'; save(); await tick(1500); startEdit(n.id, 1); const f = $('[data-tedit]')!; f.focus(); f.textContent = 'We ship so'; asks[0]!.done('VI sớm'); await tick();
    expect($('[data-tedit]')).toBe(f); expect(document.activeElement).toBe(f); expect(f.textContent).toBe('We ship so');
  });
  it('sửa trong lúc dòng đó đang được dịch: kết quả của chữ cũ bị bỏ', async () => {
    auto = null; n.transcript[0][1] = 'Hello.'; save(); await tick(1500); n.transcript[0][1] = 'Hello there.'; asks[0]!.done('VI cũ'); await tick(); expect(trs()[0]).toBeNull(); asks[1]!.done('VI mới'); await tick(); expect(trs()[0]).toBe('VI mới');
  });
  it('Tìm và thay: chỉ các dòng có chữ bị thay được dịch lại', async () => { click($('[data-action="t-tr-view"][data-value="tr"]')); ui.tBar = { id: n.id, q: 'Friday', rep: 'Monday', cur: 0 } as any; replaceAll(); await tick(5000); expect(asks.map(x => x.a.text)).toEqual(['We ship on Monday.']); });
  it('đổi tên người nói, tách người nói: giữ mọi bản dịch', async () => {
    n.speakers = { spk2: 'Helen' }; n.transcript = assignSpeakers(n.transcript, [[0, 7, 0], [9, 20, 1]], 20); save(); await tick(5000); expect(new Set(n.transcript.map((l: any) => l[0])).size).toBe(2); expect(asks).toEqual([]); expect(trs()).toEqual(EN.map(x => 'VI ' + x));
  });
  it('gộp dòng, tách dòng: dòng mới được dịch lại, dòng khác giữ nguyên', async () => {
    n.transcript = mergeTurns([[...n.transcript[0]], ['spk2', EN[1]!, 2.5, 4], n.transcript[2]] as any); save(); expect(trs()).toEqual([null, 'VI ' + EN[2]]); await tick(5000); expect(asks.map(x => x.a.text)).toEqual([`${EN[0]} ${EN[1]}`]);
  });
  it('chép lại cả file: mọi dòng được dịch lại, công tắc ẩn tới khi có bản dịch mới', async () => {
    auto = null; n.transcript = ['New one.', 'New two.'].map((x, i) => L('spk2', x, i)); expect(trReady(n)).toBe(false); save(); await tick(1500); expect(n.tr.done).toBeUndefined(); asks[0]!.done('a'); await tick(); expect(trReady(n)).toBe(false); asks[1]!.done('b'); await tick(3000); expect(trReady(n)).toBe(true);
  });
  const rows = () => [...document.querySelectorAll('#transcript-list .t-line')].map(l => [...l.querySelectorAll('.t-text')].map(x => x.textContent));
  it('dừng giữa chừng, chọn Bản dịch, dịch tiếp: công tắc ở lại; xong thì mọi dòng là bản dịch', async () => {
    n.transcript = EN.map((x, i) => L('spk2', x, i * 5)); n.tr = { on: true }; auto = null; render(); save(); await tick(1300); asks[0]!.done('VI 1'); await tick(); stopNoteTranslate(n); await tick(1000); click($('[data-action="t-tr-view"][data-value="tr"]')); expect(rows()).toEqual([['VI 1'], [EN[1]], [EN[2]]]);
    asks = []; click($('[data-action="t-tr-start"]')); await tick(100); expect($('[data-value="tr"]')!.getAttribute('aria-pressed')).toBe('true'); asks[0]!.done('VI 2'); await tick(); expect(rows()[1]).toEqual(['VI 2']); expect($('[data-value="tr"]')).not.toBeNull(); asks[1]!.done('VI 3'); await tick(3000);
    expect(rows()).toEqual([['VI 1'], ['VI 2'], ['VI 3']]); expect(n.tr).toEqual({ on: true, done: true, view: 'tr' }); expect(notesOk([JSON.parse(JSON.stringify({ ...n, tr: { ...n.tr, open: true } }))])).toBe(true);
  });
  it.each(['tr', 'both'])('đang xem %s mà cả lời thoại được chép lại: dịch xong thì các dòng theo đúng công tắc; dòng đang sửa và nút đang có focus giữ nguyên', async v => {
    click($(`[data-action="t-tr-view"][data-value="${v}"]`)); auto = null; n.transcript = ['New one.', 'New two.', 'New three.'].map((x, i) => L('spk2', x, i)); save(); render(); await tick(1500); expect(rows()).toEqual([['New one.'], ['New two.'], ['New three.']]);
    startEdit(n.id, 1); const f = $('[data-tedit]')!; f.focus(); f.textContent = 'New tw'; asks[0]!.done('a'); await tick(); asks[1]!.done('b'); await tick(); asks[2]!.done('c'); await tick(3000);
    expect($(`[data-value="${v}"]`)!.getAttribute('aria-pressed')).toBe('true'); const line = (i: number) => rows()[i]; expect([line(0), line(2)]).toEqual(v === 'tr' ? [['a'], ['c']] : [['New one.', 'a'], ['New three.', 'c']]); expect($('[data-tedit]')).toBe(f); expect(document.activeElement).toBe(f); expect(f.textContent).toBe('New tw');
    // Lời thoại lại được thay mà màn không vẽ lại: các dòng về bản gốc trong lúc dịch
    ui.tEdit = null; f.remove(); n.transcript.forEach((l: any, i: number) => { l[1] = `Again ${i}.`; }); save(); await tick(1500); expect(line(0)).toEqual(['Again 0.']);
  });
  it('dịch xong trong lúc nút tên người nói của một dòng đang có focus: dòng đó vẫn đổi, focus ở lại nút', async () => {
    n.tr = { on: true, view: 'tr' }; n.transcript = [L('spk2', 'New one.', 0)]; auto = null; render(); save(); await tick(1500); $<HTMLButtonElement>('.t-line .t-spk')!.focus(); asks[0]!.done('a'); await tick(3000); expect(rows()).toEqual([['a']]); expect(document.activeElement).toBe($('.t-line .t-spk'));
  });
  it('xoá lời thoại: bỏ trạng thái dịch', () => { const b = document.createElement('button'); b.dataset.action = 'clear-transcript'; b.dataset.note = n.id; $('#view')!.append(b); click(b); $('[data-action="confirm-ok"]')!.click(); expect(n.transcript).toEqual([]); expect(n.tr).toBeUndefined(); });
});

describe('ghi chú biến mất trong lúc dịch', () => {
  it.each<[string, () => void]>([
    ['xoá ghi chú', () => { state.trash = [{ ...n, deletedAt: 1 }]; state.notes = []; }], ['xoá toàn bộ dữ liệu', () => { void wipeAll(); }],
    ['khôi phục bản sao lưu', () => { const f = readBackup(makeBackup()) as any; expect(f.ok).toBe(true); restoreBackup(f.data); }],
  ])('%s: câu trả lời tới sau không ghi vào đâu, server được trả', async (_name, go) => {
    auto = null; await run(1300); const old = n; go(); auto = () => null; asks[0]!.done('muộn'); await tick(5000); expect(old.transcript[0][5]).toBeUndefined();
    expect(JSON.stringify([state.notes, state.trash || []])).not.toContain('muộn'); expect(calls).toContain('stop note');
  });
});

describe('dữ liệu', () => {
  it('sao lưu rồi khôi phục giữ bản dịch, cách xem, danh sách tên; cả ghi chú trong thùng rác', async () => {
    await run(); n.tr.view = 'both'; n.terms = { add: ['Lan'], del: ['Weekly'] }; const b = blankNote('Trash'); state.trash = [{ ...b, transcript: JSON.parse(JSON.stringify(n.transcript)), deletedAt: Date.now() } as any];
    const f = readBackup(makeBackup()) as any; expect(f.ok, f.msg).toBe(true); expect(restoreBackup(f.data)).toBe('saved'); const m: any = state.notes.find(x => x.id === n.id); expect(m.transcript).toEqual(n.transcript); expect(m.transcript[0][4]).toBeNull(); expect(m.tr).toEqual({ on: true, done: true, view: 'both' }); expect(m.terms).toEqual(n.terms); expect(state.trash![0]!.transcript[0]![5]).toEqual({ s: EN[0], t: 'VI ' + EN[0] });
  });
  it.each([[null, true], [{ s: 1, t: 'x' }, false], [{ s: 'a', t: 'b' }, true], [{ s: 'a', t: 'b', c: 1 }, true], ['x', false]])('phần tử thứ 6 %j: đúng dạng = %s', (x, ok) => { expect(notesOk([{ ...blankNote('a'), transcript: [['me', 'a', 0, 1, null, x]] }])).toBe(ok); });
  it.each([['tr', { on: 'yes' }], ['tr', { view: 'x' }], ['tr', { open: 1 }], ['captions', [[1, 2]]], ['terms', { add: [1] }]])('trường %s sai dạng: file sao lưu bị từ chối, dữ liệu cũ nâng phiên bản thì bỏ trường', (k, v) => {
    const bad = { ...blankNote('a'), transcript: [['me', 'a', 0, 1, null, { s: 2 }]], [k]: v }; expect(notesOk([{ ...bad, transcript: [] }])).toBe(false);
    const s: any = migrate({ ...JSON.parse(JSON.stringify(fresh())), notes: [bad], schemaVersion: 14 }); expect(s.schemaVersion).toBe(15); expect(s.notes[0][k]).toBeUndefined(); expect(s.notes[0].transcript).toEqual([['me', 'a', 0, 1, null]]);
  });
});

describe('cách xem, dấu khác phụ đề, sao chép và xuất', () => {
  beforeEach(async () => { n.captions = [[0, 2, 'VI Good morning'], [5, 7, 'VI We ship on Sunday.']]; auto = a => (a.text === EN[2] ? '' : vi1(a)); await run(); render(); });
  const view = (v: string) => click($(`[data-action="t-tr-view"][data-value="${v}"]`)); const text = () => [...document.querySelectorAll('#transcript-list .t-line')].map(l => [...l.querySelectorAll('.t-text')].map(x => x.textContent));
  const out = () => ({ txt: transcriptTxt(n), srt: transcriptSrt(n), md: noteMarkdown(n, true), web: sharePage(n, { transcript: true, summary: false, notes: false, images: false, audio: false, redact: false, filed: false } as any, {}).join(''), send: JSON.stringify(sendDoc(n, { transcript: true } as any)) });
  it('ba cách xem: chỉ bản gốc; chỉ bản dịch, dòng không dịch được hiện bản gốc; song song hai cột', () => {
    expect(text()).toEqual(EN.map(x => [x])); view('tr'); expect(text()).toEqual([['VI ' + EN[0]], ['VI ' + EN[1]], [EN[2]]]); expect($('.t-line .t-text')!.getAttribute('lang')).toBe('vi');
    view('both'); expect(text()).toEqual([[EN[0], 'VI ' + EN[0]], [EN[1], 'VI ' + EN[1]], [EN[2]]]); expect($('.t-pair')).not.toBeNull(); expect($('[data-value="both"]')!.getAttribute('aria-pressed')).toBe('true'); view('orig'); expect(text()).toEqual(EN.map(x => [x])); expect(n.tr.view).toBeUndefined();
  });
  it('dòng khác phụ đề có dấu, đầu lời thoại đếm số dòng; phụ đề được bỏ khi đã so xong', () => {
    expect($('.t-tr-count')).toBeNull(); expect($('.t-tr-changed')).toBeNull(); view('both'); expect($('.t-tr-count')!.textContent).toBe('1 line differs from the captions'); view('tr'); expect($('.t-tr-count')!.textContent).toBe('1 line differs from the captions'); expect([...document.querySelectorAll('.t-tr-changed')].map(x => [x.closest<HTMLElement>('.t-line')!.dataset.i, x.textContent])).toEqual([['1', 'Changed from the live caption']]); expect(n.captions).toBeUndefined();
  });
  it('số dòng khác phụ đề: tiếng Việt, và về Bản gốc thì mất', () => { state.settings.uiLang = 'vi'; setLocale('vi'); view('tr'); expect($('.t-tr-count')!.textContent).toBe('1 dòng khác phụ đề'); view('orig'); expect($('.t-tr-count')).toBeNull(); });
  it('sao chép và xuất theo cách xem; chữ gửi agent và bản tự đồng bộ Markdown luôn là bản gốc', async () => {
    const has = (o: Record<string, string>, s: string) => Object.entries(o).filter(([, v]) => v.includes(s)).map(([k]) => k); const all = ['txt', 'srt', 'md', 'web', 'send'];
    expect(has(out(), 'VI We')).toEqual([]); view('tr'); expect(has(out(), 'VI We ship')).toEqual(all); expect(out().txt).not.toMatch(/: We ship/); expect(has(out(), EN[2]!)).toEqual(all);
    view('both'); expect(out().txt).toContain(`: ${EN[1]}\nVI ${EN[1]}`); expect(out().web).toContain(`${EN[1]}<br>VI ${EN[1]}`); expect(noteMarkdown(n)).not.toContain('VI ');
    click($('[data-action="copy-transcript"]')); await tick(); expect(copied).toContain(`${EN[0]}\nVI ${EN[0]}`); view('orig'); click($('[data-action="copy-transcript"]')); await tick(); expect(copied).not.toContain('VI ');
  });
  it('ẩn tên khi chia sẻ áp cho cả bản dịch', () => { n.transcript = [['spk2', 'Lan will test it.', 0, 1, null, { s: 'Lan will test it.', t: 'Lan sẽ thử.' }]]; n.tr = { on: true, done: true, view: 'tr' }; const html = sharePage(n, { transcript: true, redact: true } as any, {}).join(''); expect(html).toContain('sẽ thử'); expect(html).not.toContain('Lan sẽ'); });
  const find = (q: string) => { const i = $<HTMLInputElement>('#t-find-q')!; i.value = q; findInput(i); }; const count = () => $('.t-find-count')!.textContent; const marks = () => [...document.querySelectorAll('#transcript-list mark')].map(x => x.textContent);
  it('Tìm khi xem Bản dịch: thấy chữ của bản dịch; dòng khớp ở bản gốc hiện thêm bản gốc, dòng khác vẫn là bản dịch', () => {
    n.transcript[0][5].t = 'Chào buổi sáng.'; n.transcript[1][5].t = 'Thứ Sáu ta phát hành.'; view('tr'); openFindBar(n.id); expect(text()[0]).toEqual(['Chào buổi sáng.']);
    find('buoi sang'); expect(count()).toBe('1/1'); expect(marks()).toEqual(['buổi sáng']); expect(text()[0]).toEqual(['Chào buổi sáng.']);
    find('ship'); expect(count()).toBe('1/1'); expect(marks()).toEqual(['ship']); expect(text()).toEqual([['Chào buổi sáng.'], [EN[1], 'Thứ Sáu ta phát hành.'], [EN[2]]]); expect($('[data-value="tr"]')!.getAttribute('aria-pressed')).toBe('true');
  });
  it('Tìm khi xem Song song: đếm cả hai bên, bản gốc trước; khi xem Bản gốc thì không đếm chữ của bản dịch', () => {
    view('both'); openFindBar(n.id); find('good'); expect(count()).toBe('1/2'); expect(marks()).toEqual(['Good', 'Good']); find('vi good'); expect(count()).toBe('1/1'); closeFindBar(); view('orig'); openFindBar(n.id); find('vi good'); expect(count()).toBe('0/0');
  });
  it('chữ của bản gốc hay bản dịch đổi trong lúc thanh tìm đang mở: số chỗ khớp theo chữ mới', () => {
    view('both'); openFindBar(n.id); find('good'); expect(count()).toBe('1/2'); n.transcript[2] = L('spk2', 'Good job.', 10); render(); expect(count()).toBe('1/3'); n.transcript[2] = ['spk2', 'Good job.', 10, 12, null, { s: 'Good job.', t: 'VI good' }]; render(); expect(count()).toBe('1/4');
  });
  /** Dòng đang tô trên màn */
  const lit = () => [...document.querySelectorAll<HTMLElement>('#transcript-list .is-find-cur')].map(x => Number(x.dataset.i));
  const six = () => { n.transcript = Array.from({ length: 6 }, (_, i) => L('spk2', `Lan says ${i}.`, i * 5)); n.tr = { on: true, stopped: true, view: 'tr' }; };
  const tr1 = (i: number, s: string) => { const l = n.transcript[i]; while (l.length < 5) l.push(null); l[5] = { s: l[1], t: s }; };
  const others = () => n.transcript.map((l: any, i: number) => (l[1].startsWith('Mai') ? i : -1)).filter((i: number) => i >= 0);
  it('đang tìm mà các dòng phía trên có bản dịch: dòng đang tô và số thứ tự theo chỗ khớp cũ, Thay sửa đúng dòng đang tô', async () => {
    six(); tr1(0, 'Lan nói 0.'); auto = null; render(); openFindBar(n.id); find('Lan'); ui.tBar.rep = 'Mai'; for (let i = 0; i < 4; i++) findStep(1); expect(lit()).toEqual([3]); expect(count()).toBe('5/7');
    const from = asks.length; click($('[data-action="t-tr-start"]')); await tick(100); asks[from]!.done('Lan nói 1.'); await tick(); asks[from + 1]!.done('Lan nói 2.'); await tick();
    expect(lit()).toEqual([3]); expect(count()).toBe('7/9'); replaceOne(); expect(others()).toEqual([3]);
  });
  it('dịch xong hết thì cách xem đổi sang Bản dịch: vẫn đứng ở dòng đang tô', async () => {
    six(); n.tr = { on: true, view: 'tr' }; auto = null; render(); openFindBar(n.id); find('Lan'); ui.tBar.rep = 'Mai'; findStep(1); findStep(1); expect(lit()).toEqual([2]); const from = asks.length; save(); await tick(1300);
    for (let i = 0; i < 6; i++) { asks[from + i]!.done(`Lan nói ${i}.`); await tick(); } expect(trView(n)).toBe('tr'); expect(count()).toBe('5/12'); expect(lit()).toEqual([2]); replaceOne(); expect(others()).toEqual([2]);
  });
  it('thay một dòng, bỏ qua dòng sau, dòng đã thay được dịch lại: Thay sửa dòng đang tô, không phải dòng vừa bỏ qua', async () => {
    six(); n.transcript.forEach((_: any, i: number) => tr1(i, `Cô ấy nói ${i}.`)); n.tr = { on: true, done: true, view: 'tr' }; auto = null; render(); openFindBar(n.id); find('Lan'); ui.tBar.rep = 'Mai'; replaceOne(); findStep(1); expect(lit()).toEqual([2]);
    const from = asks.length; await tick(1300); asks[from]!.done('Lan tới rồi Lan nói.'); await tick(); expect(lit()).toEqual([2]); expect(count()).toBe('4/7'); replaceOne(); expect(others()).toEqual([0, 2]);
  });
  it('chỗ khớp đang chọn mất: sang chỗ khớp kế tiếp và tô đúng dòng đó', () => { six(); n.tr = { on: true }; render(); openFindBar(n.id); find('Lan'); findStep(1); n.transcript[1][1] = 'Hoa.'; render(); expect(lit()).toEqual([2]); expect(count()).toBe('2/5'); });
  it('Thay chỉ sửa bản gốc: chỗ khớp ở bản dịch thì báo rõ, không đổi chữ nào', () => {
    view('both'); openFindBar(n.id); find('good'); ui.tBar.rep = 'Nice'; const tr = JSON.stringify(n.transcript.map((l: any) => l[5])); findStep(1); replaceOne(); expect(toasts().at(-1)).toContain('This text is in the translation'); expect(n.transcript[0][1]).toBe(EN[0]);
    find('vi good'); replaceAll(); expect(toasts().at(-1)).toContain('This text is in the translation'); expect(JSON.stringify(n.transcript.map((l: any) => l[5]))).toBe(tr); find('good'); replaceOne(); expect(n.transcript[0][1]).toBe('Nice morning.');
  });
  it.each(['orig', 'tr', 'both'])('sửa dòng ở cách xem %s: ô sửa chứa bản gốc', v => { view(v); startEdit(n.id, 0); expect($('[data-tedit]')!.textContent).toBe(EN[0]); });
  it('ghi chú trong thùng rác: đổi được cách xem, không có nút dịch hay menu', () => { n.tr.stopped = true; n.transcript[0][5] = undefined; const box = document.createElement('div'); box.innerHTML = readOnly(transcriptPaneHtml(n)); expect(box.querySelectorAll('[data-action="t-tr-view"]')).toHaveLength(3); expect(box.querySelector('[data-action="t-menu"], [data-action="t-tr-start"]')).toBeNull(); });
  it('trong lúc dịch lại, focus ở nút của dải không mất', async () => { view('tr'); const b = $<HTMLButtonElement>('[data-action="t-tr-view"][data-value="tr"]')!; b.focus(); n.transcript[0][1] = 'Hi all.'; save(); await tick(5000); expect((document.activeElement as HTMLElement).dataset.value).toBe('tr'); });
});

describe('hàm thuần', () => {
  it.each<[string, string[], string, 'vi' | 'en']>([
    ['We ship on Friday.', [], 'en', 'vi'], ['Mình gửi báo giá nhé.', [], 'vi', 'en'], ['来週、ランさんに見積もりを送ります。', [], 'ja', 'vi'], ['APIの件です', [], 'ja', 'vi'], ['Nguyễn Hùng will join us.', ['Nguyễn Hùng'], 'en', 'vi'],
    // Track tiếng Việt mà chép ra tiếng Anh, và ngược lại
    ['The build is broken.', [], 'vi', 'vi'], ['Khách hàng chưa trả lời.', [], 'en', 'en'], ['Demo xong', [], 'vi', 'en'], ['OK deploy', [], 'en', 'vi'],
  ])('%j (tên %j, track %s) → %s', (s, names, track, want) => { expect(targetOf(s, names, track)).toBe(want); });
  it('dòng dài được chia theo câu, không mất chữ nào, mỗi phần vừa giới hạn', () => {
    const en = Array.from({ length: 120 }, (_, i) => `This is sentence number ${i} of the talk.`).join(' '); const p = pieces(en); expect(en.length).toBeGreaterThan(4000); expect(p.join(' ')).toBe(en); expect(Math.max(...p.map(x => x.length))).toBeLessThanOrEqual(480);
    const ja = '来週、見積もりを送ります。'.repeat(80); expect(pieces(ja).join('')).toBe(ja); expect(Math.max(...pieces(ja).map(x => x.length))).toBeLessThanOrEqual(160); expect(pieces('あ'.repeat(1000)).join('')).toHaveLength(1000);
  });
  it('dòng dài: dịch từng phần rồi nối; một phần hỏng thì cả dòng hiện bản gốc', async () => {
    n.transcript = [L('spk2', 'One two three four. '.repeat(60).trim(), 0), L('spk2', 'Bad part here. '.repeat(60).trim(), 5)]; let k = 0; auto = a => (a.text.startsWith('Bad') && k++ > 0 ? '' : vi1(a)); await run(); expect(trs()[0].match(/VI /g).length).toBeGreaterThan(1); expect(trs()[1]).toBe('');
  });
  it.each<[string, string, string[]]>([
    ['Họp vào thứ 6.', 'Họp vào thứ sáu.', ['Friday']], ['Thứ 2 tuần sau', 'Thứ hai tuần sau', ['Monday']], ['Từ thứ 3 tới thứ bảy em bận', 'Từ thứ ba tới thứ bảy em bận', ['Tuesday', 'Saturday']],
    ['tuần thứ 2 của tháng 1', 'tuần thứ 2 của tháng 1', []], ['lần thứ 25', 'lần thứ 25', []], ['Thứ hai, ta cần thêm người.', 'Thứ hai, ta cần thêm người.', []], ['vào thứ 8', 'vào thứ 8', []],
  ])('thứ trong tuần khi dịch sang tiếng Anh: %j → %j, phải có %j', (a, b, days) => { const m = forModel(a, 'en'); expect(m.text).toBe(b); expect(m.days.map(x => x[1])).toEqual(days); expect(forModel(a, 'vi')).toEqual({ text: a, days: [] }); });
  it('bản dịch sai thứ trong tuần thì bị bỏ', () => { const m = forModel('Hẹn gặp vào thứ 2.', 'en'); const a = { text: m.text, names: [], alias: m.days, to: 'en' as const }; expect(cleanAnswer('See you on Tuesday.', a)).toBe(''); expect(cleanAnswer('See you on Monday.', a)).toBe('See you on Monday.'); });
  it.each<[string, [number, number, string][], boolean]>([['Chào cả nhà.', [[0, 2, 'chào cả nhà']], false], ['Chào cả nhà. Ta bắt đầu.', [[0, 1, 'Chào cả nhà.'], [1, 2, 'Ta bắt đầu']], false], ['Chào cả nhà.', [[0, 2, 'Chào anh.']], true], ['Chào.', [[9, 12, 'Khác']], false], ['Chào.', [], false], ['', [[0, 2, 'x']], false]])('%j so với phụ đề %j: khác = %s', (tr, caps, want) => { expect(differsFromCaption(L('spk2', 'x', 0), tr, caps)).toBe(want); });
});
