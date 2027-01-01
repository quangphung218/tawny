import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia } from './helpers/media';
import { setMeetChoice } from '../../src/config/detect';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { det, detectDismissed, meet, syncMeetingWatch } from '../../src/detect';
import { comp, trayCompanion } from '../../src/detect/companion';
import type { MeetingWatchEvent, PopupAction, PopupView } from '../../src/platform/bridge';
import { recStart, recStop } from '../../src/recording/capture';
import { listMics } from '../../src/recording/devices';
import { marksHtml, transcriptPaneHtml } from '../../src/screens/editor';

/* #398: đang ghi cuộc họp A mà cuộc họp B bắt đầu. Bảng dưới là luật hỏi hay không hỏi: app nào bật và tắt micro, giờ của A và B trong
   lịch, người dùng đã trả lời gì. Bộ theo dõi micro giả và đồng hồ giả, như meeting-end.test.ts. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) }));

const Z = 'Zoom'; const C = 'Google Chrome'; const SEC = 1000; const MIN = 60_000;
let view: PopupView | null = null; let cards: PopupView[] = []; let act: (a: PopupAction) => void = () => {}; let push: (ev: MeetingWatchEvent) => void = () => {};
const mic = (...apps: string[]) => push({ status: 'watching', apps });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const end = () => (view?.kind === 'bar' ? view.end : ''); const next = () => (view?.kind === 'bar' && view.end ? view.next || '' : '');
/** 'không', 'hỏi', hay 'hỏi: <tên B>' */
const asked = () => (!end() ? 'không' : next() ? `hỏi: ${next()}` : 'hỏi');
const cal = (id: string, start: string, stop: string, meetApp?: string) => { const n: any = { ...blankNote(`Họp ${id.toUpperCase()}`), id, start, end: stop, calendar: true, ...(meetApp ? { meetApp } : {}) }; state.notes.push(n); return n; };
const note = (id: string): any => state.notes.find(n => n.id === id);
/** hh:mm:ss của ngày trong freezeTime */
const at = (t: string) => { const d = new Date(); const [h, m, s = 0] = t.split(':').map(Number); d.setHours(h, m, s, 0); vi.setSystemTime(d); };
async function recordA() { void recStart('a', { quick: true, confirmed: true }); await wait(100); expect(rec.noteId).toBe('a'); }

beforeEach(async () => {
  freezeTime(true); mem.clear(); db.clear(); mountApp(); replaceState(fresh()); state.notes.length = 0; cards = []; view = null;
  Object.assign(state.settings, { onboarded: true, autoEnhance: false, calendars: { macos: true } }); privCfg().persistAsked = true;
  Object.assign(recCfg(), { countdown: false, precheck: false, source: 'mic', silenceMin: 0 });
  Object.assign(comp, { front: true, hidden: '', app: { id: '', name: '' }, after: null, last: null });
  Object.assign(det, { card: null, seen: new Set(), auto: new Set(), loose: new Set(), calAt: new Map(), skip: new Map(), next: null, run: null, kept: '', endTimer: null, popup: false, hold: false, end: '' });
  Object.assign(meet, { on: false, status: 'off', apps: new Set(), left: new Map() });
  installMedia({ default: 0.05 }); await listMics();
  (window as any).tawny = { platform: 'darwin', popup: { show: (v: PopupView) => { view = v; if (v.kind === 'card') cards.push(v); }, hide: () => { view = null; }, live() {}, lines() {}, notify() {}, openMain: vi.fn(), onAction: (cb: typeof act) => { act = cb; } }, meetingDetect: { watch: vi.fn(async (on: boolean, cb?: typeof push) => { if (on && cb) push = cb; return { status: on ? 'watching' : 'off', apps: [] }; }) } };
  syncMeetingWatch(); await wait(0);
});
afterEach(async () => { if (rec.active) { recStop('user', { silentReview: true }); await wait(10); } delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

/** A trong lịch 14:00–14:30 (link Zoom), B 14:30–15:00 (link Google Meet), trừ khi dòng ghi khác. now: lúc bắt đầu ghi A */
interface Row { name: string; now: string; a?: [string, string]; b?: [string, string, string?] | null; run: () => Promise<void>; want: string; mark?: boolean }
const TABLE: Row[] = [
  { name: 'ca 1: vào B bằng trình duyệt, 4 giây cả hai app, rồi rời Zoom', now: '14:30:05', run: async () => { mic(Z, C); await wait(4 * SEC); mic(C); await wait(3 * SEC); }, want: 'hỏi: Họp B', mark: true },
  { name: 'ca 2: Zoom nhả micro 1,5 giây rồi bật lại, link của B là app khác', now: '14:30:05', run: async () => { mic(); await wait(1500); mic(Z); await wait(100); }, want: 'hỏi: Họp B', mark: true },
  { name: 'ca 2, B không có link', now: '14:30:05', b: ['14:30', '15:00'], run: async () => { mic(); await wait(1500); mic(Z); await wait(100); }, want: 'hỏi: Họp B', mark: true },
  { name: 'ca 2, sau câu hỏi: nhả 5 giây rồi bật lại thì câu hỏi ở lại và có thêm tên B', now: '14:30:05', run: async () => { mic(); await wait(5 * SEC); expect(asked()).toBe('hỏi'); mic(Z); await wait(100); }, want: 'hỏi: Họp B', mark: true },
  { name: 'ca 3: app gọi khác giữ micro từ trước, Zoom tắt', now: '14:20', b: null, run: async () => { mic(Z); await wait(MIN); mic('Slack'); await wait(3 * SEC); }, want: 'hỏi' },
  { name: 'trình duyệt giữ micro, mở từ trước khi ghi; Zoom tắt khi B đã tới giờ', now: '14:25', run: async () => { at('14:31'); mic(C); await wait(3 * SEC); }, want: 'hỏi: Họp B', mark: true },
  { name: 'giờ máy bị chỉnh lùi ngay khi Zoom tắt', now: '14:20', b: null, run: async () => { mic(); at('14:10'); await wait(3 * SEC); }, want: 'hỏi' },
  { name: 'giờ máy bị chỉnh lùi 20 giây khi vừa vào B', now: '14:31', run: async () => { mic(Z, C); at('14:30:40'); await wait(6 * SEC); }, want: 'hỏi: Họp B', mark: true },
  { name: 'rời Zoom và vào B cùng lúc', now: '14:30:05', run: async () => { mic(C); await wait(3 * SEC); }, want: 'hỏi: Họp B', mark: true },
  { name: 'vào B mà quên rời Zoom', now: '14:30:05', run: async () => { mic(Z, C); await wait(6 * SEC); }, want: 'hỏi: Họp B', mark: true },
  { name: 'rời Zoom rồi vào lại lúc 14:28, B tới giờ sau đó', now: '14:20', run: async () => { at('14:28'); mic(); await wait(1500); mic(Z); await wait(20 * SEC); expect(asked()).toBe('không'); await wait(MIN + 40 * SEC); }, want: 'hỏi: Họp B', mark: true },
  { name: 'ghi A muộn khi B đã bắt đầu, rồi vào B', now: '14:32', run: async () => { mic(); await wait(1500); mic(Z); await wait(100); }, want: 'hỏi: Họp B', mark: true },
  { name: 'ghi chú tạo tay, ghi từ 20 phút trước B, vào B cùng app', now: '14:10', run: async () => { note('a').calendar = false; at('14:31'); mic(); await wait(1500); mic(Z); await wait(100); }, want: 'hỏi: Họp B', mark: true },
  { name: 'A không có trong lịch, B tới giờ trong lúc ghi', now: '14:20', a: undefined, run: async () => { note('a').calendar = false; at('14:31'); mic(Z, C); await wait(4 * SEC); mic(C); await wait(3 * SEC); }, want: 'hỏi: Họp B', mark: true },

  { name: 'rớt mạng 3 giây, không có cuộc họp khác', now: '14:30:05', b: null, run: async () => { mic(); await wait(2900); mic(Z); await wait(MIN); }, want: 'không' },
  { name: 'rớt mạng giữa A, B còn 15 phút mới tới giờ, rồi A quá giờ', now: '14:10', run: async () => { at('14:15'); mic(); await wait(2 * SEC); mic(Z); await wait(20 * MIN); }, want: 'không' },
  { name: 'A quá giờ, B tới giờ mà người dùng không vào', now: '14:10', run: async () => { await wait(24 * MIN); }, want: 'không' },
  { name: 'A quá giờ, B chưa bắt đầu, rớt mạng', now: '14:20', b: ['14:45', '15:00'], run: async () => { at('14:33'); mic(); await wait(2 * SEC); mic(Z); await wait(MIN); }, want: 'không' },
  { name: 'ghé app thứ hai 5 giây, A vẫn ở Zoom', now: '14:30:05', run: async () => { mic(Z, C); await wait(5 * SEC); mic(Z); await wait(MIN); }, want: 'không' },
  { name: 'ghé app thứ hai lâu, lịch không có cuộc họp nào khớp', now: '14:10', b: null, run: async () => { mic(Z, C); await wait(5 * MIN); mic(Z); await wait(MIN); }, want: 'không' },
  { name: 'app thứ hai mở từ trước khi ghi, B tới giờ mà không ai vào', now: '14:22', run: async () => { await wait(12 * MIN); }, want: 'không' },
  { name: 'A và B trùng giờ, người dùng chọn ghi A, rớt mạng', now: '14:10', b: ['14:00', '14:40'], run: async () => { mic(); await wait(1500); mic(Z); await wait(MIN); }, want: 'không' },
  { name: 'B chồng giờ A, rớt mạng trước giờ B, rồi A hết giờ', now: '14:00', a: ['13:30', '14:15'], b: ['14:10', '14:40', 'Google Meet'], run: async () => { at('14:07'); mic(); await wait(1500); mic(Z); await wait(10 * MIN); }, want: 'không' },
  { name: 'ghi chú tạo tay 3 phút trước giờ B là bản ghi của chính B, rớt mạng', now: '14:27', run: async () => { note('a').calendar = false; at('14:33'); mic(); await wait(1500); mic(Z); await wait(MIN); }, want: 'không' },
  { name: 'bộ theo dõi micro lỗi rồi chạy lại', now: '14:30:05', run: async () => { push({ status: 'error', apps: [] }); await wait(4 * SEC); mic(Z); await wait(MIN); }, want: 'không' },
];
describe('bảng tình huống: đang ghi A', () => {
  for (const r of TABLE) it(`${r.want.startsWith('hỏi') ? 'hỏi' : 'không hỏi'}: ${r.name}`, async () => {
    at(r.now); cal('a', ...(r.a ?? ['14:00', '14:30'] as [string, string]), Z); const b = r.b === undefined ? ['14:30', '15:00', 'Google Meet'] as const : r.b; if (b) cal('b', b[0], b[1], b[2]);
    mic(...(r.name.includes('app gọi khác') ? [Z, 'Slack'] : r.name.includes('mở từ trước') ? [Z, C] : [Z])); comp.app = { id: 'a', name: Z };
    await recordA(); await r.run();
    expect(asked()).toBe(r.want); expect(rec.noteId).toBe('a');
    expect((note('a').marks || []).map((m: any) => m.next)).toEqual(r.mark ? ['b'] : []);
  });
});

describe('trả lời câu hỏi có tên B', () => {
  /** Ghi A 14:30:05, 20 giây sau vào B bằng Chrome, 4 giây sau rời Zoom */
  async function toB() { at('14:30:05'); cal('a', '14:00', '14:30', Z); cal('b', '14:30', '15:00', 'Google Meet'); mic(Z); comp.app = { id: 'a', name: Z }; await recordA(); await wait(20 * SEC); mic(Z, C); await wait(4 * SEC); mic(C); await wait(3 * SEC); expect(asked()).toBe('hỏi: Họp B'); }

  for (const auto of [false, true]) it(`Dừng và ghi B: hai ghi chú, không hỏi thêm, không mở hộp nào (tự tóm tắt ${auto ? 'bật' : 'tắt'})`, async () => {
    await toB(); state.settings.autoEnhance = auto; expect(trayCompanion()).toMatchObject({ ask: 'end', next: 'Họp B' }); cards = [];
    act('switch'); await wait(2 * SEC);
    expect([rec.active, rec.noteId]).toEqual([true, 'b']); expect(note('a').audio).toBeTruthy(); expect(cards).toEqual([]); expect(asked()).toBe('không');
    expect(document.querySelector('#review-save, .modal [data-action="review-save"]')).toBeNull();
    recStop('user', { silentReview: true }); await wait(50); expect(note('b').audio).toBeTruthy(); expect(note('b').audio.id).not.toBe(note('a').audio.id);
  });
  it('Dừng ghi: A dừng, B được hỏi bằng thẻ', async () => { await toB(); act('stop'); await wait(3 * SEC); expect(rec.active).toBe(false); expect(cards.at(-1)).toMatchObject({ title: 'Họp B' }); });
  for (const choice of ['ask', 'always'] as const) it(`Dừng ghi ở ca 2 (cùng app Zoom, link của B là Google Meet; Zoom đặt ${choice}): vẫn là cuộc họp B`, async () => {
    at('14:30:05'); cal('a', '14:00', '14:30', Z); cal('b', '14:30', '15:00', 'Google Meet'); mic(Z); comp.app = { id: 'a', name: Z }; await recordA(); setMeetChoice(Z, choice);
    mic(); await wait(1500); mic(Z); await wait(100); expect(asked()).toBe('hỏi: Họp B'); cards = []; det.seen.add('b'); state.settings.autoEnhance = true; recStop('user'); await wait(3 * SEC);
    if (choice === 'ask') { expect(cards.at(-1)).toMatchObject({ app: 'Zoom', title: 'Họp B' }); act('rec'); await wait(SEC); } expect(rec.noteId).toBe('b');
  });
  it('không trả lời: A có mốc giờ B bắt đầu, hiện tên B; vẫn ghi', async () => {
    await toB(); await wait(MIN); expect(rec.noteId).toBe('a'); expect(note('a').marks).toEqual([{ t: 20, label: '“Họp B” may start here', next: 'b' }]);
    recStop('user', { silentReview: true }); await wait(50); expect(note('a').marks).toHaveLength(1); for (const html of [marksHtml(note('a')), transcriptPaneHtml(note('a'))]) { expect(html).toContain('00:20'); expect(html).toContain('“Họp B” may start here'); }
  });
  it('Ghi tiếp: không hỏi lại tới hết A, bỏ mốc giờ; A kết thúc thật thì hỏi', async () => {
    at('14:30:05'); cal('a', '14:00', '14:30', Z); cal('b', '14:30', '15:00', 'Google Meet'); mic(Z); comp.app = { id: 'a', name: Z }; await recordA();
    mic(Z, C); await wait(6 * SEC); expect(asked()).toBe('hỏi: Họp B'); act('keep'); expect(asked()).toBe('không'); expect(note('a').marks).toEqual([]);
    await wait(MIN); mic(Z); await wait(MIN); mic(Z, C); await wait(MIN); mic(); await wait(1500); mic(Z); await wait(MIN); expect(asked()).toBe('không'); expect(note('a').marks).toEqual([]);
    mic(); await wait(3 * SEC); expect(asked()).toBe('hỏi');
  });
  it('ghé B rồi về A, vài phút sau vào B thật: mốc giờ là lần vào thật', async () => {
    at('14:30:05'); cal('a', '14:00', '14:30', Z); cal('b', '14:30', '15:00', 'Google Meet'); mic(Z); comp.app = { id: 'a', name: Z }; await recordA();
    mic(Z, C); await wait(7 * SEC); expect(asked()).toBe('hỏi: Họp B'); mic(Z); await wait(4 * MIN); expect(asked()).toBe('không'); const t = rec.seconds;
    mic(Z, C); await wait(7 * SEC); expect(asked()).toBe('hỏi: Họp B'); await wait(MIN); expect(note('a').marks).toEqual([{ t, label: '“Họp B” may start here', next: 'b' }]);
  });
  // Họp trực tiếp ghi bằng ghi chú tạo tay: lúc ghi không app họp nào giữ micro
  for (const [name, from, join, want] of [['vào B lúc B đã bắt đầu', '14:00', '14:30:10', 'hỏi: Họp B'], ['vào B sớm 3 phút', '14:00', '14:27', 'hỏi: Họp B'], ['ghi ngay trước giờ B là ghi chính B', '14:25', '14:30:10', 'không'], ['app không có cuộc họp nào trong lịch', '13:00', '13:30', 'không']] as const) it(`ghi chú tạo tay, chưa có app họp: ${name}`, async () => {
    at(from); cal('a', from, '15:00').calendar = false; cal('b', '14:30', '15:00', Z); mic(); await recordA(); at(join); mic(Z); await wait(4 * MIN);
    expect(asked()).toBe(want); expect((note('a').marks || []).map((m: any) => m.next)).toEqual(want === 'không' ? [] : ['b']);
  });
  it('app thứ hai tắt micro khi chưa trả lời, vẫn ở Zoom: câu hỏi tự mất', async () => {
    at('14:30:05'); cal('a', '14:00', '14:30', Z); cal('b', '14:30', '15:00', 'Google Meet'); mic(Z); comp.app = { id: 'a', name: Z }; await recordA();
    mic(Z, C); await wait(6 * SEC); expect(asked()).toBe('hỏi: Họp B'); mic(Z); await wait(100); expect(asked()).toBe('không'); expect(det.next).toBeNull();
  });
  it('Ghi tiếp khi ở cả hai app, rồi rời Zoom: B thuộc bản ghi này nên không hỏi; rời nốt B thì hỏi', async () => {
    at('14:30:05'); cal('a', '14:00', '14:30', Z); cal('b', '14:30', '15:00', 'Google Meet'); mic(Z); comp.app = { id: 'a', name: Z }; await recordA();
    mic(Z, C); await wait(6 * SEC); act('keep'); mic(C); await wait(MIN); expect(asked()).toBe('không'); mic(); await wait(3 * SEC); expect(asked()).toBe('hỏi');
  });
  it('rời cả B: câu hỏi ở lại, không mời ghi B nữa', async () => { await toB(); mic(); await wait(4 * SEC); expect(asked()).toBe('hỏi'); });
  it('B đã Bỏ qua, hay app của B đặt Không ghi: không mời ghi B', async () => {
    at('14:30:05'); cal('a', '14:00', '14:30', Z); cal('b', '14:30', '15:00', 'Google Meet'); detectDismissed().ids.push('b'); mic(Z); comp.app = { id: 'a', name: Z }; await recordA();
    mic(Z, C); await wait(MIN); expect(asked()).toBe('không'); mic(C); await wait(3 * SEC); expect(asked()).toBe('hỏi'); act('keep');
    detectDismissed().ids.length = 0; setMeetChoice(C, 'never'); mic(Z); mic(Z, C); await wait(MIN); expect(asked()).toBe('không');
  });
});
