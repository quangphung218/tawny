import { vi } from 'vitest';
import type { SysAudioPort } from '../../../src/platform/bridge';

/** Phiên âm thanh của máy giả, như preload: port mang PCM tới trang bằng sự kiện message, phần còn lại qua onPort */
export type FakeSysPort = SysAudioPort & { pcm: { close(): void }; end(): void }
let seq = 0;
export function fakeSysPort(sampleRate = 48000): FakeSysPort {
  const key = ++seq; let cb: (() => void) | null = null; let ended = false; const pcm = { close: vi.fn() };
  const e = new MessageEvent('message', { data: { tawnySysAudio: key }, source: window });
  Object.defineProperty(e, 'ports', { value: [pcm] }); window.dispatchEvent(e);
  return { sampleRate, key, pcm, close: vi.fn(), onEnded(f) { cb = f; if (ended) f(); }, end() { ended = true; cb?.(); } };
}
