import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';

/* #266 Vòng đời tự chụp slide (src/media/auto-shot.ts) với bridge, luồng hình và kho ảnh giả. Việc so khung do slide-watch.test.ts kiểm;
   ở đây mỗi nhịp trả quyết định đặt sẵn trong verdicts. */
const watch = vi.hoisted(() => ({ verdicts: [] as any[], pushed: 0, rests: 0, made: 0, undone: [] as number[], limited: false }));
vi.mock('../../src/media/slide-watch', async orig => ({
  ...(await orig<typeof import('../../src/media/slide-watch')>()),
  createSlideWatch: () => { watch.made++; return { push: () => { watch.pushed++; return watch.verdicts.shift() || { do: 'skip' }; }, rest: () => { watch.rests++; }, undo: (i: number) => { watch.undone.push(i); }, limited: () => watch.limited }; },
}));
const { recCfg } = await import('../../src/config/recording');
const { rec, replaceState, state } = await import('../../src/core/state');
const { MediaDB } = await import('../../src/data/media-db');
const { fresh } = await import('../../src/data/store');
const { stopNoteFiles, useNoteFiles } = await import('../../src/data/notes-store');
const { onContentClick } = await import('../../src/events/content');
const { AUTO_MAX_BYTES, AUTO_MAX_SHOTS, autoShotButton, autoShotOn, autoShotRecStarted, autoShotRecStopped, toggleAutoShot } = await import('../../src/media/auto-shot');
const { resetShotOcr } = await import('../../src/media/ocr');
const { addShot, removeShots, replaceShot } = await import('../../src/media/store');
const { confirmClearAuto, confirmDeleteShot, previewHtml } = await import('../../src/media/view');
const { closeModal } = await import('../../src/overlays/modal');
const { recStop } = await import('../../src/recording/capture');
type Note = import('../../src/data/types').Note;

const N = (o: Partial<Note> = {}): Note => ({ id: 'n', title: 'Họp', date: '2026-10-02', start: '', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...o } as Note);
const WIN = { id: 'window:42:0', name: 'Zoom Meeting', kind: 'window', thumb: 'data:,' };
let db: Map<string, any>; let api: any; let ocr: any; let track: any; let gdm: any; let size: number; let frames: number;
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const ticks = async (n: number) => { for (let i = 0; i < n; i++) { frames++; vi.advanceTimersByTime(1000); await settle(); } };
const shots = () => state.notes[0].shots || [];
const card = () => document.querySelector<HTMLButtonElement>('.cap-src');
const click = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; onContentClick({ target: d.firstElementChild } as any); };
/** Bật tự chụp và chọn cửa sổ */
async function start() { const p = toggleAutoShot('n'); await settle(); card()!.click(); await settle(); vi.advanceTimersByTime(200); await p; await settle(); }

/** Chờ tới khi luồng hình đã được xin */
const opened = async () => { for (let i = 0; i < 50 && !gdm.mock.calls.length; i++) await settle(); await settle(); };

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.notes = [N()]; resetShotOcr();
  Object.assign(watch, { verdicts: [], pushed: 0, rests: 0, made: 0, undone: [], limited: false });
  Object.assign(rec, { active: true, paused: false, noteId: 'n', seconds: 60, mode: 'sample' });
  db = new Map(); size = 1000; frames = 1;
  vi.spyOn(MediaDB, 'get').mockImplementation(async id => db.get(id));
  vi.spyOn(MediaDB, 'put').mockImplementation(async r => { db.set(r.id, r); });
  vi.spyOn(MediaDB, 'del').mockImplementation(async id => { db.delete(id); });
  ocr = vi.fn(async () => ({ ok: true, text: 'Doanh thu' }));
  api = { sources: vi.fn(async () => ({ ok: true, sources: [{ ...WIN, id: 'screen:1:0', name: 'Screen', kind: 'screen' }, { ...WIN, id: 'window:7:0', name: 'Tawny', own: true }, WIN], chosen: null })), choose: vi.fn(async () => true), arm: vi.fn(async () => true), visible: vi.fn(async () => true) };
  (window as any).tawny = { platform: 'darwin', capture: api, ocr };
  track = Object.assign(new EventTarget(), { stop: vi.fn(), readyState: 'live', getSettings: () => ({ displaySurface: 'window' }) });
  gdm = vi.fn(async () => ({ getTracks: () => [track], getVideoTracks: () => [track] }));
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia: gdm } });
  const V = HTMLVideoElement.prototype as any;
  vi.spyOn(V, 'play').mockResolvedValue(undefined);
  for (const [k, v] of Object.entries({ videoWidth: 1920, videoHeight: 1080 })) Object.defineProperty(V, k, { configurable: true, get: () => v });
  Object.defineProperty(V, 'srcObject', { configurable: true, writable: true, value: null });
  V.getVideoPlaybackQuality = () => ({ totalVideoFrames: frames });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(320 * 180 * 4) }) })) as any);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: any, cb: any, type: any) { const b = new Blob(['x'], { type }); Object.defineProperty(b, 'size', { value: size }); b.arrayBuffer = async () => new ArrayBuffer(1); cb(b); });
});
afterEach(() => { autoShotRecStopped(); closeModal(true); delete (window as any).tawny; Object.assign(rec, { active: false, noteId: null, mode: null }); vi.restoreAllMocks(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('chọn cửa sổ', () => {
  it('mặc định tắt; chưa chọn cửa sổ thì không mở luồng hình; huỷ thì không chụp, không báo lỗi', async () => {
    expect(recCfg().autoShot).toBe(false);
    autoShotRecStarted('n'); await settle(); expect(modalTitle()).toBeNull();
    const p = toggleAutoShot('n'); await settle();
    expect(modalTitle()).toBe('Choose the meeting window');
    // Chỉ có cửa sổ, kèm lời nhắc báo mọi người trước khi chụp
    expect([...document.querySelectorAll<HTMLElement>('.cap-src')].map(b => b.dataset.capSrc)).toEqual(['window:42:0']);
    expect(document.querySelector('.detect-consent')!.textContent).toContain('Remember to tell everyone');
    closeModal(true); await p;
    expect(gdm).not.toHaveBeenCalled(); expect(autoShotOn()).toBe(false); expect(toasts()).toEqual([]);
  });
  it('chọn cửa sổ: dành đúng cửa sổ, xin luồng chỉ hình, không đổi nguồn chụp tay', async () => {
    await start();
    expect(api.arm).toHaveBeenCalledWith('window:42:0'); expect(api.choose).not.toHaveBeenCalled();
    expect(gdm.mock.calls[0][0]).toMatchObject({ audio: false, video: { frameRate: { max: 2 } } });
    expect(autoShotOn()).toBe(true);
  });
  it('mở luồng hình lỗi: bỏ cửa sổ đã dành, để lần chụp tay sau không lấy nhầm', async () => {
    gdm.mockRejectedValueOnce(new Error('NotAllowedError')); await start();
    expect(autoShotOn()).toBe(false); expect(api.arm.mock.calls.map((c: any[]) => c[0])).toEqual(['window:42:0', null]);
  });
  it('cửa sổ thu nhỏ ngay sau khi chọn (play() không xong): quá 10 giây thì đóng luồng, báo lỗi, mở lại được', async () => {
    vi.mocked(HTMLVideoElement.prototype.play).mockReturnValueOnce(new Promise(() => {})); const p = start(); await opened();
    vi.advanceTimersByTime(9500); await settle(); expect(track.stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600); await p; expect(track.stop).toHaveBeenCalled(); expect(autoShotOn()).toBe(false); expect(toasts()[0]).toContain('Could not capture slides');
    await start(); expect(autoShotOn()).toBe(true);
  });
  it('dừng ghi khi play() chưa xong: đóng luồng ngay, không báo lỗi; ghi lại cùng ghi chú thì không dính lần mở cũ', async () => {
    let done: () => void = () => {}; vi.mocked(HTMLVideoElement.prototype.play).mockReturnValueOnce(new Promise<void>(res => { done = res; }));
    const p = start(); await opened();
    recStop('user', { silentReview: true }); expect(track.stop).toHaveBeenCalledTimes(1); Object.assign(rec, { active: true, noteId: 'n', mode: 'sample' });
    done(); await p; expect(autoShotOn()).toBe(false); expect(toasts().join()).not.toContain('Could not capture');
    await start(); expect(autoShotOn()).toBe(true);
  });
  it('dừng ghi rồi ghi lại cùng ghi chú khi getDisplayMedia chưa trả luồng: luồng tới muộn bị đóng', async () => {
    let give: (v: any) => void = () => {}; gdm.mockReturnValueOnce(new Promise(res => { give = res; }));
    const p = start(); await opened();
    recStop('user', { silentReview: true }); Object.assign(rec, { active: true, noteId: 'n', mode: 'sample' });
    give({ getTracks: () => [track], getVideoTracks: () => [track] }); await p; expect(autoShotOn()).toBe(false); expect(track.stop).toHaveBeenCalled();
  });
  it('nhận cả màn hình thay cho cửa sổ thì không chụp', async () => {
    track.getSettings = () => ({ displaySurface: 'monitor' });
    await start(); expect(autoShotOn()).toBe(false); expect(track.stop).toHaveBeenCalled(); expect(toasts()[0]).toContain('Could not capture slides');
  });
  it('dừng ghi trong lúc hộp chọn đang mở: không mở luồng hình', async () => {
    const p = toggleAutoShot('n'); await settle(); Object.assign(rec, { active: false, noteId: null });
    card()!.click(); await settle(); vi.advanceTimersByTime(200); await p;
    expect(gdm).not.toHaveBeenCalled(); expect(autoShotOn()).toBe(false);
  });
  it('bật ở Cài đặt: bắt đầu ghi là hỏi cửa sổ; đang mở hộp khác thì không chen vào', async () => {
    recCfg().autoShot = true; expect(autoShotButton('n')).toMatchObject({ shown: true, on: false });
    autoShotRecStarted('n'); await settle(); expect(modalTitle()).toBe('Choose the meeting window');
    expect(gdm).not.toHaveBeenCalled(); closeModal(true); await settle();
    document.querySelector('#modal-root')!.innerHTML = '<div></div>'; api.sources.mockClear();
    autoShotRecStarted('n'); await settle(); expect(api.sources).not.toHaveBeenCalled();
  });
  it('bấm hai lần liền: chỉ mở một hộp chọn, một luồng hình', async () => {
    const a = toggleAutoShot('n'); const b = toggleAutoShot('n'); await settle(); expect(api.sources).toHaveBeenCalledTimes(1);
    card()!.click(); await settle(); vi.advanceTimersByTime(200); await Promise.all([a, b]); expect(gdm).toHaveBeenCalledTimes(1);
  });
  it('bản web (không có bridge): không có nút, không chạy', async () => {
    delete (window as any).tawny; recCfg().autoShot = true;
    expect(autoShotButton('n').shown).toBe(false); await toggleAutoShot('n'); expect(gdm).not.toHaveBeenCalled();
  });
});

describe('giữ ảnh', () => {
  it('ảnh tự chụp có cờ auto, mốc lùi về lúc slide hiện, không toast; nút hiện số ảnh', async () => {
    await start(); watch.verdicts = [{ do: 'keep' }]; await ticks(1);
    expect(shots()).toEqual([{ id: expect.any(String), t: 56, auto: true }]);
    expect(db.size).toBe(1); expect(toasts()).toEqual([]); expect(autoShotButton('n').label).toBe('Capturing slides · 1');
  });
  it('slide hiện thêm dòng: thay ảnh, giữ mốc cũ, xoá ảnh cũ khỏi kho; chỉ đọc chữ của bản cuối', async () => {
    await start(); watch.verdicts = [{ do: 'keep' }]; await ticks(1); const first = shots()[0].id;
    rec.seconds = 80; watch.verdicts = [{ do: 'replace', index: 0 }]; await ticks(1);
    expect(shots()).toHaveLength(1); expect(shots()[0]).toMatchObject({ t: 56, auto: true }); expect(shots()[0].id).not.toBe(first);
    expect([...db.keys()]).toEqual([shots()[0].id]); expect(ocr).not.toHaveBeenCalled();
    watch.verdicts = [{ do: 'keep' }]; await ticks(1); await settle();
    expect(ocr).toHaveBeenCalledTimes(1); expect(shots().map(s => s.text)).toEqual(['Doanh thu', undefined]);
    recStop('user', { silentReview: true }); await settle(); expect(shots().map(s => s.text)).toEqual(['Doanh thu', 'Doanh thu']);
  });
  it('người dùng đã xoá ảnh của slide đang chiếu: slide đó hiện thêm dòng cũng không lưu lại', async () => {
    await start(); watch.verdicts = [{ do: 'keep' }]; await ticks(1);
    removeShots(state.notes[0], () => true); await settle();
    watch.verdicts = [{ do: 'replace', index: 0 }]; await ticks(1);
    expect(shots()).toEqual([]); expect(db.size).toBe(0); expect(autoShotOn()).toBe(true);
  });
  it('tối đa AUTO_MAX_SHOTS ảnh: dừng, báo một lần, bật lại không chụp thêm', async () => {
    await start(); watch.verdicts = Array.from({ length: AUTO_MAX_SHOTS + 20 }, () => ({ do: 'keep' })); await ticks(AUTO_MAX_SHOTS + 20);
    expect(shots()).toHaveLength(AUTO_MAX_SHOTS); expect(autoShotOn()).toBe(false); expect(autoShotButton('n').label).toBe(`Slide limit reached · ${AUTO_MAX_SHOTS}`);
    gdm.mockClear(); await toggleAutoShot('n'); await settle(); expect(modalTitle()).toBeNull(); expect(gdm).not.toHaveBeenCalled();
  });
  it('tối đa AUTO_MAX_BYTES: ảnh làm vượt thì không lưu', async () => {
    size = AUTO_MAX_BYTES * 0.4; await start(); watch.verdicts = [{ do: 'keep' }, { do: 'keep' }, { do: 'keep' }]; await ticks(3);
    expect(shots()).toHaveLength(2); expect(autoShotOn()).toBe(false);
  });
  it('một lần lưu lỗi: slide-watch quên slide đó để chụp lại; lần sau lưu được', async () => {
    await start(); vi.mocked(MediaDB.put).mockRejectedValueOnce(new Error('busy')); watch.verdicts = [{ do: 'keep' }, { do: 'keep' }, { do: 'keep' }]; await ticks(1);
    expect(autoShotOn()).toBe(true); expect(shots()).toEqual([]); expect(watch.undone).toEqual([0]);
    await ticks(2); expect(shots()).toHaveLength(2); expect(watch.undone).toEqual([0]); expect(toasts()).toEqual([]);
    vi.mocked(MediaDB.put).mockRejectedValueOnce(new Error('busy')); watch.verdicts = [{ do: 'replace', index: 2 }]; await ticks(1); expect(watch.undone).toEqual([0, 2]); expect(shots()).toHaveLength(2);
  });
  it('ba lần liền không lưu được ảnh: dừng tự chụp, bản ghi vẫn chạy', async () => {
    await start(); vi.spyOn(MediaDB, 'put').mockRejectedValue(new Error('quota')); watch.verdicts = [{ do: 'keep' }, { do: 'keep' }, { do: 'keep' }]; await ticks(2);
    expect(autoShotOn()).toBe(true); await ticks(1);
    expect(autoShotOn()).toBe(false); expect(rec.active).toBe(true); expect(shots()).toEqual([]);
  });
});

describe('tạm dừng, dừng, cửa sổ đóng hay thu nhỏ', () => {
  it('tạm dừng ghi: không xem khung nào; ghi tiếp thì xem lại', async () => {
    await start(); await ticks(2); const was = watch.pushed; const rests = watch.rests; rec.paused = true; await ticks(10);
    // rest(): ghi tiếp thì khung phải đứng yên lại từ đầu, không nối với khung trước lúc tạm dừng
    expect(watch.pushed).toBe(was); expect(watch.rests).toBe(rests + 10); expect(autoShotButton('n').label).toBe('Slide capture paused · 0');
    rec.paused = false; await ticks(2); expect(watch.pushed).toBe(was + 2);
  });
  it('dừng ghi: dừng luồng hình ngay, không chờ nhịp kế tiếp', async () => {
    await start(); recStop('user', { silentReview: true });
    expect(track.stop).toHaveBeenCalled(); expect(autoShotOn()).toBe(false);
  });
  it('dừng ghi trong lúc đang nén ảnh: ảnh đó không được lưu', async () => {
    await start(); let done: (b: Blob) => void = () => {};
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(((cb: any) => { done = cb; }) as any);
    watch.verdicts = [{ do: 'keep' }]; await ticks(1); recStop('user', { silentReview: true }); done(new Blob(['x'], { type: 'image/jpeg' })); await settle();
    expect(shots()).toEqual([]); expect(db.size).toBe(0);
  });
  it('tắt trong lúc đang nén ảnh rồi bật lại: slide đó được chụp lại', async () => {
    await start(); let done: (b: Blob) => void = () => {};
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementationOnce(((cb: any) => { done = cb; }) as any);
    watch.verdicts = [{ do: 'keep' }]; await ticks(1); await toggleAutoShot('n'); done(new Blob(['x'], { type: 'image/jpeg' })); await settle();
    expect(shots()).toEqual([]); expect(watch.undone).toEqual([0]);
  });
  it('dừng ghi trong lúc đang ghi ảnh vào kho: ảnh được giữ và được đọc chữ', async () => {
    await start(); let done: () => void = () => {};
    vi.mocked(MediaDB.put).mockImplementationOnce(rec => new Promise<any>(res => { done = () => { db.set(rec.id, rec); res(undefined); }; }));
    watch.verdicts = [{ do: 'keep' }]; await ticks(1); recStop('user', { silentReview: true }); done(); await settle();
    expect(shots()).toHaveLength(1); expect(ocr).toHaveBeenCalledTimes(1);
  });
  it('cửa sổ đóng hay mất quyền: dừng, báo, không mở lại luồng nào, bản ghi vẫn chạy', async () => {
    await start(); track.dispatchEvent(new Event('ended')); const said = toasts(); await ticks(10);
    expect(autoShotOn()).toBe(false); expect(gdm).toHaveBeenCalledTimes(1); expect(rec.active).toBe(true);
    expect(autoShotButton('n').label).toBe('Slide capture stopped · 0'); expect(said).toHaveLength(1); expect(said[0]).toContain('The recording continues');
  });
  it('cửa sổ thu nhỏ (không có khung mới, không còn trong danh sách): chờ; có khung mới thì chụp tiếp', async () => {
    await start(); await ticks(1); api.visible.mockResolvedValue(false);
    const still = async (n: number) => { for (let i = 0; i < n; i++) { vi.advanceTimersByTime(1000); await settle(); } };
    await still(5); expect(autoShotButton('n').label).toBe('Waiting for the window · 0');
    const was = watch.pushed; await still(5); expect(watch.pushed).toBe(was); expect(autoShotOn()).toBe(true);
    await ticks(1); expect(autoShotButton('n').label).toBe('Capturing slides · 0'); expect(watch.pushed).toBe(was + 1);
  });
  it('tạm dừng hay tắt trong lúc đang hỏi cửa sổ còn thấy không: không xem khung đó', async () => {
    await start(); await ticks(1); let answer: (v: boolean) => void = () => {};
    const quiet = async () => { for (let i = 0; i < 5; i++) { vi.advanceTimersByTime(1000); await settle(); } };
    api.visible.mockReturnValueOnce(new Promise(res => { answer = res; })); await quiet(); const was = watch.pushed; watch.verdicts = [{ do: 'keep' }];
    rec.paused = true; answer(true); await settle(); expect(watch.pushed).toBe(was); expect(shots()).toEqual([]);
  });
  it('đã đủ ảnh giống hình camera: nút nói rõ, có slide lại thì trở về đang chụp', async () => {
    await start(); watch.limited = true; await ticks(1); expect(autoShotButton('n')).toMatchObject({ on: true, label: 'Skipping camera video · 0' });
    watch.limited = false; await ticks(1); expect(autoShotButton('n').label).toBe('Capturing slides · 0');
  });
  it('slide đứng yên không gửi khung mới nhưng cửa sổ còn đó: vẫn xem', async () => {
    await start(); for (let i = 0; i < 12; i++) { vi.advanceTimersByTime(1000); await settle(); }
    expect(api.visible).toHaveBeenCalled(); expect(watch.pushed).toBe(12); expect(autoShotButton('n').label).toBe('Capturing slides · 0');
  });
  it('tắt rồi bật lại trong cùng bản ghi: giữ trí nhớ; bản ghi mới thì quên', async () => {
    await start(); await toggleAutoShot('n'); expect(autoShotOn()).toBe(false); await start(); expect(watch.made).toBe(1);
    recStop('user', { silentReview: true }); Object.assign(rec, { active: true, noteId: 'n', mode: 'sample' }); await start(); expect(watch.made).toBe(2);
  });
});

describe('thanh ghi âm ở màn khác', () => {
  it('hiện nút và số ảnh, cập nhật tại chỗ; trình đọc màn hình đọc được trạng thái', async () => {
    const { renderRecbar } = await import('../../src/shell'); const bar = () => document.querySelector<HTMLElement>('.recbar .rec-auto')!;
    state.settings.onboarded = true; location.hash = '#/notes'; renderRecbar(); expect(bar().hidden).toBe(true);
    await start(); watch.verdicts = [{ do: 'keep' }]; await ticks(1);
    expect(bar().hidden).toBe(false); expect(bar().getAttribute('aria-pressed')).toBe('true'); expect(bar().getAttribute('aria-label')).toBe('Capturing slides · 1'); expect(bar().title).toBe('Capturing slides · 1'); expect(bar().querySelector('.rec-auto-n')!.textContent).toBe('1');
    expect(bar().closest('[aria-live]')).toBeNull();
  });
  it('chưa bật, đang chụp, tạm nghỉ, đã tắt, đã dừng: phần nhìn thấy ở dạng gọn khác nhau; bấm tắt thì có thông báo', async () => {
    const { renderRecbar } = await import('../../src/shell'); state.settings.onboarded = true; recCfg().autoShot = true; location.hash = '#/notes'; renderRecbar();
    const b = () => document.querySelector<HTMLElement>('.recbar .rec-auto')!; const look = () => `${b().querySelector('use')!.getAttribute('href')} ${b().querySelector('.rec-auto-n')!.textContent}`;
    const seen = [look()]; await start(); seen.push(look());
    rec.paused = true; await ticks(1); seen.push(look()); rec.paused = false; await ticks(1); expect(look()).toBe(seen[1]);
    b().dataset.note = 'n'; await toggleAutoShot('n'); seen.push(look()); expect(toasts().at(-1)).toContain('Stopped capturing slides'); expect(b().title).toBe('Slide capture off · 0');
    await start(); track.dispatchEvent(new Event('ended')); seen.push(look());
    expect(new Set(seen).size).toBe(5); const painted = b().outerHTML; renderRecbar(); expect(b().outerHTML).toBe(painted);
  });
});

describe('xoá ảnh', () => {
  const img = () => new Blob(['x'], { type: 'image/png' });
  it('xoá mọi ảnh tự chụp: ảnh chụp tay và clip còn nguyên; chữ và phần tóm tắt dở đi theo', async () => {
    const n = state.notes[0]; const mine = await addShot('n', img(), 3, ''); await settle(); await addShot('n', img(), 5, '', true); await addShot('n', img(), 9, '', true);
    n.shots![1].text = 'BÍ MẬT'; n.chunkCache = { a: 'BÍ MẬT' };
    document.querySelector('#view')!.innerHTML = previewHtml(n); expect(document.querySelector('.media-auto')!.textContent).toContain('2 slides captured automatically');
    click('<button data-action="shots-auto-clear" data-note="n"></button>');
    expect(shots()).toHaveLength(3);
    document.querySelector<HTMLButtonElement>('[data-action="confirm-ok"]')!.click(); await settle();
    expect(shots().map(s => s.id)).toEqual([mine]); expect([...db.keys()]).toEqual([mine]); expect(JSON.stringify(n)).not.toContain('BÍ MẬT');
    expect(previewHtml(n)).not.toContain('media-auto');
  });
  it('xoá một ảnh: hỏi trước, chỉ ảnh đó mất; ảnh mà ghi chú nhân bản còn dùng thì file còn trong kho', async () => {
    const a = (await addShot('n', img(), 3, ''))!; const b = (await addShot('n', img(), 5, '', true))!;
    state.notes.push(N({ id: 'copy', shots: [{ id: b, t: 5, auto: true }] }));
    click(`<button data-action="shot-del" data-note="n" data-id="${b}"></button>`); expect(modalTitle()).toBe('Delete this image?');
    document.querySelector<HTMLButtonElement>('[data-action="confirm-ok"]')!.click(); await settle();
    expect(shots().map(s => s.id)).toEqual([a]); expect(db.has(b)).toBe(true);
  });
  const jpg = () => new Blob(['x'], { type: 'image/jpeg' });
  const ok = () => document.querySelector<HTMLElement>('[data-action="confirm-ok"]')!.click();
  const view = async () => { const { render } = await import('../../src/router'); state.settings.onboarded = true; location.hash = '#/note/n'; render(); };
  it('ảnh được thay bằng bản mới trong lúc hộp hỏi đang mở: bấm Xoá vẫn xoá đúng slide đó', async () => {
    state.notes[0].shots = [{ id: 'm-a', t: 1, auto: true }, { id: 'm-b', t: 2, auto: true }]; db.set('m-a', {}); db.set('m-b', {});
    const a2 = await replaceShot('n', 'm-a', jpg(), () => ''); confirmDeleteShot(state.notes[0], a2!);
    const a3 = await replaceShot('n', a2!, jpg(), () => ''); expect(shots()[0]).toMatchObject({ id: a3, slide: 'm-a' });
    ok(); await settle(); expect(shots().map(s => s.id)).toEqual(['m-b']); expect(db.has(a3!)).toBe(false); expect(toasts().at(-1)).toBe('Deleted.');
  });
  it('xoá xong focus nút xoá của ảnh kế tiếp, rồi ảnh trước, hết ảnh thì ô ghi chú', async () => {
    state.notes[0].shots = ['a', 'b', 'c'].map((x, i) => ({ id: 'm-' + x, t: i, ...(x === 'b' ? { auto: true as const } : {}) })); Object.assign(rec, { active: false, noteId: null }); await view();
    const del = (id: string) => { const b = document.querySelector<HTMLElement>(`[data-action="shot-del"][data-id="${id}"]`)!; b.focus(); confirmDeleteShot(state.notes[0], id); ok(); return (document.activeElement as HTMLElement).dataset.id || document.activeElement!.id; };
    expect(del('m-b')).toBe('m-c'); expect(del('m-c')).toBe('m-a'); expect(del('m-a')).toBe('notes-area');
    state.notes[0].shots = [{ id: 'm-x', t: 1, auto: true }, { id: 'm-y', t: 2 }]; await view(); confirmClearAuto(state.notes[0]); ok(); expect((document.activeElement as HTMLElement).dataset.id).toBe('m-y');
  });
  it('thay ảnh mà ghi chú chưa lưu được xuống đĩa: giữ ảnh cũ trong kho', async () => {
    state.notes[0].shots = [{ id: 'm-a', t: 1, auto: true }]; db.set('m-a', {});
    const broken = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(await replaceShot('n', 'm-a', new Blob(['x'], { type: 'image/jpeg' }), () => '')).toBeTruthy(); await vi.advanceTimersByTimeAsync(3000); await settle();
    expect(db.has('m-a')).toBe(true); broken.mockRestore();
  });
  it('kho dạng file: lô ghi chú không xuống được đĩa thì giữ ảnh cũ; ghi được thì xoá', async () => {
    let ok = false; (window as any).tawny.notes = { write: async () => ok, writeSync: () => ok };
    state.notes[0].shots = [{ id: 'm-a', t: 1, auto: true }]; db.set('m-a', {}); useNoteFiles(state.notes);
    const jpeg = () => new Blob(['x'], { type: 'image/jpeg' });
    try {
      const b = await replaceShot('n', 'm-a', jpeg(), () => ''); await settle(); expect(b).toBeTruthy(); expect(db.has('m-a')).toBe(true);
      ok = true; await replaceShot('n', b!, jpeg(), () => ''); await settle(); expect(db.has(b!)).toBe(false);
    } finally { stopNoteFiles(); }
  });
  it('replaceShot không thay ảnh chụp tay; ghi chú bị xoá giữa chừng thì không để lại file', async () => {
    const a = (await addShot('n', img(), 3, ''))!; expect(await replaceShot('n', a, img(), () => '')).toBeNull(); expect([...db.keys()]).toEqual([a]);
    const b = (await addShot('n', img(), 5, '', true))!;
    vi.spyOn(MediaDB, 'put').mockImplementation(async r => { db.set(r.id, r); state.notes = []; });
    expect(await replaceShot('n', b, img(), () => '')).toBeNull(); expect([...db.keys()].sort()).toEqual([a, b].sort());
  });
});
