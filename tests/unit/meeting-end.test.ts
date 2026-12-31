import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { detectCfg, setMeetChoice } from '../../src/config/detect';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { det, detectCheck, END_ASK_MS, meet, shortApp, syncMeetingWatch } from '../../src/detect';
import { comp } from '../../src/detect/companion';
import type { MeetingWatchEvent, PopupAction, PopupView } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { media, recStop, recTogglePause, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';

/* #288: đang ghi mà app họp nhả micro thì chờ 3 giây rồi hỏi trên thanh ghi gọn, không tự dừng.
   Bộ theo dõi micro giả (window.tawny.meetingDetect) và đồng hồ giả. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) }));

const CHROME = 'Google Chrome';
let view: PopupView | null = null; let act: (a: PopupAction) => void = () => {};
/** App họp đang được hỏi đã kết thúc trên thanh ghi gọn; '' khi không hỏi hay không có thanh */
const asking = () => (view?.kind === 'bar' ? view.end : '');
let push: (ev: MeetingWatchEvent) => void = () => {};
/** Main báo danh sách app họp đang dùng micro */
const mic = (...apps: string[]) => push({ status: 'watching', apps });

async function startRec() {
  const n: any = blankNote('Họp thử'); state.notes.unshift(n);
  await startCapture(n, (await getMic()) as unknown as FakeStream);
  return n;
}

beforeEach(async () => {
  freezeTime(true); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
  Object.assign(proc, { noteId: null, stage: '', detail: '' });
  if (comp.timer) clearInterval(comp.timer);
  Object.assign(comp, { front: true, hidden: '', on: false, app: { id: '', name: '' }, after: null, last: null, timer: null });
  Object.assign(det, { card: null, seen: new Set(), auto: new Set(), loose: new Set(), calAt: new Map(), skip: new Map(), next: null, endTimer: null, popup: false, hold: false, end: '' });
  Object.assign(meet, { on: false, status: 'off', apps: new Set(), left: new Map() }); view = null;
  installMedia({ 'default': 0.05 });
  await listMics();
  (window as any).tawny = { platform: 'darwin', popup: { show: (v: PopupView) => { view = v; }, hide: () => { view = null; }, live() {}, lines() {}, notify() {}, openMain() {}, onAction: (cb: typeof act) => { act = cb; } }, meetingDetect: { watch: vi.fn(async (on: boolean, cb?: (ev: MeetingWatchEvent) => void) => { if (on && cb) push = cb; return { status: on ? 'watching' : 'off', apps: [] }; }) } };
  syncMeetingWatch(); await Promise.resolve(); await Promise.resolve();
});
afterEach(async () => {
  if (rec.active) { recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
  delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers();
});

describe('app họp nhả micro khi đang ghi', () => {
  it('sau 3 giây thanh ghi gọn hỏi, bản ghi vẫn chạy; Dừng ghi thì dừng', async () => {
    mic(CHROME); const n = await startRec(); await vi.advanceTimersByTimeAsync(5000);
    mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS - 100);
    expect(asking()).toBe('');
    await vi.advanceTimersByTimeAsync(100);
    expect(asking()).toBe(CHROME); expect(rec.active).toBe(true);
    act('stop'); await vi.advanceTimersByTimeAsync(10);
    expect(rec.active).toBe(false); expect(n.audio).toBeTruthy(); expect(asking()).toBe('');
  });

  it('dừng ghi rồi ghi ghi chú khác trong 3 giây chờ, hay khi đang hỏi: bản ghi mới không bị hỏi', async () => {
    for (const wait of [1000, END_ASK_MS + 100]) {
      mic(CHROME); await startRec(); await vi.advanceTimersByTimeAsync(1000);
      mic(); await vi.advanceTimersByTimeAsync(wait);
      recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
      await startRec(); await vi.advanceTimersByTimeAsync(END_ASK_MS + 500);
      expect(rec.active).toBe(true); expect(det.end, `chờ ${wait}`).toBe(''); expect(asking()).toBe('');
      recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    }
  });

  it('Ghi tiếp: bỏ câu hỏi, vẫn ghi; app nhả micro lần sau thì hỏi lại', async () => {
    await startRec(); mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
    expect(asking()).toBe('Zoom');
    act('keep'); await vi.advanceTimersByTimeAsync(10_000);
    expect([asking(), rec.active]).toEqual(['', true]);
    mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
    expect(asking()).toBe('Zoom');
  });

  it('app lấy lại micro trước 3 giây thì không hỏi; sau khi đã hỏi thì câu hỏi tự mất', async () => {
    await startRec();
    mic('Microsoft Teams'); mic(); await vi.advanceTimersByTimeAsync(2000);
    mic('Microsoft Teams'); await vi.advanceTimersByTimeAsync(60_000);
    expect(asking()).toBe('');
    mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS); expect(asking()).toBe('Microsoft Teams');
    mic('Microsoft Teams'); expect([asking(), rec.active]).toEqual(['', true]);
  });

  it('không ai trả lời: bản ghi tự dừng theo mốc im lặng trong Cài đặt', async () => {
    recCfg().silenceMin = 2; await startRec();
    mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS + 60_000);
    expect([asking(), rec.active]).toEqual(['Zoom', true]);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect([rec.active, asking()]).toEqual([false, '']);
  });

  it('không ai trả lời và tắt tự dừng khi im lặng: vẫn ghi', async () => {
    recCfg().silenceMin = 0; await startRec();
    mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect([asking(), rec.active]).toEqual(['Zoom', true]);
  });

  // Câu hỏi luôn ở cửa sổ nổi, kể cả khi thẻ hỏi ghi tắt hay cửa sổ chính đang ở trước; ở trước thì trả lời xong là ẩn
  for (const front of [true, false]) for (const popup of [true, false]) {
    it(`cửa sổ chính ${front ? 'ở trước' : 'ẩn sau app khác'}, thẻ nổi ${popup ? 'bật' : 'tắt'}: hỏi trên cửa sổ nổi`, async () => {
      detectCfg().popup = popup; comp.front = front; await startRec();
      mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
      expect(asking()).toBe('Zoom');
      act('keep'); expect(view?.kind).toBe(front ? undefined : 'bar');
    });
  }

  it('người dùng đã ẩn cửa sổ nổi: câu hỏi vẫn hiện; ẩn lúc đang hỏi là ghi tiếp', async () => {
    comp.front = false; await startRec(); act('hide'); expect(view).toBeNull();
    mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS); expect(asking()).toBe('Zoom');
    act('hide'); expect([view, rec.active, det.end]).toEqual([null, true, '']);
  });

  it('tự bấm Dừng ghi trong lúc chờ: không hỏi nhầm ở bản ghi mới', async () => {
    await startRec(); mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(1000);
    recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    await startRec(); await vi.advanceTimersByTimeAsync(60_000);
    expect([asking(), rec.active]).toEqual(['', true]);
  });

  it('còn app họp khác giữ micro thì chưa hỏi', async () => {
    await startRec(); mic('Zoom', CHROME); mic(CHROME); await vi.advanceTimersByTimeAsync(60_000);
    expect(asking()).toBe('');
    mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS); expect(asking()).toBe(CHROME);
  });

  it('đang tạm dừng ghi vẫn hỏi', async () => {
    await startRec(); recTogglePause(); mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
    expect(asking()).toBe('Zoom');
  });

  it('app đặt Không ghi: không hỏi, và đang giữ micro cũng không chặn câu hỏi cho app khác', async () => {
    await startRec(); setMeetChoice('Zoom', 'never');
    mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(60_000); expect(asking()).toBe('');
    mic('Zoom', CHROME); mic('Zoom'); await vi.advanceTimersByTimeAsync(END_ASK_MS); expect(asking()).toBe(CHROME);
  });

  it('tắt Hỏi khi có cuộc họp, cả trong lúc chờ: không hỏi', async () => {
    await startRec(); mic('Zoom'); mic(); detectCfg().on = false; syncMeetingWatch();
    await vi.advanceTimersByTimeAsync(60_000);
    expect([asking(), rec.active]).toEqual(['', true]);
  });

  it('trình duyệt đang ghi cuộc họp có link Meet: câu hỏi ghi Google Meet', async () => {
    const n = await startRec(); n.meetApp = 'Google Meet';
    mic(CHROME); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
    expect(asking()).toBe('Google Meet');
  });
});

describe('hai cuộc họp liền nhau, chưa trả lời câu hỏi kết thúc', () => {
  const MIN = 60_000; let shownCards: any[] = [];
  const cal = (id: string, start: string, end: string) => { const n: any = { ...blankNote('Họp ' + id), id, start, end, calendar: true }; state.notes.push(n); return n; };
  /** A đang ghi, người dùng rời A và không trả lời; sau `gap` ms app bật micro lại */
  async function leaveAndJoin(gap: number, choice: 'ask' | 'always', withB = true) {
    // fresh() có sẵn cuộc họp mẫu trong lịch hôm nay
    state.notes.length = 0; freezeTime(true); state.settings.calendars = { macos: true }; recCfg().precheck = false; recCfg().source = 'mic'; recCfg().silenceMin = 0; shownCards = [];
    const show = (window as any).tawny.popup.show; (window as any).tawny.popup.show = (v: PopupView) => { if (v.kind === 'card') shownCards.push(v); show(v); };
    setMeetChoice('Zoom', choice);
    const a = cal('a', '13:42', '13:50'); const b = withB ? cal('b', '13:52', '14:30') : null;
    mic('Zoom'); if (choice === 'ask') act('rec'); await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(rec.noteId).toBe('a');
    mic(); await vi.advanceTimersByTimeAsync(gap); expect(asking()).toBe('Zoom');
    mic('Zoom'); await vi.advanceTimersByTimeAsync(5000); shownCards = [];
    return { a, b };
  }

  for (const choice of ['ask', 'always'] as const) it(`${choice}: vào cuộc họp B thì câu hỏi ở lại; Dừng ghi thì B được ${choice === 'ask' ? 'hỏi' : 'tự ghi'}, A có bản ghi riêng`, async () => {
    const { a } = await leaveAndJoin(3 * MIN, choice);
    expect(asking()).toBe('Zoom'); expect(rec.noteId).toBe('a');
    state.settings.autoEnhance = true; act('stop'); await vi.advanceTimersByTimeAsync(3000);
    expect(a.audio).toBeTruthy();
    if (choice === 'ask') { expect(rec.active).toBe(false); expect(shownCards).toMatchObject([{ title: 'Họp b' }]); }
    else { expect(shownCards).toEqual([]); expect(rec.active).toBe(true); expect(rec.noteId).toBe('b'); }
  });

  it('B không có trong lịch: dừng A thì có thẻ cho cuộc gọi mới, không mang tên A', async () => {
    await leaveAndJoin(3 * MIN, 'ask', false); act('stop'); await vi.advanceTimersByTimeAsync(3000);
    expect(shownCards).toMatchObject([{ app: 'Zoom', title: '' }]);
  });

  it('vào B trong vòng 2 phút: lịch cho ra ghi chú khác nên câu hỏi vẫn ở lại', async () => {
    await leaveAndJoin(MIN, 'ask'); expect(asking()).toBe('Zoom');
    act('stop'); await vi.advanceTimersByTimeAsync(3000); expect(shownCards).toMatchObject([{ title: 'Họp b' }]);
  });

  it('quay lại chính cuộc họp A trong 2 phút: câu hỏi mất, dừng ghi xong không hỏi thêm', async () => {
    await leaveAndJoin(MIN, 'ask', false); expect(asking()).toBe(''); expect(rec.active).toBe(true);
    act('stop'); await vi.advanceTimersByTimeAsync(3000); expect(shownCards).toEqual([]);
  });

  it('Ghi tiếp: người dùng muốn ghi chung, dừng A thì không hỏi nữa', async () => {
    await leaveAndJoin(3 * MIN, 'ask', false); act('keep'); expect(asking()).toBe(''); expect(rec.active).toBe(true);
    act('stop'); await vi.advanceTimersByTimeAsync(3000); expect(shownCards).toEqual([]);
  });

  /** Ghi A, rời A lúc `left` phút sau khi vào, bấm Ghi tiếp khi chưa vào cuộc họp nào, `gap` phút sau app bật micro lại */
  async function keepThenJoin(choice: 'ask' | 'always', gap: number, bStart: string) {
    state.notes.length = 0; freezeTime(true); state.settings.calendars = { macos: true }; recCfg().precheck = false; recCfg().source = 'mic'; recCfg().silenceMin = 0; shownCards = [];
    const show = (window as any).tawny.popup.show; (window as any).tawny.popup.show = (v: PopupView) => { if (v.kind === 'card') shownCards.push(v); show(v); };
    setMeetChoice('Zoom', choice); cal('a', '13:42', '13:50'); cal('b', bStart, '14:30');
    mic('Zoom'); if (choice === 'ask') act('rec'); await vi.advanceTimersByTimeAsync(2 * MIN);
    mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS + 100); expect(asking()).toBe('Zoom'); act('keep'); expect(asking()).toBe('');
    await vi.advanceTimersByTimeAsync(gap * MIN); mic('Zoom'); await vi.advanceTimersByTimeAsync(5000); shownCards = [];
  }

  for (const choice of ['ask', 'always'] as const) it(`${choice}: Ghi tiếp rồi mới vào B: hỏi lại; Dừng ghi thì B được ${choice === 'ask' ? 'hỏi' : 'tự ghi'}`, async () => {
    await keepThenJoin(choice, 6, '13:53');
    expect([asking(), rec.active, rec.noteId]).toEqual(['Zoom', true, 'a']);
    state.settings.autoEnhance = true; act('stop'); await vi.advanceTimersByTimeAsync(3000);
    if (choice === 'ask') expect(shownCards).toMatchObject([{ title: 'Họp b' }]); else expect(rec.noteId).toBe('b');
  });

  it('Ghi tiếp rồi quay lại chính A: không hỏi lại', async () => {
    await keepThenJoin('ask', 2.2, '14:20'); expect([asking(), rec.active]).toEqual(['', true]);
    mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS + 100); expect(asking()).toBe('Zoom');
  });

  it('Ghi tiếp khi đã ở trong B: không hỏi lại dù app nhả rồi bật micro', async () => {
    await leaveAndJoin(3 * MIN, 'ask'); act('keep'); mic(); await vi.advanceTimersByTimeAsync(1000); mic('Zoom'); await vi.advanceTimersByTimeAsync(5000);
    expect([asking(), rec.active]).toEqual(['', true]);
  });

  it('rớt mạng cuối cuộc họp A, vào lại trong 2 phút, B gần giờ hơn nhưng chưa bắt đầu: câu hỏi tự mất', async () => {
    state.notes.length = 0; freezeTime(true); recCfg().precheck = false; recCfg().source = 'mic'; recCfg().silenceMin = 0;
    cal('a', '13:30', '14:00'); mic('Zoom'); act('rec'); await vi.advanceTimersByTimeAsync(7 * MIN); expect(rec.noteId).toBe('a');
    cal('b', '13:58', '14:30');
    mic(); await vi.advanceTimersByTimeAsync(20_000); expect(asking()).toBe('Zoom');
    mic('Zoom'); await vi.advanceTimersByTimeAsync(100); expect(asking()).toBe('');
  });

  it('rời luôn B trước khi dừng: dừng A thì không hỏi', async () => {
    await leaveAndJoin(3 * MIN, 'ask', false); mic(); await vi.advanceTimersByTimeAsync(100);
    act('stop'); await vi.advanceTimersByTimeAsync(3000); expect(shownCards).toEqual([]);
  });

  it('rời B rồi vào lại B trong 2 phút: câu hỏi vẫn ở lại, dừng A thì hỏi cho B', async () => {
    await leaveAndJoin(3 * MIN, 'ask', false); mic(); await vi.advanceTimersByTimeAsync(MIN); mic('Zoom'); await vi.advanceTimersByTimeAsync(100);
    expect(asking()).toBe('Zoom');
    act('stop'); await vi.advanceTimersByTimeAsync(3000); expect(shownCards).toHaveLength(1);
  });

  it('bản ghi A đang lưu thì chờ; lưu hỏng vẫn không hỏi lại cho A', async () => {
    await leaveAndJoin(3 * MIN, 'ask', false); vi.setSystemTime(new Date('2026-10-02T13:49:00'));
    let fail!: () => void; const { AudioDB } = await import('../../src/data/audio-db');
    const put = vi.spyOn(AudioDB, 'putDurable').mockImplementation(() => new Promise((_r, no) => { fail = () => no(new Error('đầy')); }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    act('stop'); await vi.advanceTimersByTimeAsync(100); detectCheck(); await vi.advanceTimersByTimeAsync(3000); expect(shownCards).toEqual([]);
    fail(); await vi.advanceTimersByTimeAsync(3000); put.mockRestore();
    expect(shownCards).toMatchObject([{ app: 'Zoom', title: '' }]);
  });

  it('ghi từ Trang chủ rồi mới vào họp, tự dừng khi còn trong họp: không hỏi ghi lại', async () => {
    state.notes.length = 0; await startRec(); shownCards = [];
    const show = (window as any).tawny.popup.show; (window as any).tawny.popup.show = (v: PopupView) => { if (v.kind === 'card') shownCards.push(v); show(v); };
    mic('Zoom'); await vi.advanceTimersByTimeAsync(5000); recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(3000);
    expect(shownCards).toEqual([]);
  });
});

it('shortApp bỏ tên hãng', () => {
  expect(['Google Chrome', 'Microsoft Teams', 'Zoom'].map(shortApp)).toEqual(['Chrome', 'Teams', 'Zoom']);
});
