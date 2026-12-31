import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { PopupLine, PopupLive, PopupView } from '../../src/platform/bridge';
import { setLocale } from '../../src/i18n';

/* Trang cửa sổ nổi (popup.html, src/popup/main.ts, #288, #328): thẻ hỏi ghi, lời thoại trực tiếp ba cỡ, hỏi kết thúc, kết quả.
   jsdom không có layout: cỡ chữ và khung nút kiểm ở tests/e2e/electron/companion.spec.ts. */

const { BUSY_MS, IDLE_MS, mountPopup, STAY_MS } = await import('../../src/popup/main');
const OWL = /<template id="tpl-owl">[\s\S]*?<\/template>/.exec(readFileSync('popup.html', 'utf8'))![0];

const ASK: PopupView = { kind: 'card', app: 'Google Meet', title: 'Sprint review', always: true, theme: 'light' };
const BAR: Extract<PopupView, { kind: 'bar' }> = { kind: 'bar', title: 'Google Meet · Sprint review', live: true, other: 'on', quiet: false, remind: false, end: '', warn: '', theme: 'light' };
const DONE: Extract<PopupView, { kind: 'after' }> = { kind: 'after', state: 'busy', title: 'Sprint review', line: '', kept: '', step: 0, theme: 'light' };
const LIVE: PopupLive = { seconds: 5, paused: false, mic: 0, sys: 0, who: '', writing: false };
const line = (id: number, text: string): PopupLine => ({ id, text, t: id * 5, voice: '', who: '', tr: '' });

function setup() {
  document.body.innerHTML = '<div id="popup-root"></div>' + OWL;
  const root = document.getElementById('popup-root')!; const on: Record<string, (v?: unknown) => void> = {};
  const api = {
    onShow: (cb: any) => { on.show = cb; }, onLive: (cb: any) => { on.live = cb; }, onLines: (cb: any) => { on.lines = cb; }, onPlace: (cb: any) => { on.place = cb; }, onLeave: (cb: any) => { on.leave = cb; },
    act: vi.fn(), hover: vi.fn(), resize: vi.fn(), drag: vi.fn(),
  };
  const { wave } = mountPopup(api, root);
  const q = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s);
  const live = (v: Partial<PopupLive> = {}) => on.live({ ...LIVE, ...v });
  const lines = (...t: string[]) => on.lines(t.map((x, i) => line(i, x)));
  const sendRaw = (l: PopupLine[]) => on.lines(l);
  const size = () => (q('.is-pill') ? 'pill' : q('.is-panel') ? 'panel' : q('.is-card') ? 'card' : q('.is-box') ? 'box' : '');
  return { root, api, wave, q, size, live, lines, sendRaw, show: (v: unknown) => on.show(v), place: (corner: string) => on.place({ corner, panelH: 600 }), leave: () => on.leave(), acts: () => api.act.mock.calls.map(c => c[0]), btn: (a: string) => q<HTMLButtonElement>(`button[data-act="${a}"]`)!, say: () => q('[data-say]')?.textContent };
}
const labels = (root: HTMLElement) => [...root.querySelectorAll('button[data-act]')].map(b => b.textContent!.trim() || b.getAttribute('aria-label'));
const pointer = (type: string, el: EventTarget, x: number, y: number) => { const e: any = new MouseEvent(type, { bubbles: true, button: 0, screenX: x, screenY: y }); e.pointerId = 1; el.dispatchEvent(e); };

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); document.documentElement.removeAttribute('data-theme'); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); setLocale('en'); });

describe('thẻ hỏi ghi', () => {
  it('tiêu đề hỏi, app và tên cuộc họp, một nút chính; Luôn ghi có tên app cho trình đọc màn hình', () => {
    const t = setup(); t.show(ASK);
    expect(t.q('#popup-title')!.textContent).toBe('Record this meeting?'); expect(t.q('.s-sub')!.textContent).toBe('Google Meet · Sprint review');
    expect(labels(t.root)).toEqual(['Record', 'Dismiss', 'Always record']); expect(t.root.querySelectorAll('.btn-primary')).toHaveLength(1);
    expect(t.btn('always').getAttribute('aria-label')).toBe('Always record Google Meet'); expect(t.q('.s-count')).toBeTruthy();
  });
  it('trình duyệt không có Luôn ghi; theme tối theo app; tiếng Việt theo locale', () => {
    const t = setup(); t.show({ ...ASK, always: false, theme: 'dark', locale: 'vi' }); expect(labels(t.root)).toEqual(['Ghi lại', 'Bỏ qua']); expect(document.documentElement.dataset.theme).toBe('dark');
  });
  it('escape mọi chữ từ dữ liệu; dữ liệu lạ thì không vẽ', () => {
    const t = setup(); t.show({ kind: 'app' }); t.show(null); expect(t.root.innerHTML).toBe('');
    const X = '<img src=x onerror=alert(1)>'; t.show({ ...ASK, app: X, title: X }); t.show({ ...DONE, state: 'saved', title: X }); t.show({ ...DONE, state: 'notes', title: X, line: X }); t.show({ ...BAR, title: X }); t.lines(X); expect(t.root.querySelector('img')).toBeNull(); expect(t.say()).toBe(X);
  });
  it('bấm đúp chỉ gửi một lần, nút khoá tới khi đổi nội dung', () => {
    const t = setup(); t.show(ASK); t.btn('rec').click(); t.btn('rec').click(); t.btn('dismiss').click(); expect(t.acts()).toEqual(['rec']);
    t.show(BAR); expect(t.q('button:disabled')).toBeNull();
  });
});

describe('câu của ghi chú khác (#399)', () => {
  const of = (note: string, ...t: string[]) => t.map((x, i): PopupLine => ({ ...line(i, x), note }));
  /** Ghi A có một câu, dừng, thẻ hỏi ghi B hiện */
  const askB = () => { const t = setup(); t.show({ ...BAR, note: 'a' }); t.live({ seconds: 25 }); t.sendRaw(of('a', 'Câu cuối của A.')); expect(t.say()).toBe('Câu cuối của A.'); t.show(DONE); t.show(ASK); return t; };
  for (const remind of [true, false]) {
    it(`câu cuối của A tới sau thẻ B: bản ghi B hiện "Listening…" (nhắc báo mọi người: ${remind})`, () => {
      const t = askB(); t.sendRaw(of('a', 'Câu cuối của A.', 'Câu tới muộn.')); vi.advanceTimersByTime(STAY_MS * 2);
      t.show({ ...BAR, title: 'Họp B', note: 'b', remind }); expect(t.say()).toBe('Listening…'); t.live({ seconds: 0 }); expect(t.say()).toBe('Listening…');
      t.sendRaw([]); expect(t.say()).toBe('Listening…'); t.sendRaw(of('b', 'Câu đầu của B.')); expect(t.say()).toBe('Câu đầu của B.');
    });
    it(`câu của A tới khi B đã ghi, cả khi B đã có câu (nhắc báo mọi người: ${remind})`, () => {
      const t = askB(); t.show({ ...BAR, title: 'Họp B', note: 'b', remind }); t.live({ seconds: 3 }); t.sendRaw(of('a', 'Câu tới muộn.')); vi.advanceTimersByTime(STAY_MS * 2); expect(t.say()).toBe('Listening…');
      t.sendRaw([...of('a', 'Câu tới muộn.'), ...of('b', 'Câu đầu của B.')]); expect(t.say()).toBe('Câu đầu của B.');
    });
    it(`B ghi ngay sau A, không qua thẻ, câu của A còn chờ đủ ${STAY_MS} ms (nhắc báo mọi người: ${remind})`, () => {
      const t = setup(); t.show({ ...BAR, note: 'a', remind }); t.live({ seconds: 25 }); t.sendRaw(of('a', 'Một.')); t.sendRaw(of('a', 'Một.', 'Hai.'));
      t.show({ ...BAR, title: 'Họp B', note: 'b', remind }); t.live({ seconds: 0 }); vi.advanceTimersByTime(STAY_MS * 2); expect(t.say()).toBe('Listening…');
    });
  }
  it('khung của B giống hệt khung của A (cùng dòng nhắc, cùng tên): câu của A mất ngay, không chờ tin sau', () => {
    const t = setup(); t.show({ ...BAR, note: 'a', remind: true }); t.sendRaw(of('a', 'Một.')); expect(t.say()).toBe('Một.'); t.show({ ...BAR, note: 'b', remind: true }); expect(t.say()).toBe('Listening…');
  });
  it('đúng thứ tự của tiến trình chính: sau mỗi lần hiện là các câu đang giữ, cả của A', () => {
    const old = of('a', 'Câu cuối của A.'); const t = setup(); const send = (v: unknown) => { t.show(v); t.sendRaw(old); };
    send({ ...BAR, note: 'a', remind: true }); expect(t.say()).toBe('Câu cuối của A.'); send(ASK); send({ ...BAR, note: 'b', remind: true }); expect(t.say()).toBe('Listening…'); t.sendRaw([]); expect(t.say()).toBe('Listening…');
    // Dừng và ghi B: không có thẻ ở giữa
    const u = setup(); const go = (v: unknown) => { u.show(v); u.sendRaw(old); }; go({ ...BAR, note: 'a', remind: true }); go(DONE); go({ ...BAR, note: 'b', remind: true }); expect(u.say()).toBe('Listening…');
  });
  it('cửa sổ ẩn rồi hiện lại cho B; tấm cao không giữ dòng của A', () => {
    const t = setup(); t.show({ ...BAR, note: 'a' }); t.q('[data-grip]')!.click(); t.sendRaw(of('a', 'Một.', 'Hai.')); expect(t.root.querySelectorAll('.s-line').length).toBeGreaterThan(0);
    t.leave(); vi.advanceTimersByTime(100); t.show({ ...BAR, title: 'Họp B', note: 'b' }); expect(t.say()).toBe('Listening…'); expect(t.root.querySelectorAll('.s-line')).toHaveLength(0);
  });
});

describe('hỏi kết thúc khi cuộc họp khác đã bắt đầu (#398)', () => {
  it('nêu tên B, nút chính là Dừng và ghi B; escape tên', () => {
    const t = setup(); t.show({ ...BAR, end: 'Zoom', next: 'Họp <b>B</b>' }); expect(t.q('.s-sub')!.textContent).toBe('“Họp <b>B</b>” started.'); expect(labels(t.root)).toEqual(['Stop and record “Họp <b>B</b>”', 'Stop recording', 'Keep recording']);
    expect(t.root.querySelectorAll('.btn-primary')).toHaveLength(1); expect(t.root.querySelector('b')).toBeNull(); t.btn('switch').click(); expect(t.acts()).toEqual(['switch']);
  });
});

describe('đang ghi', () => {
  it('thẻ: đồng hồ, đánh dấu, dừng, ẩn; trước câu đầu có tên cuộc họp và "Listening…"', () => {
    const t = setup(); t.show(BAR); t.live({ seconds: 75 });
    expect(t.size()).toBe('card'); expect(t.q('[data-timer]')!.textContent).toBe('01:15'); expect(labels(t.root)).toEqual(['Mark this moment', 'Stop recording', 'Hide for this meeting']);
    expect(t.say()).toBe('Listening…'); expect(t.q('.s-note')!.textContent).toBe('Google Meet · Sprint review');
    t.lines('Chào cả nhà'); expect(t.say()).toBe('Chào cả nhà'); expect(t.q('.s-note')).toBeNull();
  });
  it('chữ chỉ có sau khi dừng (chưa có model, server lỗi): không báo "Listening…"', () => { const t = setup(); t.show({ ...BAR, live: false }); expect(t.say()).not.toContain('Listening'); expect(t.say()).toBeTruthy(); });
  it('tên người nói theo dữ liệu live; "Đang chép…" thay tên; một nguồn thì không có tên', () => {
    const t = setup(); t.show(BAR); const who = () => (t.q('[data-who]')!.hidden ? '' : t.q('[data-who]')!.textContent);
    const seen = (['', 'me', 'them', 'both'] as const).map(w => { t.live({ who: w }); return who(); }); expect(seen).toEqual(['', 'You', 'Others', 'You and others']);
    t.live({ who: 'them', writing: true }); expect(who()).toBe('Writing…');
  });
  it('dòng nhỏ: cảnh báo micro trước nhắc báo mọi người, trước "chỉ giọng bạn"', () => {
    const t = setup(); t.show({ ...BAR, warn: 'zero', remind: true, other: 'off' }); expect(t.q('.s-note.is-warn')!.textContent).toBe('The microphone is sending pure silence');
    t.show({ ...BAR, remind: true, other: 'off' }); expect(t.q('.s-note')!.textContent).toContain('tell everyone'); t.show({ ...BAR, other: 'off' }); expect(t.q('.s-note')!.textContent).toBe('Only your voice'); expect(t.root.querySelectorAll('.s-note')).toHaveLength(1);
  });
  it('companion warns when other people are silent', () => {
    const t = setup(); t.show({ ...BAR, quiet: true });
    expect(t.q('.s-note.is-warn')!.textContent).toBe('No sound from the other people for 1 minute. Check the speaker or the meeting app.');
    expect(t.size()).toBe('card'); vi.advanceTimersByTime(IDLE_MS + 2000); expect(t.size()).toBe('card');
    t.show({ ...BAR, quiet: false }); vi.advanceTimersByTime(IDLE_MS + 2000); expect(t.size()).toBe('pill');
  });
  it('micro im lặng và người khác cũng im lặng: có cả hai cảnh báo (#360)', () => { for (const warn of ['zero', 'quiet'] as const) { const t = setup(); t.show({ ...BAR, warn, quiet: true }); expect([...t.root.querySelectorAll('.s-note.is-warn')].map(x => x.textContent)[1]).toBe('No sound from the other people for 1 minute. Check the speaker or the meeting app.'); } });
  it('micro bị ngắt, vẫn ghi người khác (#361): cảnh báo có nút đóng, thẻ không thu nhỏ; người khác cũng im thì có cả hai dòng; đóng rồi còn nhãn', () => {
    const t = setup(); t.show({ ...BAR, warn: 'lost', other: 'them' }); expect(t.q('.s-note.is-warn[role="alert"]')!.textContent).toBe('Microphone disconnected. Tawny records only the other people.');
    vi.advanceTimersByTime(IDLE_MS + 5000); expect(t.size()).toBe('card'); t.q('[data-grip]')!.click(); expect(t.size()).toBe('card'); t.q('[data-grip]')!.click();
    t.show({ ...BAR, warn: 'lost', other: 'them', quiet: true }); expect([...t.root.querySelectorAll('.s-note.is-warn')].map(x => x.textContent)).toEqual(['Microphone disconnected. Tawny records only the other people.', 'No sound from the other people for 1 minute. Check the speaker or the meeting app.']);
    expect(t.btn('warn-close').getAttribute('aria-label')).toBe('Close'); t.btn('warn-close').click(); expect(t.acts()).toEqual(['warn-close']); expect(t.btn('stop').disabled).toBe(false);
    t.show({ ...BAR, other: 'them' }); expect(t.q('.s-note')!.textContent).toBe('Only the other people'); vi.advanceTimersByTime(IDLE_MS + 2000); expect(t.size()).toBe('pill');
  });
  it('tạm dừng có chữ, không chỉ đổi màu', () => { const t = setup(); t.show(BAR); t.live({ paused: true }); expect(t.q('.sheet.is-paused .s-paused')!.textContent).toBe('Paused'); });
  it('hỏi kết thúc: Dừng ghi và Ghi tiếp', () => { const t = setup(); t.show({ ...BAR, end: 'Zoom' }); expect(t.q('[role="alert"] #popup-title')).toBeTruthy(); expect(labels(t.root)).toEqual(['Stop recording', 'Keep recording']); t.btn('keep').click(); expect(t.acts()).toEqual(['keep']); });
  it('đánh dấu không khoá nút: bấm hai lần gửi hai lần', () => { const t = setup(); t.show(BAR); t.btn('mark').click(); t.btn('mark').click(); expect(t.acts()).toEqual(['mark', 'mark']); });
  it('mỗi câu đứng ít nhất 1,5 giây; nhiều câu cùng chờ thì hiện câu mới nhất', () => {
    const t = setup(); t.show(BAR); t.lines('một'); t.lines('một', 'hai'); vi.advanceTimersByTime(500); t.lines('một', 'hai', 'ba'); expect(t.say()).toBe('một');
    vi.advanceTimersByTime(STAY_MS - 501); expect(t.say()).toBe('một'); vi.advanceTimersByTime(2); expect(t.say()).toBe('ba');
  });
  it('bản ghi mới (đồng hồ về 0): bỏ câu của bản ghi trước', () => { const t = setup(); t.show(BAR); t.live({ seconds: 90 }); t.lines('cũ'); t.live({ seconds: 0 }); expect(t.say()).toBe('Listening…'); });
});

describe('ba cỡ (check 6)', () => {
  let sec = 5;
  const quiet = (t: ReturnType<typeof setup>, ms: number) => { for (let i = 0; i < ms; i += 1000) { t.live({ seconds: ++sec }); vi.advanceTimersByTime(1000); } };
  it('12 giây không ai nói: thành viên; có chữ mới thì mở lại', () => {
    const t = setup(); t.show(BAR); t.lines('một'); quiet(t, IDLE_MS - 2000); expect(t.size()).toBe('card'); quiet(t, 3000); expect(t.size()).toBe('pill');
    t.live({ seconds: ++sec, mic: 0.5 }); expect(t.size()).toBe('pill'); t.lines('một', 'hai'); expect(t.size()).toBe('card'); expect(t.say()).toBe('hai');
  });
  it('còn tiếng, đang chép, con trỏ ở trên hay đang cảnh báo: chưa thu', () => {
    const t = setup(); t.show(BAR); for (let i = 0; i < 30; i++) { t.live({ seconds: i, sys: 0.4 }); vi.advanceTimersByTime(1000); } expect(t.size()).toBe('card');
    t.live({ seconds: 31, writing: true }); vi.advanceTimersByTime(20_000); expect(t.size()).toBe('card');
    t.live({ seconds: 60 }); t.show({ ...BAR, warn: 'zero' }); vi.advanceTimersByTime(20_000); expect(t.size()).toBe('card');
    t.show(BAR); t.q('.sheet')!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); vi.advanceTimersByTime(20_000); expect(t.size()).toBe('card');
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); vi.advanceTimersByTime(9000); expect(t.size()).toBe('card'); vi.advanceTimersByTime(2000); expect(t.size()).toBe('pill'); expect(t.api.hover.mock.calls.map(c => c[0])).toContain(false);
  });
  it('viên cần hỏi hay cảnh báo thì mở thành thẻ', () => { const t = setup(); t.show(BAR); vi.advanceTimersByTime(IDLE_MS + 10); expect(t.size()).toBe('pill'); t.show({ ...BAR, warn: 'quiet' }); expect(t.size()).toBe('card'); t.show({ ...BAR, end: 'Zoom' }); expect(t.size()).toBe('box'); });
  it('bấm viên thì mở thẻ; bấm tay nắm thì mở tấm cao có các câu trước, bấm lại thì về thẻ', () => {
    const t = setup(); t.show(BAR); vi.advanceTimersByTime(IDLE_MS + 10); t.q('.s-open')!.click(); expect(t.size()).toBe('card');
    t.lines('một', 'hai', 'ba'); t.q('[data-grip]')!.click(); expect(t.size()).toBe('panel'); expect([...t.root.querySelectorAll('.s-line')].map(x => x.lastElementChild!.textContent)).toEqual(['một', 'hai']); expect(t.q('.s-at')!.textContent).toBe('00:00');
    vi.advanceTimersByTime(60_000); expect(t.size()).toBe('panel'); t.q('[data-grip]')!.click(); expect(t.size()).toBe('card'); expect(t.acts()).toEqual([]);
  });
  it('kéo tay nắm: xuống thành tấm cao, lên thành viên; neo góc dưới thì ngược lại; viên tự chọn không tự mở', () => {
    const t = setup(); t.show(BAR); const pull = (dy: number) => { pointer('pointerdown', t.q('[data-grip]')!, 0, 0); pointer('pointerup', document.body, 0, dy); vi.advanceTimersByTime(60); };
    pull(10); expect(t.size()).toBe('card'); pull(40); expect(t.size()).toBe('panel'); pull(-40); expect(t.size()).toBe('card'); pull(-40); expect(t.size()).toBe('pill'); t.lines('một'); expect(t.size()).toBe('pill');
    t.q('.s-open')!.click(); t.place('bl'); pull(-40); expect(t.size()).toBe('panel'); expect(t.api.drag).not.toHaveBeenCalled();
  });
  it('đang cuộn lên đọc câu cũ: câu mới không kéo danh sách xuống', () => {
    const t = setup(); t.show(BAR); t.lines('a', 'b', 'c'); t.q('[data-grip]')!.click(); const box = t.q('[data-lines]')!; let top = 100;
    Object.defineProperties(box, { scrollHeight: { get: () => 900 }, clientHeight: { get: () => 300 }, scrollTop: { get: () => top, set: v => { top = v; } } });
    vi.advanceTimersByTime(2000); t.lines('a', 'b', 'c', 'd'); expect(top).toBe(100); top = 595; vi.advanceTimersByTime(2000); t.lines('a', 'b', 'c', 'd', 'e'); expect(top).toBe(900);
  });
  it('mỗi lần đổi cỡ báo lại khung tờ giấy', () => { const t = setup(); t.show(BAR); const n = t.api.resize.mock.calls.length; t.q('[data-grip]')!.click(); expect(t.api.resize.mock.calls.length).toBeGreaterThan(n); expect(Object.keys(t.api.resize.mock.calls.at(-1)![0])).toEqual(['x', 'y', 'width', 'height']); });
});

describe('sóng (check 15)', () => {
  it('im lặng không vẽ khung nào; có tiếng thì mỗi tin một khung; hết tiếng thì một khung phẳng rồi thôi', () => {
    const draw = vi.fn(); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ setTransform: draw, clearRect() {}, beginPath() {}, roundRect() {}, fill() {} } as any);
    const t = setup(); t.show(BAR); const n = t.wave.frames; for (let i = 0; i < 50; i++) t.live({ seconds: i }); expect(t.wave.frames).toBe(n);
    for (let i = 0; i < 10; i++) t.live({ seconds: 50, sys: 0.3 + i / 50 }); expect(t.wave.frames).toBe(n + 10);
    for (let i = 0; i < 10; i++) t.live({ seconds: 51 + i }); expect(t.wave.frames).toBe(n + 11); t.live({ seconds: 70, paused: true, mic: 0.5 }); expect(t.wave.frames).toBe(n + 11);
  });
  it('Giảm chuyển động (check 12): không vẽ theo tiếng', () => { vi.stubGlobal('matchMedia', () => ({ matches: true })); const t = setup(); t.show(BAR); const n = t.wave.frames; t.live({ mic: 0.9 }); expect(t.wave.frames).toBe(n); vi.unstubAllGlobals(); });
});

describe('sau khi dừng (check 9, 10)', () => {
  it('đang viết: 10 giây rồi thành viên; có kết quả thì mở lại', () => {
    const t = setup(); t.show(DONE); expect(t.size()).toBe('box'); vi.advanceTimersByTime(BUSY_MS + 10); expect(t.size()).toBe('pill');
    t.show({ ...DONE, step: 1 }); expect(t.size()).toBe('pill'); expect(t.root.querySelectorAll('.is-done')).toHaveLength(1);
    t.show({ ...DONE, state: 'notes', step: 2, line: 'Chốt lịch' }); expect(t.size()).toBe('box'); expect(t.q('.s-sub')!.textContent).toBe('Chốt lịch'); expect(labels(t.root)).toEqual(['Open the notes', 'Later']);
  });
  it('lỗi: Thử lại là nút chính, nói phần đã lưu; chưa lưu xong thì không nói', () => {
    const t = setup(); t.show({ ...DONE, state: 'failed' }); expect(t.q('.s-sub')!.textContent).toBe('Sprint review'); expect(t.q('.btn-primary')!.dataset.act).toBe('retry');
    t.show({ ...DONE, state: 'failed', kept: 'audio' }); const a = t.q('.s-sub')!.textContent; t.show({ ...DONE, state: 'failed', kept: 'all' }); expect(new Set([a, t.q('.s-sub')!.textContent, 'Sprint review']).size).toBe(3);
  });
  it('biên bản của bản ghi trước không giữ cỡ tấm cao', () => { const t = setup(); t.show(BAR); t.q('[data-grip]')!.click(); t.show(DONE); t.show(BAR); expect(t.size()).toBe('card'); });
});

describe('cửa sổ', () => {
  it('kéo: quá 4 px mới là kéo, bấm nút sau khi kéo không tính; kéo trên nút thì không kéo', () => {
    const t = setup(); t.show(BAR); const h = t.q('.s-head')!; pointer('pointerdown', h, 100, 100); pointer('pointermove', document.body, 102, 101); expect(t.api.drag).not.toHaveBeenCalled();
    pointer('pointermove', document.body, 150, 140); pointer('pointerup', document.body, 160, 150); expect(t.api.drag.mock.calls).toEqual([['start', 100, 100], ['move', 150, 140], ['end', 160, 150]]);
    pointer('pointerdown', t.btn('stop'), 0, 0); pointer('pointermove', document.body, 50, 50); expect(t.api.drag).toHaveBeenCalledTimes(3);
  });
  it('kéo viên bằng chính nút của nó: không mở thẻ', () => { const t = setup(); t.show(BAR); vi.advanceTimersByTime(IDLE_MS + 10); const p = t.q('.s-open')!; pointer('pointerdown', p, 0, 0); pointer('pointermove', document.body, 60, 0); pointer('pointerup', document.body, 60, 0); p.click(); expect(t.size()).toBe('pill'); vi.advanceTimersByTime(60); p.click(); expect(t.size()).toBe('card'); });
  it('ẩn: mờ ra rồi xoá lời thoại khỏi trang; hiện lại trong lúc mờ thì không xoá', () => {
    const t = setup(); t.show(BAR); t.lines('bí mật'); t.leave(); expect(t.q('.is-leaving')).toBeTruthy(); t.show(BAR); vi.advanceTimersByTime(1000); expect(t.q('.sheet')).toBeTruthy(); t.leave(); vi.advanceTimersByTime(1000); expect(document.body.textContent).not.toContain('bí mật'); expect(t.root.innerHTML).toBe('');
  });
  it('không live region cho lời thoại (check 13); cú không có trong cây trợ năng', () => { const t = setup(); t.show(BAR); t.lines('một'); expect(t.root.querySelector('[aria-live], [role="log"], [role="status"]')).toBeNull(); expect(t.q('.owl')!.getAttribute('aria-hidden')).toBe('true'); });
  it.each([['lost-mic', 'Microphone disconnected, recording stopped'], ['lost-both', 'No microphone and no system audio, recording stopped'],
    ['stop-error', 'Recording failed and stopped'], ['stop-max', 'Time limit reached, recording stopped'], ['stop-silence', 'Long silence, recording stopped'],
    ['stop-calendar', 'Calendar end time passed, recording stopped'], ['stop-sleep', 'Computer went to sleep, recording stopped']] as const)('%s (#361, #366): nói lý do, không nói đang viết; Mở ghi chú và Để sau', (state, title) => {
    const t = setup(); t.show({ ...DONE, state }); expect(t.q('[role="alert"] #popup-title')!.textContent).toBe(title); expect(t.root.textContent).not.toContain('Writing'); expect(t.q('.s-sub')!.textContent).toBe('Sprint review');
    t.show({ ...DONE, state, kept: 'audio' }); expect(t.q('.s-sub')!.textContent).toBe('The recording is saved.'); expect(labels(t.root)).toEqual(['Open the note', 'Later']);
  });
});

describe('màu và tên của người nói (#328)', () => {
  const L = (id: number, text: string, voice: PopupLine['voice'], who = voice && (voice === 'me' ? 'You' : 'Others'), t = id * 5): PopupLine => ({ id, text, t, voice, who, tr: '' });
  const open = () => { const t = setup(); t.show(BAR); t.live(); return { ...t, send: (...l: PopupLine[]) => t.sendRaw(l), now: () => [t.q('[data-area]')!.dataset.voice, t.q('[data-by]')!.hidden ? '' : t.q('[data-by]')!.textContent, t.say()] }; };
  it('màu và tên đổi cùng lúc với chữ, không theo mức âm', () => {
    const t = open(); t.send(L(1, 'một', 'me')); expect(t.now()).toEqual(['me', 'You 00:05', 'một']); t.live({ who: 'them', sys: .5 }); expect(t.now()).toEqual(['me', 'You 00:05', 'một']);
    t.send(L(1, 'một', 'me'), L(2, 'hai', 'them')); expect(t.now()[0]).toBe('me'); vi.advanceTimersByTime(STAY_MS - 1); expect(t.now()[0]).toBe('me'); vi.advanceTimersByTime(1); expect(t.now()).toEqual(['them', 'Others 00:10', 'hai']);
  });
  it('hai người nói cùng một chữ: màu và tên vẫn đổi', () => { const t = open(); t.send(L(1, 'Vâng.', 'me')); vi.advanceTimersByTime(STAY_MS); t.send(L(1, 'Vâng.', 'me'), L(2, 'Vâng.', 'them')); expect(t.now()).toEqual(['them', 'Others 00:10', 'Vâng.']); });
  it('hai người nói cùng một chữ trong cùng một giây: câu đang hiện giữ màu và tên cho tới khi đủ 1,5 giây', () => { const t = open(); t.send(L(1, 'Vâng.', 'me', 'You', 10)); t.send(L(1, 'Vâng.', 'me', 'You', 10), L(2, 'Vâng.', 'them', 'Others', 10)); expect(t.now()[0]).toBe('me'); vi.advanceTimersByTime(STAY_MS); expect(t.now()[0]).toBe('them'); });
  it('chưa biết ai nói: trung tính, không tên; tên được escape', () => {
    const t = open(); t.send(L(1, 'một', '')); expect(t.now()).toEqual(['', '', 'một']); vi.advanceTimersByTime(STAY_MS); t.send(L(1, 'một', ''), L(2, 'hai', 'them', '<img src=x>')); expect(t.now()[1]).toBe('<img src=x> 00:10'); expect(t.root.querySelector('img')).toBeNull();
  });
  it('tấm cao: mỗi câu trước có màu, tên và giờ', () => {
    const t = open(); t.send(L(1, 'một', 'me'), L(2, 'hai', ''), L(3, 'ba', 'them')); t.q('[data-grip]')!.click();
    expect([...t.root.querySelectorAll<HTMLElement>('.s-line')].map(x => [x.dataset.voice, x.querySelector('.s-at')!.textContent])).toEqual([['me', 'You 00:05'], ['', '00:10']]);
  });
  it('câu tới muộn chen vào giữa: câu đang hiện không chạy lại hiệu ứng, câu mới vào danh sách; đổi tên thì tên mới hiện ngay', () => {
    const t = open(); t.q('[data-grip]')!.click(); t.send(L(1, 'một', 'me', 'You', 1), L(2, 'ba', 'them', 'Others', 9)); vi.advanceTimersByTime(STAY_MS); const p = t.q('[data-say]')!; p.classList.remove('is-new');
    t.send(L(1, 'một', 'me', 'You', 1), L(2, 'hai', 'them', 'Others', 4), L(3, 'ba', 'them', 'Others', 9)); vi.advanceTimersByTime(STAY_MS); expect(p.classList.contains('is-new')).toBe(false); expect(t.say()).toBe('ba');
    expect([...t.root.querySelectorAll('.s-line')].map(x => x.lastElementChild!.textContent)).toEqual(['một', 'hai']); t.send(L(3, 'ba', 'them', 'Sakura', 9)); expect(t.now()[1]).toBe('Sakura 00:09');
  });
});

describe('có dịch (#287, #328 mảnh 6)', () => {
  const tr = (id: number, text: string, more: Partial<PopupLine> = {}): PopupLine => ({ ...line(id, text), voice: 'them', who: 'Others', ...more });
  const orig = (t: ReturnType<typeof setup>) => t.q('[data-orig]')!.textContent;
  it('câu gốc hiện trước cùng "Translating…", bản dịch thay chỗ khi tới, câu gốc lên trên; bản dịch đứng đủ STAY_MS; lỗi thì câu gốc ở lại', () => {
    const t = setup(); t.show({ ...BAR, tr: true }); expect(t.q('.is-card.is-tr')).toBeTruthy(); t.sendRaw([tr(1, 'Hello.', { wait: true })]); expect([t.say(), orig(t)]).toEqual(['Hello.', 'Translating…']);
    vi.advanceTimersByTime(STAY_MS); t.sendRaw([tr(1, 'Hello.', { tr: 'Xin chào.' })]); expect([t.say(), orig(t)]).toEqual(['Xin chào.', 'Hello.']);
    const two = [tr(1, 'Hello.', { tr: 'Xin chào.' }), tr(2, 'Bye.', { wait: true })]; t.sendRaw(two); expect(t.say()).toBe('Xin chào.'); vi.advanceTimersByTime(STAY_MS); expect([t.say(), orig(t)]).toEqual(['Bye.', 'Translating…']);
    t.sendRaw([two[0]!, tr(2, 'Bye.')]); expect([t.say(), orig(t)]).toEqual(['Bye.', '']);
  });
  it('tấm cao: các câu trước có câu gốc cỡ nhỏ trên bản dịch; escape cả hai; không bật dịch thì không có dòng câu gốc', () => {
    const X = '<img src=x>'; const t = setup(); t.show({ ...BAR, tr: true }); t.sendRaw([tr(1, 'One.' + X, { tr: 'Một.' + X }), tr(2, 'Two.')]); t.q('[data-grip]')!.click(); const row = t.q('.s-line')!;
    expect(row.querySelector('.s-src')!.textContent).toBe('One.' + X); expect(row.querySelector(':scope > :last-child')!.textContent).toBe('Một.' + X); expect(t.root.querySelector('img')).toBeNull();
    const u = setup(); u.show(BAR); u.lines('Hi.'); expect(u.q('[data-orig]')).toBeNull(); expect(u.q('.is-tr')).toBeNull();
  });
});
