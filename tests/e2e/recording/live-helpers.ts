import { expect, type Page } from '@playwright/test';
import { BASE_SETTINGS, openApp, recordFromHome, skipToRecording, type OpenOpts } from './helpers';

/* Màn đang ghi (#329): hai kênh âm thanh và lời thoại do ca kiểm thử điều khiển, trên bản web.
   __loud('mic' | 'sys', on): bật tắt tiếng của micro và của tab. Tắt thì còn nhiễu rất nhỏ (số 0 tuyệt đối là micro hỏng).
   __say(chữ, người): một câu chép xong (SpeechRecognition giả), giờ của câu là đồng hồ ghi trừ độ dài câu như app tính. */
export async function fakeTalk(page: Page) {
  await page.addInitScript(() => {
    const w = window as any; const gains: Record<string, GainNode> = {};
    // Mọi analyser app tạo ra: heardAll() đọc để biết âm thanh vừa đổi đã tới app chưa
    w.__ans = []; const make = BaseAudioContext.prototype.createAnalyser; BaseAudioContext.prototype.createAnalyser = function () { const a = make.call(this); w.__ans.push(a); return a; };
    const tone = (ch: string, hz: number) => {
      const ctx = new AudioContext(); void ctx.resume(); const osc = ctx.createOscillator(); osc.frequency.value = hz; const g = ctx.createGain(); g.gain.value = 0.0005; gains[ch] = g;
      const out = ctx.createMediaStreamDestination(); osc.connect(g).connect(out); osc.start(); return out.stream;
    };
    navigator.mediaDevices.getUserMedia = async () => tone('mic', 220);
    navigator.mediaDevices.getDisplayMedia = async () => {
      const s = tone('sys', 330); const v = document.createElement('canvas'); v.getContext('2d'); s.addTrack(v.captureStream(1).getVideoTracks()[0]!); return s;
    };
    w.__loud = (ch: string, on: boolean, gain = 0.3) => { const g = gains[ch]!; g.gain.setValueAtTime(on ? gain : 0.0005, g.context.currentTime); };
    let live: any = null;
    class Rec { onresult: any; onend: any; start() { live = this; } stop() { live = null; } }
    w.SpeechRecognition = w.webkitSpeechRecognition = Rec;
    w.__say = (text: string) => { const r: any = [{ transcript: text }]; r.isFinal = true; live.onresult({ resultIndex: 0, results: [r] }); };
  });
}
export const loud = (page: Page, ch: 'mic' | 'sys', on: boolean, gain?: number) => page.evaluate(([c, o, g]) => (window as any).__loud(c, o, g), [ch, on, gain] as const);
/** Chờ tiếng vừa bật (hay vừa tắt hết) tới các analyser của app. Âm thanh chạy theo giờ thật, page.clock không tua được; sau bước này thì tua được */
export const heardAll = (page: Page, on: boolean) => expect.poll(() => page.evaluate(() => (window as any).__ans.filter((a: AnalyserNode) => a.context.state === 'running').some((a: AnalyserNode) => {
  const b = new Uint8Array(a.fftSize); a.getByteTimeDomainData(b); return b.some(v => Math.abs(v - 128) > 4);
})), { intervals: [50] }).toBe(on);
/** Mỗi câu đứng ở vùng lớn 1,5 giây (STAY_MS): tua đồng hồ của trang qua lúc đó */
export const stay = (page: Page) => page.clock.runFor(1700);
/** Mọi chuyển động có hạn trong trang đã xong (giờ thật của trình duyệt, page.clock không tua được) */
export const still = (page: Page) => page.evaluate(async () => { await Promise.all(document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {}))); });
export const say = (page: Page, ...texts: string[]) => page.evaluate(list => list.forEach(x => (window as any).__say(x)), texts);

/** Mở app và bắt đầu ghi một ghi chú mới. both: có kênh Người khác. Trả về id ghi chú */
export async function startLive(page: Page, { both = false, settings = {}, ...opts }: OpenOpts & { both?: boolean } = {}) {
  // openApp cài micro giả của nó trước, fakeTalk thay lên sau
  await page.context().grantPermissions(['microphone']); await fakeTalk(page);
  const recording = { source: both ? 'mic-tab' : 'mic', countdown: false, precheck: false, noise: false, echo: false, agc: false, ...(settings.recording || {}) };
  await openApp(page, { clock: 'flow', ...opts, settings: { ...BASE_SETTINGS, autoEnhance: false, ...settings, recording, privacy: { cloudSpeech: 'always' } } });
  return recordFromHome(page, { precheck: false, started: skipToRecording });
}
