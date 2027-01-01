import { freezeTime, mem, mountApp, modalTitle, toasts } from './helpers/env';
import { fakeSysPort, type FakeSysPort } from './helpers/sysaudio';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, FakeMediaRecorder, fakeStream, installMedia, type FakeStream, type MediaEnv } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { det, meet, onDeviceChange } from '../../src/detect';
import { comp, companionDone, FRONT_MS, setFront, trayCompanion } from '../../src/detect/companion';
import { onClick } from '../../src/events/click';
import { closeModal } from '../../src/overlays/modal';
import type { PopupAction, PopupView, SysAudioProbe } from '../../src/platform/bridge';
import { media, recStart, recStop, recTogglePause } from '../../src/recording/capture';
import { listMics, micDevice, perm } from '../../src/recording/devices';
import { sysProbe } from '../../src/recording/sys-perm';
import { render } from '../../src/router';

/* #361: micro bị ngắt giữa chừng. Đang thu người khác thì ghi tiếp họ và báo ở cả hai cửa sổ; không thì dừng, cửa sổ nổi nói lý do.
   #360: kênh người khác im 1 phút thì cửa sổ nổi cũng báo. Helper, micro, cửa sổ nổi giả; đồng hồ giả. */

const db = vi.hoisted(() => new Map());
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(db) }));

class Worklet {
  static last: Worklet | null = null;
  sound = { level: 0 }; port = { postMessage: vi.fn(), close: vi.fn() }; disconnect = vi.fn();
  constructor(_c: any, public name: string) { if (name === 'tawny-sysaudio') Worklet.last = this; }
  connect(node: any) { if (node.sources) node.sources.push(this.sound); if (node.merger) node.inputs.push([1, this]); }
}
class Ctx extends FakeAudioContext {
  sampleRate = 48000; audioWorklet = { addModule: async () => {} }; merger: any = null;
  createChannelMerger() { this.merger = { merger: true, inputs: [] as [number, any][], connect() {} }; return this.merger; }
  createMediaStreamSource(stream: any) {
    const to: any[] = [];
    return {
      connect: (node: any, _out = 0, ch = 0) => { to.push(node); if (node.sources) node.sources.push(stream); if (node.merger) node.inputs.push([ch, stream]); },
      disconnect: () => { for (const n of to) { if (n.sources) n.sources = n.sources.filter((s: any) => s !== stream); if (n.merger) n.inputs = n.inputs.filter((x: any) => x[1] !== stream); } },
    } as any;
  }
}
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const click = (sel: string) => { const b = $(sel); expect(b, sel).not.toBeNull(); onClick({ target: b, preventDefault() {} } as any); };
const tick = (ms = 20) => vi.advanceTimersByTimeAsync(ms);
const GRANTED: SysAudioProbe = { ok: true, permission: 'granted' }; const PROMPT: SysAudioProbe = { ok: true, permission: 'prompt' };

/** Tin helper gửi trước khi đồ thị âm thanh nghe port: nằm chờ ở port */
/** Helper dừng trước khi trang đăng ký nhận tin */
let early = false;
let env: MediaEnv; let api: any; let port: FakeSysPort; let probe: SysAudioProbe;
let view: PopupView | null = null; let act: (a: PopupAction) => void = () => {};
const bar = () => (view?.kind === 'bar' ? view : null); const after = () => (view?.kind === 'after' ? view : null);
const gone = () => $('#view [data-mic-gone]');

function note() { const n: any = blankNote('Họp nhóm'); state.notes.unshift(n); history.replaceState(null, '', '#/note/' + n.id); render(); return n; }
async function record(opts: any = {}) { const n = note(); const p = recStart(n.id, opts); await tick(2000); await p; expect(rec.active).toBe(true); return n; }
const mic = () => env.streams.at(-1)!;
/** Rút: track hết, thiết bị rời danh sách, rồi trình duyệt báo devicechange */
async function unplug(id = 'usb', s: FakeStream = media.stream) { env.devices = env.devices.filter(d => d.deviceId !== id); s.track.readyState = 'ended'; s.track.onended?.(); await onDeviceChange(); await tick(); }
async function plug(id = 'usb', label = `Micro ${id}`) { env.levels[id] ??= 0.05; env.devices.push({ deviceId: id, kind: 'audioinput', label, groupId: 'g' }); await onDeviceChange(); await tick(); }
/** Đang ở app khác, cửa sổ nổi đang hiện */
async function away() { setFront('hidden'); await tick(200); expect(view?.kind).toBe('bar'); }

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); probe = GRANTED; mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; Object.assign(recCfg(), { countdown: false, precheck: false, micId: 'usb', source: 'mic-tab' });
  Object.assign(rec, { active: false, starting: false, paused: false, noteId: null, seconds: 0, mode: null, other: '', otherWarn: false, micWarn: '', micGone: '' });
  Object.assign(ui, { current: null, scroll: {}, reviewing: null }); Object.assign(sysProbe, { res: null, at: 0, pending: null });
  if (comp.timer) clearInterval(comp.timer); if (comp.blur) clearTimeout(comp.blur);
  Object.assign(comp, { front: true, hidden: '', on: false, app: { id: '', name: '' }, after: null, last: null, timer: null, blur: null });
  Object.assign(det, { card: null, next: null, endTimer: null, popup: false, notice: false, hold: false, forced: false, end: '' }); meet.apps.clear();
  env = installMedia({ 'default': 0.05, 'usb': 0.05 }); (navigator.mediaDevices as any).getDisplayMedia = vi.fn(async () => { throw new Error('no'); });
  vi.stubGlobal('AudioContext', Ctx); vi.stubGlobal('AudioWorkletNode', Worklet);
  api = {
    probe: vi.fn(async () => probe), stop: vi.fn(async () => {}),
    start: vi.fn(async (onPort: any) => { port = fakeSysPort(); const on = port.onEnded; port.onEnded = f => { if (early) port.end(); on(f); }; onPort(port); return { ok: true, sampleRate: 48000 }; }),
  };
  view = null; early = false;
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper: null, openSysAudioSettings: vi.fn(async () => true), sysAudio: api, notify: vi.fn(),
    popup: { show: (v: PopupView) => { view = v; }, hide: () => { view = null; }, live() {}, lines() {}, notify() {}, openMain() {}, onAction: (cb: typeof act) => { act = cb; } } };
  await listMics(); perm.known = new Set(perm.devices.map((d: any) => d.deviceId));
});
afterEach(async () => {
  if (rec.active) recStop('user', { silentReview: true });
  closeModal(true); await tick(3000); delete (window as any).tawny; history.replaceState(null, '', '#/'); vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
});

describe('hai nguồn: micro bị ngắt thì ghi tiếp người khác', () => {
  it('cùng recorder, cùng ghi chú, đồng hồ chạy tiếp; file lưu có đủ thời lượng và hai kênh', async () => {
    const n = await record(); await tick(10_000); const r = FakeMediaRecorder.instances.at(-1)!; const at = rec.seconds;
    await unplug(); await tick(10_000);
    expect(rec).toMatchObject({ active: true, noteId: n.id, other: 'on', micGone: 'warn' }); expect(modalTitle()).toBeNull(); expect(rec.seconds).toBe(at + 10);
    expect(FakeMediaRecorder.instances.at(-1)).toBe(r); expect(r.state).toBe('recording'); expect(api.stop).not.toHaveBeenCalled();
    recStop('user', { silentReview: true }); await tick(50);
    expect(n.audio).toMatchObject({ duration: at + 10, channels: 'mic+system' }); expect(n.audio.micOnly).toBeUndefined();
    // Mỗi giây một mẩu 1 KB, cả trước và sau lúc ngắt
    expect(n.audio.size).toBeGreaterThanOrEqual((at + 10) * 1024);
  });
  it('cửa sổ chính báo ngay dưới tên ghi chú và trên thanh nổi ở màn khác; không còn thanh mức âm của micro', async () => {
    await record(); await unplug();
    expect(gone()!.textContent).toContain('Microphone disconnected'); expect(gone()!.textContent).toContain('only the other people'); expect(gone()!.getAttribute('role')).toBe('status');
    history.replaceState(null, '', '#/home'); render();
    expect($('#recbar-root [data-mic-gone].is-bar')).not.toBeNull(); expect([...document.querySelectorAll<HTMLElement>('#recbar-root .lvl')].map(x => x.dataset.ch)).toEqual(['sys']);
  });
  it('cửa sổ nổi báo khi app khác ở trước, và ở lại', async () => {
    await record(); await away(); expect(bar()).toMatchObject({ warn: '', other: 'on' });
    await unplug(); expect(bar()).toMatchObject({ warn: 'lost' }); await tick(120_000); expect(bar()).toMatchObject({ warn: 'lost' });
  });
  it('đang ở cửa sổ chính lúc mất micro: rời đi thì cửa sổ nổi vẫn báo', async () => { await record(); await unplug(); expect(view).toBeNull(); setFront('blur'); await tick(FRONT_MS + 50); expect(bar()).toMatchObject({ warn: 'lost' }); });
  it('đã ẩn cửa sổ nổi cho cuộc họp này: vẫn hiện để báo; ẩn lần nữa là đóng thông báo', async () => {
    await record(); await away(); act('hide'); expect(view).toBeNull();
    await unplug(); expect(bar()).toMatchObject({ warn: 'lost' });
    act('hide'); expect(view).toBeNull(); expect(rec.micGone).toBe('closed'); await tick(1000); expect(view).toBeNull(); expect(rec.active).toBe(true);
  });
  it('đóng ở cửa sổ nổi hay ở cửa sổ chính: cả hai cùng đóng, còn nhãn chỉ ghi người khác', async () => {
    for (const close of [() => act('warn-close'), () => click('[data-action="mic-gone-close"]')]) {
      env.devices = env.devices.filter(d => d.deviceId !== 'usb'); env.devices.push({ deviceId: 'usb', kind: 'audioinput', label: 'Micro usb', groupId: 'g' }); await listMics();
      setFront('front'); await record(); await away(); await unplug(); close();
      expect(gone()).toBeNull(); expect(bar()).toMatchObject({ warn: '', other: 'them' }); expect($('#view [data-only-others]')!.textContent).toBe('Only the other people are recorded'); expect($('#view [data-only-you]')).toBeNull();
      history.replaceState(null, '', '#/home'); render(); expect($('#recbar-root [data-only-others]')).not.toBeNull();
      recStop('user', { silentReview: true }); await tick(50);
    }
  });
  it('không báo thêm micro im lặng; cảnh báo im lặng đang hiện thì được thay', async () => {
    env.levels.usb = 0; await record(); await tick(5000); expect(rec.micWarn).toBe('zero');
    await unplug(); expect(rec.micWarn).toBe(''); await tick(90_000); expect(rec.micWarn).toBe(''); expect($('[data-mic-warn]')).toBeNull(); expect(bar()?.warn ?? 'lost').toBe('lost');
  });
  it('đang tạm dừng: vẫn tạm dừng và có thông báo; ghi tiếp thì ghi người khác', async () => {
    await record(); await away(); recTogglePause(); await unplug();
    expect(rec).toMatchObject({ active: true, paused: true, micGone: 'warn' }); expect(gone()).not.toBeNull(); expect(bar()).toMatchObject({ warn: 'lost' });
    recTogglePause(); await tick(3000); expect(FakeMediaRecorder.instances.at(-1)!.state).toBe('recording'); expect(rec.micGone).toBe('warn');
  });
});

describe('micro cắm lại', () => {
  it('đúng thiết bị cũ: nối vào kênh micro, thông báo tự ẩn, không báo "dùng từ lần ghi sau"', async () => {
    await record(); await away(); const old = mic(); await unplug(); const said = toasts().length;
    await plug(); expect(rec.micGone).toBe(''); expect(gone()).toBeNull(); expect(bar()).toMatchObject({ warn: '', other: 'on' });
    const now = mic(); expect(now).not.toBe(old); expect(media.stream).toBe(now); expect(old.track.stop).toHaveBeenCalled();
    expect(env.getUserMedia.mock.calls.at(-1)![0].audio.deviceId).toEqual({ exact: 'usb' });
    expect(media.ctx.merger.inputs.filter((x: any) => x[0] === 0)).toEqual([[0, now]]);
    for (const an of [media.micAnalyser, media.micLevel]) expect(an.sources).toEqual([now]);
    expect(media.analyser.sources).toContain(now); expect(toasts()).toHaveLength(said); expect(recCfg().micId).toBe('usb');
  });
  it('đã đóng thông báo rồi cắm lại: vẫn nối, nhãn chỉ ghi người khác mất', async () => { await record(); await unplug(); click('[data-action="mic-gone-close"]'); await plug(); expect(rec.micGone).toBe(''); expect($('#view [data-only-others]')).toBeNull(); });
  it('nối lại rồi mất lần nữa: báo lại; cắm lại lần nữa vẫn nối', async () => { await record(); await unplug(); await plug(); await unplug(); expect(rec).toMatchObject({ active: true, micGone: 'warn' }); await plug(); expect(rec.micGone).toBe(''); });
  it('nối lại rồi âm thanh máy dừng: ghi tiếp micro như thường', async () => { await record(); await unplug(); await plug(); port.end(); expect(rec).toMatchObject({ active: true, other: 'ended', micGone: '' }); });
  it('cắm micro khác: không chuyển sang, thông báo còn', async () => {
    await record(); await unplug(); const calls = env.getUserMedia.mock.calls.length; await plug('khac');
    expect(env.getUserMedia).toHaveBeenCalledTimes(calls); expect(rec.micGone).toBe('warn');
  });
  it('mở lại không được: thông báo còn, lần đổi thiết bị sau thử lại', async () => {
    await record(); await unplug(); env.getUserMedia.mockImplementationOnce(async () => { throw Object.assign(new Error('busy'), { name: 'NotReadableError' }); });
    await plug(); expect(rec.micGone).toBe('warn'); expect(rec.active).toBe(true);
    await onDeviceChange(); await tick(); expect(rec.micGone).toBe('');
  });
  it('danh sách đổi trong lúc lần mở đang hỏng: thử lại, không mất tin', async () => {
    await record(); await unplug(); let fail = (_: any) => {}; env.getUserMedia.mockImplementationOnce(() => new Promise((_r, no) => { fail = no; }));
    await plug(); await onDeviceChange(); expect(rec.micGone).toBe('warn'); fail(new Error('x')); await tick(); expect(rec.micGone).toBe('');
  });
  it('dừng ghi trong lúc micro đang mở lại: trả micro, bản ghi sau không bị đụng', async () => {
    await record(); await unplug(); let open = (_: any) => {}; env.getUserMedia.mockImplementationOnce(() => new Promise(r => { open = r; }));
    await plug(); recStop('user', { silentReview: true }); await tick(50); await record(); const now = media.stream;
    const late = fakeStream('usb', 0.05); open(late); await tick(); expect(late.track.readyState).toBe('ended'); expect(media.stream).toBe(now); expect(now.track.readyState).toBe('live');
  });
  it('micro lại bị rút trong lúc đang mở: không coi là đã nối', async () => {
    await record(); await unplug(); const late = fakeStream('usb', 0.05); late.track.readyState = 'ended'; env.getUserMedia.mockImplementationOnce(async () => late); await plug(); expect(rec.micGone).toBe('warn');
  });
  it('ghi bằng micro mặc định: nhận ra thiết bị thật theo tên track, không theo micro mặc định mới', async () => {
    env.devices = [{ deviceId: 'default', kind: 'audioinput', label: 'Default - Micro usb', groupId: 'g' }, { deviceId: 'usb', kind: 'audioinput', label: 'Micro usb', groupId: 'g' }, { deviceId: 'may', kind: 'audioinput', label: 'usb', groupId: 'h' }];
    await listMics(); perm.known = new Set(['default', 'usb', 'may']); const s = fakeStream('default', 0.05); (s.track as any).label = 'Default - Micro usb'; expect(micDevice(s as any)!.deviceId).toBe('usb');
    recCfg().micId = 'default'; env.getUserMedia.mockImplementationOnce(async () => { env.streams.push(s); return s; }); await record();
    env.devices[0].label = 'Default - usb'; await unplug('usb', s); expect(rec.micGone).toBe('warn'); await plug(); expect(rec.micGone).toBe(''); expect(mic().deviceId).toBe('usb'); expect(recCfg().micId).toBe('default');
  });
});

describe('luồng micro kết thúc mà thiết bị vẫn cắm', () => {
  const end = (s: FakeStream) => { s.track.readyState = 'ended'; s.track.onended?.(); };
  it('không có devicechange nào: tự thử mở lại một lần và nối tiếp', async () => { await record(); const old = mic(); end(old); expect(rec.micGone).toBe('warn'); await tick(); expect(rec.micGone).toBe(''); expect(media.stream).not.toBe(old); });
  it('mở được rồi lại ngắt: không lặp, thông báo ở lại; lần đổi thiết bị sau thì thử tiếp', async () => {
    await record(); end(mic()); await tick(); const calls = env.getUserMedia.mock.calls.length; end(mic()); await tick(5000);
    expect(rec.micGone).toBe('warn'); expect(env.getUserMedia).toHaveBeenCalledTimes(calls); await onDeviceChange(); await tick(); expect(rec.micGone).toBe('');
  });
});

describe('đang gõ ghi chú, đang hỏi kết thúc, đang ở màn khác', () => {
  it('thông báo hiện rồi ẩn: ô đang gõ giữ nguyên phần tử, chữ, con trỏ và focus', async () => {
    await record(); const area = $('#notes-area') as HTMLTextAreaElement; area.focus(); area.value = 'đang gõ dở'; area.setSelectionRange(4, 6);
    const same = () => { expect($('#notes-area')).toBe(area); expect(document.activeElement).toBe(area); expect([area.value, area.selectionStart, area.selectionEnd]).toEqual(['đang gõ dở', 4, 6]); };
    await unplug(); expect(gone()).not.toBeNull(); same(); await plug(); expect(gone()).toBeNull(); same();
  });
  it('đang hỏi cuộc họp đã kết thúc: bấm Ghi tiếp thì thông báo mất micro còn đó', async () => {
    await record(); await away(); det.end = 'Zoom'; render(); await tick(); await unplug(); expect(bar()).toMatchObject({ warn: 'lost' });
    act('keep'); await tick(); expect(bar()).toMatchObject({ warn: 'lost', end: '' }); expect(rec.active).toBe(true);
  });
  it('ở màn khác, người khác cũng im lặng: thanh nổi hiện cả hai', async () => {
    await record(); await unplug(); history.replaceState(null, '', '#/home'); render(); await tick(64_000);
    expect($('#recbar-root .rec-warns [data-mic-gone]')).not.toBeNull(); expect($('#recbar-root .rec-warns [data-other-warn]')).not.toBeNull();
  });
});

describe('không còn nguồn nào: dừng và nói lý do', () => {
  const lostView = async (n: any, st: string) => {
    expect(rec.active).toBe(false); expect(after()).toMatchObject({ state: st }); await tick(1500); expect(after()).toMatchObject({ state: st, kept: 'audio' }); expect(n.audio.size).toBeGreaterThan(0);
    await tick(10 * 60_000); expect(after()).toMatchObject({ state: st });
  };
  it('mất micro rồi âm thanh của máy dừng: lưu, cửa sổ nổi nói mất cả hai, hộp ở cửa sổ chính cũng nói', async () => {
    const n = await record(); await away(); await unplug(); await tick(5000); port.end();
    expect(modalTitle()).toBe('Recording stopped'); expect($('#modal-root')!.textContent).toContain('sound of the other people stopped'); await lostView(n, 'lost-both');
  });
  it('chỉ ghi micro: GA-20, cửa sổ nổi nói micro bị ngắt, không phải "đang viết"', async () => {
    recCfg().source = 'mic'; const n = await record(); await away(); await tick(5000); await unplug(); expect(modalTitle()).toBe('Microphone disconnected'); await lostView(n, 'lost-mic');
  });
  it('âm thanh của máy đã dừng từ trước (ended): như chỉ ghi micro', async () => { const n = await record(); await away(); port.end(); await unplug(); await lostView(n, 'lost-mic'); });
  it('chưa nghe thấy người khác lần nào (wait): dừng; vừa có tiếng mà chưa tới lần đo thì ghi tiếp', async () => {
    probe = PROMPT; recCfg().sysAskedOn = '2026-10-02'; const n = await record(); expect(rec.other).toBe('wait'); await away(); await unplug(); await lostView(n, 'lost-mic');
    act('later'); await plug(); setFront('front'); await record(); expect(rec.other).toBe('wait'); Worklet.last!.sound.level = 0.1; await unplug(); expect(rec).toMatchObject({ active: true, other: 'on', micGone: 'warn' });
  });
  it('đang tạm dừng: vẫn dừng và lưu phần đã ghi', async () => { recCfg().source = 'mic'; const n = await record(); await away(); await tick(4000); recTogglePause(); await unplug(); expect(rec.paused).toBe(false); await lostView(n, 'lost-mic'); });
  it('vừa rời cửa sổ chính, chưa đủ FRONT_MS: cửa sổ nổi vẫn báo', async () => { recCfg().source = 'mic'; const n = await record(); setFront('blur'); await tick(200); expect(view).toBeNull(); await unplug(); await lostView(n, 'lost-mic'); });
  it('người dùng đã ẩn cửa sổ nổi: vẫn báo', async () => { recCfg().source = 'mic'; const n = await record(); await away(); act('hide'); expect(view).toBeNull(); await unplug(); await lostView(n, 'lost-mic'); });
  it('đang ở cửa sổ chính: hộp thoại ở đó nói, rời đi không báo lại', async () => { recCfg().source = 'mic'; await record(); await unplug(); expect(modalTitle()).toBe('Microphone disconnected'); setFront('hidden'); await tick(3000); expect(view).toBeNull(); });
  it('kết quả chép lời xong sau đó không thay lý do; Để sau thì đóng, menu biểu tượng vẫn mở được ghi chú', async () => {
    recCfg().source = 'mic'; const n = await record(); await away(); await unplug(); await tick(1500);
    expect(companionDone(n, 'transcript')).toBe(false); expect(after()).toMatchObject({ state: 'lost-mic' }); act('later'); expect(view).toBeNull(); expect(trayCompanion().last).toBe('transcript');
  });
  it('người dùng tự dừng khi đang mất micro: kết thúc bình thường', async () => { await record(); await away(); await unplug(); act('stop'); await tick(50); expect(after()).toMatchObject({ state: 'busy' }); expect(modalTitle()).not.toBe('Microphone disconnected'); });
});

describe('mất micro trong lúc chuẩn bị và đếm ngược', () => {
  const begin = async () => { recCfg().countdown = true; const n = note(); const p = recStart(n.id); await tick(1500); expect($('.countdown')).not.toBeNull(); return { n, done: async () => { await tick(5000); await p; } }; };
  it('hai nguồn: hết đếm ngược thì ghi người khác, có thông báo', async () => {
    const { n, done } = await begin(); await unplug('usb', mic()); await done();
    expect(rec).toMatchObject({ active: true, noteId: n.id, micGone: 'warn' }); expect(gone()).not.toBeNull(); expect(toasts()).not.toContain('Recording started: mic and system audio.');
  });
  it('hai nguồn, cắm lại ngay trong lúc đếm ngược: ghi đủ hai nguồn', async () => {
    const { done } = await begin(); await unplug('usb', mic()); await plug(); await done(); await tick();
    expect(rec).toMatchObject({ active: true, micGone: '' }); expect(media.stream.track.readyState).toBe('live'); expect(gone()).toBeNull();
  });
  const asDefault = async () => {
    env.devices = [{ deviceId: 'default', kind: 'audioinput', label: 'Default - Micro usb', groupId: 'g' }, { deviceId: 'usb', kind: 'audioinput', label: 'Micro usb', groupId: 'g' }, { deviceId: 'may', kind: 'audioinput', label: 'Micro máy', groupId: 'h' }]; env.levels.may = 0.05;
    await listMics(); perm.known = new Set(['default', 'usb', 'may']); recCfg().micId = 'default';
    env.getUserMedia.mockImplementationOnce(async () => { const s = fakeStream('default', 0.05); (s.track as any).label = 'Default - Micro usb'; env.streams.push(s); return s; });
  };
  it('micro mặc định bị rút lúc đếm ngược: không tự ghi bằng micro mặc định mới; đúng micro cũ cắm lại thì nối', async () => {
    await asDefault(); const { done } = await begin(); env.devices[0].label = 'Default - Micro máy'; env.devices[0].groupId = 'h'; const calls = env.getUserMedia.mock.calls.length;
    await unplug('usb', mic()); await done(); await onDeviceChange(); await tick();
    expect(rec).toMatchObject({ active: true, micGone: 'warn' }); expect(env.getUserMedia).toHaveBeenCalledTimes(calls); await plug(); expect(rec.micGone).toBe(''); expect(mic().deviceId).toBe('usb');
  });
  it('micro chọn đích danh bị rút lúc đếm ngược, cắm lại khi đang ghi: vẫn nối', async () => { const { done } = await begin(); await unplug('usb', mic()); await done(); expect(rec.micGone).toBe('warn'); await plug(); expect(rec.micGone).toBe(''); });
  it('không biết thiết bị thật của micro mặc định: không nối lại', async () => { const s = fakeStream('default', 0.05); (s.track as any).label = 'Tên lạ'; expect(micDevice(s as any)).toBeNull(); });
  it('chỉ ghi micro: không bắt đầu ghi, nói không có micro, trả mọi thứ', async () => {
    recCfg().source = 'mic'; const { done } = await begin(); const recorders = FakeMediaRecorder.instances.length; await unplug('usb', mic()); await done();
    expect(rec.active).toBe(false); expect(modalTitle()).toBe('No microphone found'); expect(FakeMediaRecorder.instances.slice(recorders).every(r => r.state === 'inactive')).toBe(true); expect(media.ctx).toBeNull(); expect(media.stream).toBeNull();
  });
  it('mất cả micro và âm thanh của máy: không bắt đầu ghi, helper được trả', async () => {
    const { done } = await begin(); early = true; await unplug('usb', mic()); await done(); expect(rec.active).toBe(false); expect(modalTitle()).toBe('No microphone found'); expect(api.stop).toHaveBeenCalledTimes(1);
  });
});

describe('#360: người khác im lặng 1 phút', () => {
  it('cửa sổ nổi báo cùng lúc với cửa sổ chính, có tiếng lại thì hết', async () => {
    await record(); await away(); await tick(55_000); expect(bar()).toMatchObject({ quiet: false });
    for (let i = 0; i < 12 && !$('[data-other-warn]'); i++) await tick(1000);
    expect($('[data-other-warn]')).not.toBeNull(); expect(bar()).toMatchObject({ quiet: true });
    Worklet.last!.sound.level = 0.1; await tick(1100); expect($('[data-other-warn]')).toBeNull(); expect(bar()).toMatchObject({ quiet: false });
  });
  it('tạm dừng thì ẩn ở cả hai chỗ; đóng ở cửa sổ chính thì cửa sổ nổi cũng hết', async () => {
    await record(); await away(); await tick(64_000); expect(bar()).toMatchObject({ quiet: true });
    recTogglePause(); expect($('[data-other-warn]')).toBeNull(); expect(bar()).toMatchObject({ quiet: false }); recTogglePause(); expect(bar()).toMatchObject({ quiet: true });
    click('[data-action="other-warn-close"]'); expect(bar()).toMatchObject({ quiet: false });
  });
  it('đang mất micro mà người khác cũng im: có cả hai', async () => { await record(); await away(); await unplug(); await tick(64_000); expect(bar()).toMatchObject({ warn: 'lost', quiet: true }); });
});
