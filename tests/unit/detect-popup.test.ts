import { freezeTime, mem, modalTitle, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type MediaEnv } from './helpers/media';
import { CALENDAR_CHOICE, detectCfg, meetChoice, setMeetChoice } from '../../src/config/detect';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import type { MeetChoice } from '../../src/data/types';
import { fresh } from '../../src/data/store';
import type { PopupAction, PopupLive, PopupNotice, PopupView } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { media, PENDING_KEY, recStop } from '../../src/recording/capture';
import { listMics } from '../../src/recording/devices';
import { calendarChanged, det, detectCheck, initDetect, meet, onMicApps, REJOIN_MS } from '../../src/detect';
import { onClick } from '../../src/events/click';
import { onChange } from '../../src/events/forms';
import { closeModal, openModal } from '../../src/overlays/modal';
import { render } from '../../src/router';

/* #288, bản desktop: thẻ nổi khi vào họp, ghi ngay từ thẻ, thanh ghi gọn, lựa chọn theo app, thông báo macOS.
   window.tawny.popup giả thay cho electron/meeting-popup.ts; micro và MediaRecorder giả. Giờ đứng ở 13:45. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) }));

const CHROME = 'Google Chrome';
const $ = (s: string) => document.querySelector<HTMLElement>(s);
let shown: PopupView[] = []; let notices: PopupNotice[] = []; let lives: PopupLive[] = [];
let hide = vi.fn(); let openMain = vi.fn(); let act: (a: PopupAction) => void = () => {};
let env: MediaEnv;
const cards = () => shown.filter(v => v.kind === 'card');
const bars = () => shown.filter(v => v.kind === 'bar');
const tick = (ms = 20) => vi.advanceTimersByTimeAsync(ms);
/** Bắt đầu ghi: nghe thử micro khoảng 0,9 giây (ensureLiveMic) rồi thu. Tiêu chí của #288 là trong 2 giây */
const begin = () => tick(1900);
const cal = (id: string, start: string, end: string, extra: Record<string, any> = {}) => {
  const n: any = { id, title: 'Họp ' + id, date: '2026-10-02', start, end, calendar: true, attendees: ['me', 'p1', 'p2', 'p3'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...extra };
  state.notes.push(n); return n;
};

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes.length = 0; state.settings.autoEnhance = false;
  state.settings.calendars = { macos: true };
  privCfg().persistAsked = true;
  // Máy đã sẵn sàng ghi: có quyền, không còn bước kiểm tra. Đếm ngược vẫn bật để thấy ghi từ thẻ bỏ qua nó
  Object.assign(recCfg(), { source: 'mic', precheck: false, countdown: true, consentAsk: true });
  Object.assign(rec, { active: false, paused: false, starting: false, opening: false, noteId: null, seconds: 0, mode: null, fromCard: false, other: '' });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null, stopping: null });
  Object.assign(proc, { noteId: null, stage: '', detail: '' });
  clearInterval(det.barTimer); clearTimeout(det.endTimer);
  Object.assign(det, { card: null, seen: new Set(), auto: new Set(), loose: new Set(), calAt: new Map(), skip: new Map(), next: null, endTimer: null, popup: false, hold: false, bar: null, end: '', barKey: '', barTimer: null });
  Object.assign(meet, { on: false, status: 'off', apps: new Set(), left: new Map() });
  history.replaceState(null, '', '#/home');
  env = installMedia({ 'default': 0.05 }); await listMics();
  shown = []; notices = []; lives = []; hide = vi.fn(); openMain = vi.fn(); act = () => { throw new Error('chưa có hàm nghe'); };
  (window as any).tawny = { platform: 'darwin', popup: {
    show: (v: PopupView) => shown.push(v), live: (v: PopupLive) => lives.push(v), notify: (n: PopupNotice) => notices.push(n), hide, openMain,
    onAction: (cb: (a: PopupAction) => void) => { act = cb; },
  } };
});
afterEach(async () => {
  if (rec.active) { recStop({ silentReview: true }); await tick(); }
  delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
});

describe('thẻ khi vào họp', () => {
  it('trình duyệt + cuộc họp có link Meet trong lịch: Google Meet · tên cuộc họp, giờ, số người; không vẽ thẻ trong trang', () => {
    cal('c1', '13:40', '14:30', { title: 'Sprint review', meetApp: 'Google Meet' });
    onMicApps([CHROME]);
    expect(shown).toEqual([{ kind: 'card', app: 'Google Meet', title: 'Sprint review', start: '13:40', people: 4, always: true, checked: false, theme: 'light' }]);
    expect($('#detect-root .detect-card')).toBeNull();
    expect(document.body.classList.contains('has-detect')).toBe(false);
  });

  it('không có lịch khớp: tên trình duyệt, không đoán là Google Meet, không có Luôn ghi; theme tối theo app', () => {
    document.documentElement.dataset.theme = 'dark';
    onMicApps([CHROME]);
    expect(shown).toEqual([{ kind: 'card', app: CHROME, title: '', start: '', people: 0, always: false, checked: false, theme: 'dark' }]);
    delete document.documentElement.dataset.theme;
  });

  it('khung giờ khớp lịch: từ 10 phút trước giờ bắt đầu tới giờ kết thúc', () => {
    for (const [start, end, hit] of [['13:55', '14:30', true], ['13:56', '14:30', false], ['13:00', '13:45', true], ['13:00', '13:44', false]] as const) {
      state.notes.length = 0; det.seen.clear(); det.loose.clear(); det.card = null; shown = []; meet.apps = new Set(); meet.left.clear();
      cal('x', start, end); onMicApps(['Zoom']);
      expect(cards()[0], `${start}-${end}`).toMatchObject({ app: 'Zoom', title: hit ? 'Họp x' : '' });
    }
  });

  it('app Zoom thật trong lúc lịch có link Meet: tên là Zoom, không gán cuộc họp Meet', () => {
    cal('c1', '13:40', '14:30', { meetApp: 'Google Meet' });
    onMicApps(['Zoom']);
    expect(cards()).toMatchObject([{ app: 'Zoom', title: '' }]);
  });

  it('hai cuộc họp trùng giờ: chọn cuộc họp có link đúng app', () => {
    cal('near', '13:45', '14:30'); cal('zoom', '13:40', '14:30', { meetApp: 'Zoom' });
    onMicApps(['Zoom']);
    expect(cards()).toMatchObject([{ app: 'Zoom', title: 'Họp zoom' }]);
  });

  it('đang xử lý ghi chú khác vẫn hiện thẻ', () => {
    Object.assign(proc, { noteId: 'other', stage: 'transcribe' });
    onMicApps(['Zoom']); render();
    expect(cards()).toHaveLength(1); expect(hide).not.toHaveBeenCalled();
  });

  it('tắt công tắc, chưa qua onboarding: không hiện gì', () => {
    detectCfg().on = false; onMicApps(['Zoom']); detectCheck();
    detectCfg().on = true; state.settings.onboarded = false; meet.apps = new Set(); onMicApps(['Zoom']);
    expect(shown).toHaveLength(0);
  });
});

describe('lịch qua 0 giờ và lịch đổi giờ khi thẻ đang hiện (#304, #309)', () => {
  it('cuộc họp 23:30–00:30, app bật micro lúc 00:10: thẻ mang tên cuộc họp', () => {
    cal('late', '23:30', '00:30', { endDate: '2026-10-03' }); vi.setSystemTime(new Date('2026-10-03T00:10:00'));
    onMicApps(['Zoom']); expect(cards()).toMatchObject([{ app: 'Zoom', title: 'Họp late' }]);
  });

  it('cuộc họp kết thúc lúc 0 giờ, app bật micro lúc 23:50: thẻ mang tên cuộc họp', () => {
    cal('late', '23:00', '00:00', { endDate: '2026-10-03' }); vi.setSystemTime(new Date('2026-10-02T23:50:00'));
    onMicApps(['Zoom']); expect(cards()).toMatchObject([{ app: 'Zoom', title: 'Họp late' }]);
  });

  it('sự kiện dài từ 24 giờ không được gán cho cuộc gọi', () => {
    cal('shift', '09:00', '09:00', { endDate: '2026-10-03' });
    onMicApps(['Zoom']); expect(cards()).toMatchObject([{ app: 'Zoom', title: '' }]);
  });

  it('thẻ theo lịch: sự kiện dời giờ thì ẩn, tới giờ mới thì hỏi lại', () => {
    const n = cal('c1', '13:45', '14:30'); detectCheck(); expect(cards()).toHaveLength(1);
    n.start = '15:00'; n.end = '15:30'; calendarChanged(['c1']);
    expect(det.card).toBeNull(); expect(hide).toHaveBeenCalled();
    vi.setSystemTime(new Date('2026-10-02T15:00:00')); detectCheck(); expect(cards()).toHaveLength(2);
  });

  it('Bỏ qua thẻ theo lịch, sự kiện dời vài phút, Zoom đặt Luôn ghi: vào họp vẫn không ghi', async () => {
    setMeetChoice('Zoom', 'always'); const n = cal('c1', '13:45', '14:30'); detectCheck(); act('dismiss');
    n.start = '13:50'; calendarChanged(['c1']); await tick(60_000); onMicApps(['Zoom']); await begin();
    expect(rec.active).toBe(false); expect(cards()).toHaveLength(1);
  });

  it('cuộc họp bắt đầu 23:55, xem lịch lúc 00:02: vẫn hỏi', () => {
    cal('late', '23:55', '00:30', { endDate: '2026-10-03' }); vi.setSystemTime(new Date('2026-10-03T00:02:00'));
    detectCheck(); expect(cards()).toMatchObject([{ title: 'Họp late' }]);
  });

  it('thẻ của app: sự kiện dời đi thì thẻ ở lại, bấm Ghi lại không ghi vào ghi chú đã dời', async () => {
    const n = cal('c1', '13:45', '14:30'); onMicApps(['Zoom']);
    n.start = '16:00'; n.end = '16:30'; calendarChanged(['c1']);
    expect(cards().at(-1)).toMatchObject({ app: 'Zoom', title: '' });
    act('rec'); await begin(); expect(rec.active).toBe(true); expect(rec.noteId).not.toBe('c1');
  });

  it('thẻ của app: sự kiện dời vài phút, vẫn đang họp: giữ nguyên thẻ', () => {
    const n = cal('c1', '13:45', '14:30'); onMicApps(['Zoom']);
    n.start = '13:50'; calendarChanged(['c1']); detectCheck();
    expect(cards()).toHaveLength(1); expect(det.card).toMatchObject({ kind: 'app', noteId: 'c1' });
  });
});

describe('mỗi cuộc họp một thẻ', () => {
  it('thẻ theo lịch đang hiện, app cùng cuộc họp bật micro: vẫn một thẻ', () => {
    cal('c1', '13:45', '14:30', { meetApp: 'Zoom' });
    detectCheck(); onMicApps(['Zoom']); detectCheck();
    expect(cards()).toHaveLength(1);
  });

  it('thẻ theo app đã hiện: tới giờ trong lịch không hỏi lại', () => {
    cal('c1', '13:50', '14:30');
    onMicApps(['Zoom']); act('timeout');
    vi.setSystemTime(new Date('2026-10-02T13:50:00')); detectCheck();
    expect(cards()).toHaveLength(1);
  });

  it('vào họp sớm hơn 10 phút (chưa khớp lịch): tới giờ không hỏi lại khi app vẫn giữ micro', () => {
    cal('c1', '13:58', '14:30');
    onMicApps(['Zoom']); act('dismiss');
    vi.setSystemTime(new Date('2026-10-02T13:58:00')); detectCheck();
    expect(cards()).toHaveLength(1);
  });

  it('thẻ theo lịch hết giờ mà chưa trả lời: app bật micro sau đó thì hỏi thêm đúng một lần', async () => {
    cal('c1', '13:45', '14:30');
    detectCheck(); await tick(10_000); act('timeout');
    await tick(60_000); onMicApps(['Zoom']); act('timeout');
    await tick(REJOIN_MS * 2); onMicApps([]); await tick(REJOIN_MS * 2); onMicApps(['Zoom']); detectCheck();
    expect(cards()).toHaveLength(2);
  });

  it('đã Bỏ qua: không hỏi lại cho cuộc họp đó, cả khi app bật micro sau', async () => {
    cal('c1', '13:45', '14:30');
    detectCheck(); act('dismiss');
    expect(detectCfg().dismissed!.ids).toEqual(['c1']);
    await tick(60_000); onMicApps(['Zoom']); detectCheck();
    expect(cards()).toHaveLength(1);
  });

  /** Cuộc gọi trước đã xong, app nhả micro; đợi rồi bật lại */
  const again = async (wait: number, app = 'Zoom') => { onMicApps([]); await tick(wait); onMicApps([app]); await begin(); };

  it('cuộc họp trong lịch đã có bản ghi: app quay lại trong 2 phút thì không hỏi', async () => {
    onMicApps(['Zoom']); act('timeout'); shown = [];
    cal('c1', '13:30', '14:30', { audio: { id: 'a', duration: 60 } });
    await again(REJOIN_MS - 5000); expect(cards()).toHaveLength(0);
  });

  it('khối lịch dài đã ghi một cuộc gọi: cuộc gọi sau vẫn được tự ghi, vào ghi chú riêng', async () => {
    setMeetChoice('Zoom', 'always'); const f = cal('focus', '13:00', '17:00');
    onMicApps(['Zoom']); await begin(); expect(rec.noteId).toBe('focus');
    recStop({ silentReview: true }); await tick(100); expect(f.audio).toBeTruthy();
    await again(REJOIN_MS + 1000);
    expect(rec.active).toBe(true); expect(rec.noteId).not.toBe('focus');
  });

  it('khối lịch dài đã Bỏ qua thẻ của Zoom: huddle Slack sau đó vẫn có thẻ, không mang tên khối lịch', async () => {
    cal('focus', '13:00', '17:00'); onMicApps(['Zoom']); act('dismiss');
    await again(REJOIN_MS + 1000, 'Slack');
    expect(cards()).toHaveLength(2); expect(cards()[1]).toMatchObject({ app: 'Slack', title: '' });
  });

  it('hai cuộc họp trùng giờ, một đã ghi: cuộc gọi mới hỏi cho cuộc họp chưa ghi', () => {
    cal('a', '13:45', '14:30', { audio: { id: 'a', duration: 60 } }); cal('b', '13:40', '14:30');
    onMicApps(['Zoom']); expect(cards()).toMatchObject([{ title: 'Họp b' }]);
  });

  it('Bỏ qua thẻ theo lịch, lần vào đầu tiên không hỏi; cuộc gọi khác sau đó trong cùng khung giờ thì hỏi', async () => {
    cal('c1', '13:45', '17:00'); detectCheck(); act('dismiss');
    onMicApps(['Zoom']); expect(cards()).toHaveLength(1);
    await again(REJOIN_MS + 1000); expect(cards()).toHaveLength(2);
  });

  it('mất theo dõi micro giữa cuộc họp rồi có lại: không coi là cuộc gọi mới', async () => {
    setMeetChoice('Zoom', 'always'); let push: (e: any) => void = () => {};
    (window as any).tawny.meetingDetect = { watch: async (_on: boolean, cb: typeof push) => { push = cb; return { status: 'watching', apps: ['Zoom'] }; } };
    detectCheck(); await begin(); expect(rec.active).toBe(true);
    recStop({ silentReview: true }); await tick(100);
    push({ status: 'error', apps: [] }); await tick(1000); push({ status: 'watching', apps: ['Zoom'] }); await begin();
    expect(rec.active).toBe(false); expect(cards()).toHaveLength(0);
  });

  it('app nhả rồi lấy lại micro trong 2 phút: không hỏi lại', async () => {
    onMicApps(['Zoom']); act('timeout');
    onMicApps([]); await tick(REJOIN_MS - 100); onMicApps(['Zoom']);
    expect(cards()).toHaveLength(1);
  });

  it('cửa sổ ẩn, không có lần vẽ nào: đồng hồ tới giờ họp thì vẫn có thẻ', async () => {
    cal('c1', '13:46', '14:30', { meetApp: 'Zoom' });
    initDetect();
    await tick(45_000); expect(cards()).toHaveLength(0);
    await tick(15_000); expect(cards()).toMatchObject([{ app: 'Zoom', title: 'Họp c1', start: '13:46' }]);
  });
});

describe('lựa chọn theo app và theo lịch', () => {
  const setup = (app: MeetChoice, calendar: MeetChoice) => { setMeetChoice('Zoom', app); setMeetChoice(CALENDAR_CHOICE, calendar); return cal('c1', '13:45', '14:30', { meetApp: 'Zoom' }); };
  // [app, lịch, tới giờ mà app chưa bật micro, app bật micro sau khi thẻ (nếu có) hết giờ]
  const TABLE: [MeetChoice, MeetChoice, string, string][] = [
    ['ask', 'ask', 'card', 'card'], ['ask', 'always', 'card', 'rec'], ['ask', 'never', '', 'card'],
    ['always', 'ask', '', 'rec'], ['always', 'always', '', 'rec'], ['always', 'never', '', 'rec'],
    ['never', 'ask', '', ''], ['never', 'always', '', ''], ['never', 'never', '', ''],
  ];
  for (const [app, calendar, atStart, onMic] of TABLE) {
    it(`Zoom ${app}, lịch ${calendar}: tới giờ → ${atStart || 'không gì'}; Zoom bật micro → ${onMic || 'không gì'}`, async () => {
      setup(app, calendar); meet.status = 'watching'; meet.on = true;
      detectCheck(); await tick();
      expect([cards().length, rec.active]).toEqual([atStart ? 1 : 0, false]);
      if (atStart) { await tick(10_000); act('timeout'); }
      shown = []; onMicApps(['Zoom']); await begin();
      expect([cards().length, rec.active]).toEqual([onMic === 'card' ? 1 : 0, onMic === 'rec']);
    });
  }

  it('Luôn ghi với Zoom: ghi không cần thẻ, hiện thanh ghi gọn, cửa sổ chính không mở', async () => {
    setMeetChoice('Zoom', 'always');
    onMicApps(['Zoom']); await begin();
    expect(rec.active).toBe(true); expect(cards()).toHaveLength(0); expect(bars()).toHaveLength(1);
    expect(openMain).not.toHaveBeenCalled();
  });

  it('Luôn ghi, người dùng tự dừng, Zoom nhả rồi lấy lại micro: không ghi lại (có lịch và không có lịch)', async () => {
    setMeetChoice('Zoom', 'always');
    for (const withCal of [true, false]) {
      state.notes.length = 0; meet.apps = new Set(); meet.left.clear();
      if (withCal) cal('c1', '13:40', '14:30');
      onMicApps(['Zoom']); await begin(); expect(rec.active).toBe(true);
      recStop({ silentReview: true }); await tick(); shown = [];
      onMicApps([]); await tick(30_000); onMicApps(['Zoom']); await begin();
      expect([withCal, rec.active, cards().length]).toEqual([withCal, false, 0]);
    }
  });

  it('Luôn ghi khi đang có hộp thoại mở: hỏi bằng thẻ, chữ đang gõ còn nguyên', async () => {
    setMeetChoice('Zoom', 'always');
    openModal({ title: 'Sửa', body: '<input id="typing">' });
    const el = $('#typing') as HTMLInputElement; el.value = 'đang gõ dở';
    onMicApps(['Zoom']); await begin();
    expect(rec.active).toBe(false); expect(cards()).toHaveLength(1);
    expect($('#typing')).toBe(el); expect(el.value).toBe('đang gõ dở');
  });

  it('trình duyệt chọn Luôn ghi (dữ liệu sửa tay) vẫn chỉ hỏi; Không ghi với trình duyệt thì giữ cả khi lịch có link', () => {
    detectCfg().choices[CHROME] = 'always'; onMicApps([CHROME]);
    expect(cards()).toHaveLength(1); expect(rec.active).toBe(false);
    setMeetChoice(CHROME, 'never'); meet.apps = new Set(); meet.left.clear(); cal('c1', '13:45', '14:30', { meetApp: 'Google Meet' });
    onMicApps([CHROME]); expect(cards()).toHaveLength(1);
    // Chọn riêng cho Google Meet thì lựa chọn đó đứng trước
    setMeetChoice('Google Meet', 'always'); meet.apps = new Set(); meet.left.clear();
    expect(meetChoice('Google Meet')).toBe('always');
  });

  it('lịch Luôn ghi, trình duyệt, cuộc họp không có link: chưa chắc là họp nên hỏi', async () => {
    setMeetChoice(CALENDAR_CHOICE, 'always'); cal('c1', '13:40', '14:30');
    onMicApps([CHROME]); await begin();
    expect(rec.active).toBe(false); expect(cards()).toHaveLength(1);
  });
});

describe('Ghi lại và thanh ghi gọn', () => {
  it('bấm Ghi lại: ghi vào ghi chú của cuộc họp trong 2 giây, không đếm ngược, không đổi màn, không mở cửa sổ chính', async () => {
    cal('c1', '13:40', '14:30', { title: 'Sprint review', meetApp: 'Google Meet' });
    onMicApps([CHROME]); act('rec'); await begin();
    expect([rec.active, rec.noteId]).toEqual([true, 'c1']);
    expect(location.hash).toBe('#/home'); expect(openMain).not.toHaveBeenCalled(); expect(hide).not.toHaveBeenCalled();
    expect(bars()[0]).toMatchObject({ title: 'Google Meet · Sprint review', end: '' });
  });

  it('không khớp lịch: tạo ghi chú tên app và giờ', async () => {
    onMicApps(['Zoom']); act('rec'); await begin();
    expect(state.notes[0].title).toBe('Zoom meeting 13:45'); expect(rec.noteId).toBe(state.notes[0].id);
    expect(bars()[0]).toMatchObject({ title: 'Zoom meeting 13:45' });
  });

  it('vẽ lại nhiều lần khi đang ghi: thanh gọn không bị ẩn; gửi mức âm và giờ liên tục', async () => {
    onMicApps(['Zoom']); act('rec'); await begin(); render(); render(); await tick(2000);
    expect(hide).not.toHaveBeenCalled();
    expect(lives.length).toBeGreaterThanOrEqual(15); expect(lives.at(-1)!.seconds).toBeGreaterThanOrEqual(2);
  });

  it('mức âm từng kênh lấy cả khoảng 125 ms: tiếng ngắn không bị sót; tạm dừng thì về 0', async () => {
    onMicApps(['Zoom']); act('rec'); await begin();
    // 48 kHz: một khúc 512 mẫu to ở 100 ms trước, còn lại im; tiếng cũ hơn 125 ms thì không tính
    const an = (at: number) => ({ fftSize: 32768, getByteTimeDomainData(b: Uint8Array) { b.fill(128); b.fill(192, 32768 - at, 32768 - at + 512); } });
    Object.assign(media, { micAnalyser: an(4800), sysAnalyser: an(9000) }); media.ctx.sampleRate = 48000;
    await tick(130); expect(lives.at(-1)!.mic).toBeGreaterThan(0.9); expect(lives.at(-1)!.sys).toBe(0);
    rec.paused = true; await tick(130); expect(lives.at(-1)).toMatchObject({ mic: 0, sys: 0, paused: true });
  });

  it('nhắc báo mọi người trong 10 giây đầu; tắt nhắc trong Cài đặt thì không', async () => {
    onMicApps(['Zoom']); act('rec'); await begin();
    expect(bars()[0]).toMatchObject({ remind: true });
    await tick(11_000); expect(bars().at(-1)).toMatchObject({ remind: false });
    recStop({ silentReview: true }); await tick(); shown = []; recCfg().consentAsk = false;
    onMicApps(['Zoom', 'Slack']); act('rec'); await begin();
    expect(bars()[0]).toMatchObject({ remind: false });
  });

  it('nút dừng: dừng bản ghi, mở ghi chú, ẩn thanh gọn', async () => {
    onMicApps(['Zoom']); act('rec'); await begin(); const id = rec.noteId;
    act('stop'); await tick(200);
    expect(rec.active).toBe(false); expect(location.hash).toBe('#/note/' + id); expect(hide).toHaveBeenCalled();
    expect(state.notes.find(n => n.id === id)!.audio).toBeTruthy();
  });

  // Hộp mở trong cửa sổ đang ẩn thì người dùng bấm Ghi lại mà không thấy gì
  const NEEDS: [string, () => Promise<void> | void][] = [
    ['giải thích quyền micro', async () => { env.permission = 'prompt'; }],
    ['micro bị chặn', async () => { env.permission = 'denied'; }],
    ['kiểm tra trước khi ghi', () => { recCfg().precheck = true; }],
    ['khôi phục bản ghi dở', () => { db.set('pending', new Blob(['x'])); mem.set(PENDING_KEY, JSON.stringify({ noteId: 'cũ', title: 'Bản ghi dở', seconds: 5 })); }],
  ];
  for (const [name, arrange] of NEEDS) it(`cần người dùng (${name}): mở cửa sổ chính một lần, ẩn thẻ, chưa ghi`, async () => {
    await arrange(); onMicApps(['Zoom']); act('rec'); await begin();
    expect(rec.active).toBe(false); expect(modalTitle()).not.toBeNull();
    expect(openMain).toHaveBeenCalledTimes(1); expect(hide).toHaveBeenCalled(); expect(bars()).toHaveLength(0);
  });

  it('xong bước quyền trong cửa sổ chính thì ghi và hiện thanh gọn', async () => {
    env.permission = 'prompt'; onMicApps(['Zoom']); act('rec'); await begin();
    const go = $('#modal-root [data-action="perm-continue"]')!; env.permission = 'granted'; recCfg().countdown = false;
    onClick({ target: go, preventDefault() {} }); await begin();
    expect(rec.active).toBe(true); expect(bars()).toHaveLength(1);
  });

  it('thẻ vừa hết việc mà nút Ghi lại tới sau: ẩn cửa sổ nổi, không ghi', async () => {
    onMicApps(['Zoom']); det.card = null; act('rec'); await begin();
    expect(rec.active).toBe(false); expect(hide).toHaveBeenCalled();
  });

  it('ghi từ chỗ khác khi thẻ đang hiện: thẻ ẩn, không có thanh gọn', async () => {
    onMicApps(['Zoom']); shown = [];
    Object.assign(rec, { active: true, noteId: 'x' }); render();
    expect(hide).toHaveBeenCalledTimes(1); expect(shown).toHaveLength(0);
    Object.assign(rec, { active: false, noteId: null });
  });

  it('trang tải lại sau crash: ẩn thanh ghi gọn còn lại; thẻ mới đã hiện ở lần vẽ đầu thì để nguyên', () => {
    initDetect(); expect(hide).toHaveBeenCalledTimes(1);
    cal('c1', '13:45', '14:30'); render(); expect(cards()).toHaveLength(1);
    initDetect(); expect(hide).toHaveBeenCalledTimes(1);
  });
});

describe('thẻ nổi tắt: thông báo macOS', () => {
  beforeEach(() => { detectCfg().popup = false; });

  it('một thông báo với nút Ghi lại và Bỏ qua; Ghi lại đi cùng luồng và hiện thanh ghi gọn', async () => {
    cal('c1', '13:45', '14:30', { title: 'Sprint review', meetApp: 'Zoom' });
    onMicApps(['Zoom']); detectCheck(); render();
    expect(notices).toEqual([{ title: 'Zoom · Sprint review', body: 'Record this meeting?', record: 'Record', dismiss: 'Dismiss' }]);
    expect(shown).toHaveLength(0);
    act('rec'); await begin();
    expect([rec.active, rec.noteId]).toEqual([true, 'c1']); expect(bars()).toHaveLength(1);
  });

  it('thông báo trước chưa ai bấm không chặn cuộc họp sau', () => {
    onMicApps(['Zoom']); cal('c1', '13:45', '14:30', { meetApp: 'Slack' }); detectCheck();
    expect(notices).toHaveLength(2);
  });

  it('macOS không hiện được thông báo: quay về thẻ nổi', () => {
    onMicApps(['Zoom']); act('fallback');
    expect(cards()).toMatchObject([{ app: 'Zoom' }]);
  });
});

describe('Cài đặt › Hỏi khi có cuộc họp', () => {
  const openSettings = () => { history.replaceState(null, '', '#/settings'); render(); };
  const rows = () => [...document.querySelectorAll('.meet-ask-row')].map(r => r.querySelector('label')!.textContent);
  const pick = (label: string) => [...document.querySelectorAll('.meet-ask-row')].find(r => r.querySelector('label')!.textContent === label)!.querySelector('select')!;
  const choose = (label: string, v: string) => { const el = pick(label); el.value = v; onChange({ target: el }); };
  const reload = () => replaceState(JSON.parse(JSON.stringify(state)));

  it('một công tắc, 4 app, cuộc họp trong lịch, cách hiện; ba lựa chọn', () => {
    openSettings();
    expect($('#meet-ask')!.textContent).toContain('Ask when a meeting starts');
    expect(rows()).toEqual(['Google Meet', 'Zoom', 'Microsoft Teams', 'Slack', 'Calendar meetings', 'Show as']);
    expect([...pick('Zoom').options].map(o => o.textContent)).toEqual(['Ask', 'Always record', 'Never record']);
    for (const k of ['calendar', 'apps', 'popup', 'lead']) expect($(`[data-key="detect.${k}"]`)).toBeNull();
  });

  it('Luôn ghi tự bắt đầu khi đang gõ trong Cài đặt: chữ gõ dở còn nguyên, không đổi màn', async () => {
    setMeetChoice('Zoom', 'always'); openSettings();
    const el = document.querySelector<HTMLInputElement>('#view input[type="text"], #view input:not([type])')!;
    expect(el).toBeTruthy(); const id = el.id; el.focus(); el.value = 'đang gõ dở';
    onMicApps(['Zoom']); await begin();
    expect(rec.active).toBe(true); expect(location.hash).toBe('#/settings');
    const now = document.activeElement as HTMLInputElement; expect(now.id).toBe(id); expect(now.value).toBe('đang gõ dở');
  });

  it('đổi lựa chọn, tải lại: giá trị còn đúng và các app khác không mất', () => {
    setMeetChoice('Slack', 'never'); openSettings();
    choose('Zoom', 'always'); choose('Calendar meetings', 'never'); choose('Show as', 'notice'); reload(); openSettings();
    expect(detectCfg().choices).toEqual({ Slack: 'never', Zoom: 'always', calendar: 'never' });
    expect([pick('Zoom').value, pick('Slack').value, pick('Google Meet').value, pick('Show as').value]).toEqual(['always', 'never', 'ask', 'notice']);
    choose('Slack', 'ask'); expect(detectCfg().choices).toEqual({ Zoom: 'always', calendar: 'never' });
  });

  it('tick Luôn ghi rồi để thẻ tự ẩn: ghi luôn cuộc họp đang diễn ra (có lịch và không có lịch)', async () => {
    for (const [app, label, extra] of [['Zoom', 'Zoom', null], [CHROME, 'Google Meet', { meetApp: 'Google Meet' }]] as const) {
      state.notes.length = 0; Object.assign(meet, { apps: new Set(), left: new Map() });
      if (extra) cal('c1', '13:45', '14:30', extra);
      onMicApps([app]); act('always'); await tick(10_000); act('timeout'); await begin();
      expect([label, rec.active]).toEqual([label, true]); if (extra) expect(rec.noteId).toBe('c1');
      recStop({ silentReview: true }); await tick(100);
    }
  });

  it('tick Luôn ghi rồi thẻ tự ẩn khi app đã nhả micro, hoặc thẻ theo lịch chưa có app nào: không ghi', async () => {
    onMicApps(['Zoom']); act('always'); onMicApps([]); act('timeout'); await begin(); expect(rec.active).toBe(false);
    cal('c1', '13:45', '14:30', { meetApp: 'Slack' }); detectCheck(); act('always'); act('timeout'); await begin();
    expect(rec.active).toBe(false); expect(det.card).toBeNull();
  });

  it('không tick thì thẻ tự ẩn là hết, không ghi', async () => {
    onMicApps(['Zoom']); act('timeout'); await begin(); expect(rec.active).toBe(false); expect(cards()).toHaveLength(1);
  });

  it('Luôn ghi mà đang có hộp thoại mở: ô đã tick; thẻ hiện lại khi hết giờ, đóng hộp rồi thì ghi', async () => {
    setMeetChoice('Zoom', 'always'); openModal({ title: 'Sửa', body: '<input id="typing">' });
    onMicApps(['Zoom']); expect(cards()).toMatchObject([{ checked: true }]);
    act('timeout'); await begin(); expect(rec.active).toBe(false); expect(cards()).toHaveLength(2);
    closeModal(true); act('timeout'); await begin(); expect(rec.active).toBe(true);
  });

  it('micro im lặng khi đang ghi từ thẻ: thanh gọn nhận cảnh báo, hết thì bỏ; đang tạm dừng thì không', async () => {
    onMicApps(['Zoom']); act('rec'); await begin(); const warn = () => (bars().at(-1) as any).warn;
    expect(warn()).toBe('');
    rec.micWarn = 'zero'; await tick(130); expect(warn()).toBe('zero');
    rec.paused = true; await tick(130); expect(warn()).toBe('');
    rec.paused = false; rec.micWarn = 'quiet'; await tick(130); expect(warn()).toBe('quiet');
    rec.micWarn = ''; await tick(130); expect(warn()).toBe('');
  });

  it('ô Luôn ghi trên thẻ đặt giá trị trong Cài đặt, bỏ chọn thì về Hỏi; thẻ vẫn còn', () => {
    cal('c1', '13:45', '14:30', { meetApp: 'Google Meet' }); openSettings();
    onMicApps([CHROME]); act('always');
    expect(pick('Google Meet').value).toBe('always'); expect(det.card).not.toBeNull();
    act('ask'); expect(pick('Google Meet').value).toBe('ask');
  });

  it('trình duyệt đã chọn Không ghi có dòng riêng, không có Luôn ghi', () => {
    setMeetChoice(CHROME, 'never'); openSettings();
    expect([...pick(CHROME).options].map(o => o.value)).toEqual(['ask', 'never']);
  });

  it('tắt công tắc: ẩn danh sách lựa chọn; bản web không có Hiện bằng', () => {
    openSettings(); const sw = $('[data-key="detect.on"]') as HTMLInputElement;
    sw.checked = false; onChange({ target: sw });
    expect(detectCfg().on).toBe(false); expect(rows()).toEqual([]);
    detectCfg().on = true; delete (window as any).tawny; render();
    expect(rows()).not.toContain('Show as');
  });
});
