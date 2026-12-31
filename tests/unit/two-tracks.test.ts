import { freezeTime, mem, mountApp, modalTitle, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, FakeMediaRecorder, installMedia, type FakeStream, type MediaEnv } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { meet } from '../../src/detect';
import { onClick } from '../../src/events/click';
import { closeModal } from '../../src/overlays/modal';
import type { SysAudioMessage, SysAudioProbe } from '../../src/platform/bridge';
import { media, recStart, recStop, recTogglePause } from '../../src/recording/capture';
import { listMics } from '../../src/recording/devices';
import { OTHER_QUIET_MS, OTHER_RMS, otherSilenceClose, otherSilencePause, otherSilenceStart, otherSilenceStep } from '../../src/recording/other-silence';
import { micTest, TEST_MS, testOn } from '../../src/recording/sound-test';
import { endAsk, sysProbe } from '../../src/recording/sys-perm';
import { render } from '../../src/router';

/* #284, #285: ghi hai kênh mặc định, tờ xin quyền, thanh mức âm từng kênh, nhắc kênh người khác im lặng */

vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(new Map()) }));

describe('otherSilenceStep', () => {
  const run = (st: any, rms: number, from: number, sec: number) => { let w = false; for (let s = 0; s <= sec; s++) w = otherSilenceStep(st, rms, from + s * 1000); return w; };
  it('ngưỡng −60 dBFS, 60 giây', () => { expect(OTHER_RMS).toBe(0.001); expect(OTHER_QUIET_MS).toBe(60_000); });
  it('im 60 giây chưa nhắc, quá 60 giây thì nhắc; có tiếng thì hết và không nhắc lại lần hai', () => {
    const st = otherSilenceStart();
    expect(run(st, 0, 0, 60)).toBe(false);
    expect(otherSilenceStep(st, 0.0009, 61_000)).toBe(true);
    expect(otherSilenceStep(st, 0.001, 62_000)).toBe(false);
    expect(run(st, 0, 63_000, 200)).toBe(false);
  });
  it('tiếng ở giữa thì đếm lại từ 0', () => {
    const st = otherSilenceStart(); run(st, 0, 0, 50); otherSilenceStep(st, 0.2, 51_000);
    expect(run(st, 0, 52_000, 59)).toBe(false);
  });
  it('quãng tạm dừng không cộng, phần im trước đó vẫn giữ', () => {
    const st = otherSilenceStart(); run(st, 0, 0, 40); otherSilencePause(st);
    expect(otherSilenceStep(st, 0, 1_000_000)).toBe(false);
    expect(run(st, 0, 1_000_000, 20)).toBe(false);
    expect(otherSilenceStep(st, 0, 1_021_000)).toBe(true);
  });
  it('người dùng đóng thì không hiện lại', () => {
    const st = otherSilenceStart(); run(st, 0, 0, 61); otherSilenceClose(st);
    expect(run(st, 0, 62_000, 300)).toBe(false);
  });
});

/* ---------- App desktop với helper giả ---------- */
class Worklet {
  static last: Worklet | null = null;
  sound = { level: 0 }; port = { postMessage: vi.fn(), close: vi.fn() }; disconnect = vi.fn();
  constructor(_c: any, public name: string) { if (name === 'tawny-sysaudio') Worklet.last = this; }
  connect(node: any) { if (node.sources) node.sources.push(this.sound); }
}
class Ctx extends FakeAudioContext {
  sampleRate = 48000; audioWorklet = { addModule: async () => {} };
  createChannelMerger() { return { connect() {} }; }
}
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const click = (sel: string) => { const b = $(sel); expect(b, sel).not.toBeNull(); onClick({ target: b, preventDefault() {} } as any); };
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const GRANTED: SysAudioProbe = { ok: true, permission: 'granted' }; const PROMPT: SysAudioProbe = { ok: true, permission: 'prompt' }; const DENIED: SysAudioProbe = { ok: false, kind: 'permission' };

let env: MediaEnv; let api: any; let emit: (m: SysAudioMessage) => void; let perm: SysAudioProbe;
function desktop(platform = 'darwin') {
  api = {
    probe: vi.fn(async () => perm),
    start: vi.fn(async (onPort: any) => {
      if ('kind' in perm) return { ok: false, kind: perm.kind };
      onPort({ sampleRate: 48000, onMessage: (f: any) => { emit = f; }, close: vi.fn() });
      return { ok: true, sampleRate: 48000 };
    }),
    stop: vi.fn(async () => {}),
  };
  (window as any).tawny = { platform, askMicrophone: async () => true, whisper: null, openSysAudioSettings: vi.fn(async () => true), ...(platform === 'linux' ? {} : { sysAudio: api }) };
}
function note() { const n: any = blankNote('Họp nhóm'); state.notes.unshift(n); history.replaceState(null, '', '#/note/' + n.id); render(); return n; }
async function record(opts: any = {}) { const n = note(); const p = recStart(n.id, opts); await tick(2000); await p; return n; }
const solo = () => $('#view [data-only-you]')?.textContent ?? null;
/** Các kênh của bản ghi, theo thanh nổi ở màn khác (màn đang ghi #329 không có vạch mức âm, tên người nói theo tiếng) */
const chips = () => {
  const at = location.hash; history.replaceState(null, '', '#/home'); render();
  const out = [...document.querySelectorAll<HTMLElement>('#recbar-root .lvl')].map(x => (x.dataset.ch === 'sys' ? 'Others' : 'You'));
  history.replaceState(null, '', at); render(); return out;
};

beforeEach(async () => {
  freezeTime(); mem.clear(); perm = GRANTED; desktop(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false; recCfg().precheck = false;
  Object.assign(rec, { active: false, starting: false, paused: false, noteId: null, seconds: 0, mode: null, other: '', otherWarn: false, micWarn: '' });
  Object.assign(ui, { current: null, scroll: {} });
  Object.assign(sysProbe, { res: null, at: 0, pending: null }); meet.apps.clear();
  env = installMedia({ 'default': 0.05 }); (navigator.mediaDevices as any).getDisplayMedia = vi.fn(async () => { throw new Error('no'); });
  vi.stubGlobal('AudioContext', Ctx); vi.stubGlobal('AudioWorkletNode', Worklet);
  await listMics();
});
afterEach(async () => {
  if (rec.active) recStop('user', { silentReview: true });
  closeModal(true); await endAsk(); await tick(10); meet.apps.clear();
  delete (window as any).tawny; history.replaceState(null, '', '#/'); vi.clearAllTimers(); vi.useRealTimers();
});

describe('có quyền: hai thanh mức âm', () => {
  it('không có tờ xin quyền; ghi 2 kênh, hai chip, mỗi analyser nghe đúng một kênh', async () => {
    const n = await record();
    expect(modalTitle()).toBeNull(); expect(rec.other).toBe('on');
    expect(chips()).toEqual(['You', 'Others']); expect(solo()).toBeNull();
    expect(media.micLevel.sources).toEqual([env.streams.at(-1)]);
    expect(media.sysLevel.sources).toEqual([Worklet.last!.sound]);
    recStop('user', { silentReview: true }); await tick(10);
    expect(n.audio.channels).toBe('mic+system'); expect(n.audio.micOnly).toBeUndefined();
    render(); expect($('[data-audio-only-you]')).toBeNull();
  });

  it('đổi sang hai kênh ngay trong hộp kiểm tra: đọc quyền trước khi thu, không báo nhầm chỉ ghi giọng bạn', async () => {
    recCfg().source = 'mic'; recCfg().precheck = true; recCfg().consentAsk = false; await record();
    expect(modalTitle()).toBe('Check before recording'); expect(api.probe).not.toHaveBeenCalled();
    ($('input[name="pc-source"][value="mic-tab"]') as HTMLInputElement).checked = true;
    click('[data-action="pc-start"]'); await tick(100);
    expect(rec.other).toBe('on'); expect(solo()).toBeNull();
  });

  it('kênh máy im quá 60 giây: nhắc dưới thanh; có tiếng thì hết; không nhắc lại', async () => {
    await record();
    await tick(58_000); expect($('[data-other-warn]')).toBeNull();
    await tick(5000);
    expect($('[data-other-warn]')!.textContent).toBe('No sound from the other people for 1 minute. Check the speaker or the meeting app.');
    Worklet.last!.sound.level = 0.1; await tick(1000);
    expect($('[data-other-warn]')).toBeNull();
    Worklet.last!.sound.level = 0; await tick(130_000);
    expect($('[data-other-warn]')).toBeNull();
  });

  it('đóng dòng nhắc thì không hiện lại; ở màn khác dòng nhắc nằm trên thanh nổi', async () => {
    await record(); await tick(62_000);
    history.replaceState(null, '', '#/home'); render();
    expect($('#recbar-root [data-other-warn]')!.classList.contains('is-bar')).toBe(true);
    expect(document.querySelectorAll('#recbar-root .lvl')).toHaveLength(2);
    click('[data-action="other-warn-close"]');
    expect($('[data-other-warn]')).toBeNull();
    await tick(130_000); expect($('[data-other-warn]')).toBeNull();
  });

  it('tạm dừng không tính vào 60 giây', async () => {
    await record(); await tick(40_000); recTogglePause(); await tick(120_000); recTogglePause(); await tick(10_000);
    expect($('[data-other-warn]')).toBeNull();
    await tick(15_000); expect($('[data-other-warn]')).not.toBeNull();
  });

  it('tạm dừng: đưa các khối đang giữ vào trước khi lời thoại trực tiếp ngừng nhận (#404)', async () => {
    await record(); const did: string[] = []; media.live = { sound: { end: () => did.push('end') }, session: { pause: () => did.push('pause'), resume: () => did.push('resume'), abort() {}, turns: [] }, node: { port: { postMessage() {} }, disconnect() {} } } as any;
    recTogglePause(); recTogglePause(); media.live = null; expect(did).toEqual(['end', 'pause', 'resume']);
  });

  it('context bị treo (suspended): không đo, không nhắc', async () => {
    await record(); (media.ctx as any).state = 'suspended'; await tick(90_000);
    expect($('[data-other-warn]')).toBeNull();
  });

  it('helper dừng giữa chừng: "Only your voice" tới hết bản ghi, vẫn ghi, giữ 2 kênh đã có, không ghi micOnly', async () => {
    const n = await record(); await tick(3000);
    emit({ ended: true });
    expect(rec.other).toBe('ended'); expect(solo()).toBe('Only your voice is recorded'); expect(chips()).toEqual(['You']);
    expect(FakeMediaRecorder.instances.at(-1)!.state).toBe('recording');
    await tick(90_000); expect(solo()).toBe('Only your voice is recorded'); expect($('[data-other-warn]')).toBeNull();
    history.replaceState(null, '', '#/home'); render();
    expect($('#recbar-root [data-only-you]')!.textContent).toBe('Only your voice is recorded');
    recStop('user', { silentReview: true }); await tick(10);
    expect(n.audio.channels).toBe('mic+system'); expect(n.audio.micOnly).toBeUndefined();
    history.replaceState(null, '', '#/note/' + n.id); render(); expect($('[data-audio-only-you]')).toBeNull();
  });
});

describe('chưa có quyền: tờ xin quyền', () => {
  it.each([['chưa hỏi', PROMPT], ['bị từ chối', DENIED]] as const)('%s: hiện tờ, micro đã trả, chưa ghi', async (_n, p) => {
    perm = p; await record();
    expect(modalTitle()).toBe('Record the other people too'); expect(rec.active).toBe(false);
    expect(env.streams.every(s => s.track.readyState === 'ended')).toBe(true);
    expect($('[data-sys-status]')!.textContent).toBe('Not on');
    expect([...document.querySelectorAll('.modal-foot button')].map(b => b.textContent)).toEqual(['Record only my voice', 'Open Settings']);
    expect(document.querySelectorAll('.modal .btn-primary')).toHaveLength(1);
  });

  it('Mở Cài đặt: mở mục quyền, chạy helper một lần để macOS hỏi; bật xong và quay lại thì đổi sang Bắt đầu ghi, ghi 2 kênh', async () => {
    perm = PROMPT; await record();
    click('.modal [data-action="sys-open-settings"]'); await tick();
    expect((window as any).tawny.openSysAudioSettings).toHaveBeenCalledTimes(1); expect(api.start).toHaveBeenCalledTimes(1);
    perm = GRANTED; window.dispatchEvent(new Event('focus')); await tick(10);
    expect($('[data-sys-status]')!.textContent).toBe('On');
    expect([...document.querySelectorAll('.modal-foot button')].map(b => b.textContent)).toEqual(['Start recording']);
    expect($('.sys-sheet .is-sys')!.classList.contains('is-quiet')).toBe(false);
    // Phiên xin quyền đã trả trước khi bản ghi mở phiên của nó
    expect(api.stop).toHaveBeenCalledTimes(1);
    click('[data-action="sys-sheet-start"]'); await tick(2000);
    expect(rec.active).toBe(true); expect(rec.other).toBe('on'); expect(modalTitle()).toBeNull();
    expect(api.start).toHaveBeenCalledTimes(2); expect(api.stop).toHaveBeenCalledTimes(1);
  });

  it('bị từ chối: Mở Cài đặt không chạy helper (macOS không hỏi lại)', async () => {
    perm = DENIED; await record(); click('.modal [data-action="sys-open-settings"]'); await tick();
    expect((window as any).tawny.openSysAudioSettings).toHaveBeenCalledTimes(1); expect(api.start).not.toHaveBeenCalled();
  });

  it('Chỉ ghi giọng tôi: ghi micro ngay, không chạy helper, thanh có nút Bật; dừng thì ghi chú có dòng báo', async () => {
    perm = DENIED; const n = await record();
    click('[data-action="sys-sheet-mic"]'); await tick(2000);
    expect(rec.active).toBe(true); expect(api.start).not.toHaveBeenCalled(); expect(recCfg().source).toBe('mic-tab');
    expect(chips()).toEqual(['You']); expect(solo()).toBe('Only your voice is recorded');
    expect($('.rl-solo [data-action="sys-open-settings"]')!.textContent).toBe('Turn on');
    recStop('user', { silentReview: true }); await tick(10);
    expect(n.audio.micOnly).toBe(true); expect(n.audio.channels).toBeUndefined();
    render(); expect($('[data-audio-only-you]')!.textContent).toBe('This recording has only your voice.');
  });

  it('cùng ngày ghi lần hai: không hiện tờ, thanh vẫn báo; hôm sau hiện lại', async () => {
    perm = DENIED; await record(); click('[data-action="sys-sheet-mic"]'); await tick(2000);
    recStop('user', { silentReview: true }); await tick(10);
    await record(); expect(modalTitle()).toBeNull(); expect(rec.active).toBe(true); expect(solo()).toBe('Only your voice is recorded');
    recStop('user', { silentReview: true }); await tick(10);
    vi.setSystemTime(new Date('2026-10-03T09:00:00'));
    await record(); expect(modalTitle()).toBe('Record the other people too');
  });

  it('chưa hỏi mà ghi không qua tờ: chờ tiếng đầu tiên của kênh máy rồi mới báo hai kênh', async () => {
    perm = PROMPT; recCfg().sysAskedOn = '2026-10-02'; const n = await record();
    expect(rec.other).toBe('wait'); expect(solo()).toBe('Only your voice is recorded');
    Worklet.last!.sound.level = 0.1; await tick(1000);
    expect(rec.other).toBe('on'); expect(chips()).toEqual(['You', 'Others']); expect(solo()).toBeNull();
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.micOnly).toBeUndefined();
  });

  it('chưa hỏi, cả bản ghi không có tiếng nào ở kênh máy: ghi chú báo chỉ có giọng bạn', async () => {
    perm = PROMPT; recCfg().sysAskedOn = '2026-10-02'; const n = await record(); await tick(70_000);
    expect($('[data-other-warn]')).toBeNull();
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.micOnly).toBe(true);
  });

  it.each(['missing', 'unsupported', 'error', 'nodata'] as const)('helper %s: không hiện tờ, vẫn ghi được', async kind => {
    perm = { ok: false, kind }; await record();
    expect(modalTitle()).toBeNull(); expect(rec.active).toBe(true); expect(solo()).toBe('Only your voice is recorded');
  });

  it('probe không trả lời: chờ tối đa 1,5 giây rồi ghi', async () => {
    api.probe.mockImplementation(() => new Promise(() => {}));
    await record(); await tick(3000); expect(rec.active).toBe(true); expect(modalTitle()).toBeNull();
  });

  it('hộp hỏi của macOS còn mở (helper chưa trả kết quả): Chỉ ghi giọng tôi vẫn ghi ngay, helper xin quyền bị dừng', async () => {
    perm = PROMPT; await record();
    let fail = (_: any) => {}; api.start.mockImplementation(() => new Promise(r => { fail = r; })); api.stop.mockImplementation(async () => { fail({ ok: false, kind: 'nodata' }); });
    click('.modal [data-action="sys-open-settings"]'); await tick();
    expect(api.start.mock.calls[0][1]).toBe(true);
    click('[data-action="sys-sheet-mic"]'); await tick(2000);
    expect(api.stop).toHaveBeenCalledTimes(1); expect(rec.active).toBe(true);
  });

  it('chưa hỏi mà helper không có dữ liệu: không gọi getDisplayMedia', async () => {
    perm = PROMPT; recCfg().sysAskedOn = '2026-10-02'; api.start.mockImplementation(async () => ({ ok: false, kind: 'nodata' })); await record();
    expect(navigator.mediaDevices.getDisplayMedia).not.toHaveBeenCalled(); expect(solo()).toBe('Only your voice is recorded');
  });

  it('bật quyền giữa bản ghi một kênh: thanh vẫn báo chỉ giọng bạn, hết nút Bật, file một kênh', async () => {
    perm = DENIED; recCfg().sysAskedOn = '2026-10-02'; const n = await record();
    const told = () => toasts().filter(x => x.includes('From the next recording, Tawny records the other people too.')).length;
    expect(told()).toBe(0);
    perm = GRANTED; window.dispatchEvent(new Event('focus')); await tick(1000); expect(told()).toBe(1); await tick(2000);
    expect(rec.other).toBe('off'); expect(solo()).toBe('Only your voice is recorded'); expect($('#view .rl-solo [data-action="sys-open-settings"]')).toBeNull();
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.channels).toBeUndefined(); expect(n.audio.micOnly).toBe(true);
  });

  it('tờ còn mở mà bấm phím tắt Ghi lần nữa: bản ghi bắt đầu thì tờ đóng', async () => {
    perm = DENIED; const n = await record(); expect(modalTitle()).toBe('Record the other people too');
    void recStart(n.id); await tick(3000);
    expect(rec.active).toBe(true); expect(modalTitle()).toBeNull();
  });

  it('đóng tờ: không ghi, trả phiên helper đã mở để xin quyền', async () => {
    perm = PROMPT; await record(); click('.modal [data-action="sys-open-settings"]'); await tick();
    closeModal(true); await tick(10);
    expect(api.stop).toHaveBeenCalledTimes(1); expect(rec.active).toBe(false);
  });
});

describe('helper không thu được, helper mất trước khi ghi, trộn lỗi', () => {
  it.each(['missing', 'unsupported', 'error'] as const)('%s nhưng getDisplayMedia được: hai kênh, ghi chú không báo', async kind => {
    perm = { ok: false, kind };
    const track = { kind: 'audio', stop: vi.fn(), onended: null }; (navigator.mediaDevices as any).getDisplayMedia = vi.fn(async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }));
    const n = await record(); expect(rec.other).toBe('on'); expect(chips()).toEqual(['You', 'Others']);
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.micOnly).toBeUndefined();
  });
  it.each(['missing', 'unsupported', 'error'] as const)('%s, getDisplayMedia cũng hỏng: ghi chú báo chỉ có giọng bạn', async kind => {
    perm = { ok: false, kind }; const n = await record(); expect(rec.other).toBe('off');
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.micOnly).toBe(true);
  });
  it('helper dừng lúc đang đếm ngược: bản ghi báo chỉ giọng bạn từ đầu', async () => {
    recCfg().countdown = true;
    const onMessage = (f: any) => { f({ ended: true }); };
    api.start.mockImplementation(async (onPort: any) => { onPort({ sampleRate: 48000, onMessage, close: vi.fn() }); return { ok: true, sampleRate: 48000 }; });
    const n = await record(); await tick(4000);
    expect(rec.active).toBe(true); expect(rec.other).toBe('off'); expect(solo()).toBe('Only your voice is recorded');
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.micOnly).toBe(true);
  });
  it('trộn hai kênh lỗi: một kênh, báo chỉ giọng bạn', async () => {
    vi.stubGlobal('AudioContext', class extends Ctx { createChannelMerger(): any { throw new Error('mix'); } });
    const n = await record(); expect(rec.other).toBe('off'); expect(solo()).toBe('Only your voice is recorded');
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.channels).toBeUndefined(); expect(n.audio.micOnly).toBe(true);
  });
});

describe('nguồn Chỉ micro và hệ điều hành khác', () => {
  it('chọn Chỉ micro: một chip, không báo gì, không có dòng trong ghi chú', async () => {
    recCfg().source = 'mic'; perm = DENIED; const n = await record();
    expect(modalTitle()).toBeNull(); expect(chips()).toEqual(['You']); expect(solo()).toBeNull();
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.micOnly).toBeUndefined();
  });
  it('chọn Chỉ micro mà app họp đang dùng micro: báo chỉ ghi giọng bạn', async () => {
    recCfg().source = 'mic'; meet.apps.add('Zoom'); await record();
    expect(solo()).toBe('Only your voice is recorded'); expect($('#view .rl-solo [data-action="sys-open-settings"]')).toBeNull();
  });
  it.each([['chưa có quyền', DENIED, 1], ['đã có quyền', GRANTED, 0]] as const)('Chỉ micro, app họp đang mở, bấm Bật (%s): đổi nguồn thu, bản ghi sau có hai kênh', async (_n, p, opened) => {
    recCfg().source = 'mic'; meet.apps.add('Zoom'); perm = p; await record();
    click('#view .rl-solo [data-action="sys-use-both"]'); await tick(2100);
    expect(recCfg().source).toBe('mic-tab'); expect((window as any).tawny.openSysAudioSettings).toHaveBeenCalledTimes(opened);
    expect(rec.other).toBe('off'); expect($('#view [data-action="sys-use-both"]')).toBeNull();
    recStop('user', { silentReview: true }); await tick(10);
    perm = GRANTED; const n = await record(); expect(rec.other).toBe('on'); expect(chips()).toEqual(['You', 'Others']);
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.channels).toBe('mic+system');
  });
  it('Linux: báo chỉ ghi giọng bạn, không có nút Bật, không có tờ', async () => {
    desktop('linux'); recCfg().source = 'mic'; const n = await record();
    expect(modalTitle()).toBeNull(); expect(solo()).toBe('Only your voice is recorded');
    expect($('#view .rl-solo [data-action]')).toBeNull();
    recStop('user', { silentReview: true }); await tick(10); expect(n.audio.micOnly).toBe(true);
  });
  it('Windows: không hiện tờ dù không có helper', async () => {
    desktop('win32'); perm = { ok: false, kind: 'unsupported' }; await record();
    expect(modalTitle()).toBeNull(); expect(rec.active).toBe(true);
  });
});

describe('Cài đặt › Ghi thử 10 giây', () => {
  async function settings() { history.replaceState(null, '', '#/settings'); render(); await tick(); }
  it('đo cả hai kênh, tự dừng sau 10 giây, nhả micro và helper, không tạo file nào', async () => {
    await settings(); expect(document.querySelectorAll('#s-mic [data-test-ch]')).toHaveLength(2);
    const recs = FakeMediaRecorder.instances.length;
    click('[data-action="mic-test"]'); await tick(10);
    expect(testOn()).toBe(true); expect(api.start).toHaveBeenCalledTimes(1); expect($('[data-action="mic-test"]')!.textContent).toBe('Stop test');
    await tick(TEST_MS - 100); expect(testOn()).toBe(true);
    await tick(200);
    expect(testOn()).toBe(false); expect(api.stop).toHaveBeenCalledTimes(1); expect(env.streams.at(-1)!.track.readyState).toBe('ended');
    expect(FakeMediaRecorder.instances).toHaveLength(recs); expect($('[data-action="mic-test"]')!.textContent).toBe('10-second test');
  });
  it('bấm lần hai lúc helper còn đang mở: phiên mở xong thì nhả ngay', async () => {
    await settings(); let go = () => {}; const real = api.start.getMockImplementation();
    api.start.mockImplementation(async (f: any) => { await new Promise<void>(r => { go = r; }); return real(f); });
    click('[data-action="mic-test"]'); await tick(10); click('[data-action="mic-test"]'); go(); await tick(10);
    expect(testOn()).toBe(false); expect(micTest.stream).toBeNull(); expect(api.stop).toHaveBeenCalledTimes(1);
  });
  it('đang ghi thử mà bắt đầu ghi: ghi thử nhả helper trước, bản ghi không bị dừng nhầm', async () => {
    await settings(); click('[data-action="mic-test"]'); await tick(10);
    const order: string[] = []; const s = api.start.getMockImplementation();
    api.start.mockImplementation((f: any) => { order.push('start'); return s(f); }); api.stop.mockImplementation(async () => { order.push('stop'); });
    await record(); await tick(TEST_MS);
    expect(order).toEqual(['stop', 'start']); expect(rec.other).toBe('on');
  });
  it('ghi từ phím tắt khi còn ở Cài đặt (màn chưa đổi): vẫn chờ ghi thử nhả helper rồi mới mở phiên của bản ghi', async () => {
    await settings(); click('[data-action="mic-test"]'); await tick(10);
    const order: string[] = []; const s = api.start.getMockImplementation();
    api.start.mockImplementation((f: any) => { order.push('start'); return s(f); }); api.stop.mockImplementation(async () => { order.push('stop'); });
    const n: any = blankNote('Họp'); state.notes.unshift(n);
    void recStart(n.id); await tick(2000 + TEST_MS);
    expect(order).toEqual(['stop', 'start']); expect(rec.other).toBe('on');
  });
  it('đang ghi thì không ghi thử', async () => {
    await record(); await settings(); click('[data-action="mic-test"]'); await tick(10);
    expect(testOn()).toBe(false); expect(toasts().some(x => x.includes('Another meeting is being recorded'))).toBe(true);
  });
});
