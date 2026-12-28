import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { LiveModel, SLOW_MS, TOO_SLOW_MS } from '../../src/recording/live-model';
import { finishLive, startLiveTap } from '../../src/recording/live-tap';
import { whisperGate } from '../../src/transcript/whisper-gate';

/* #330: model đang chọn không theo kịp lời nói thì các đoạn sau gửi tới whisper-server chạy model nhỏ đã tải. */
const none = new AbortController().signal;
const FAST = 'http://127.0.0.1:9/fast';

describe('LiveModel', () => {
  const make = (fast = async () => FAST) => { const f = vi.fn(fast); const m = new LiveModel(f); const to: string[] = []; const send = async (b: string) => { to.push(b); return b; }; return { m, f, to, go: () => m.run(send, none) }; };
  it('theo kịp: mọi đoạn tới model đang chọn, không chạy server thứ hai', async () => {
    const { m, f, to, go } = make();
    for (const ms of [900, SLOW_MS + 1, 900, SLOW_MS + 1]) { await go(); m.timed(ms); }
    await go(); expect(to).toEqual(['', '', '', '', '']); expect(f).not.toHaveBeenCalled(); expect(m.used).toBe(false);
  });
  it('một request quá lâu, hay hai request chậm liền nhau: từ đó dùng model nhanh', async () => {
    const a = make(); await a.go(); a.m.timed(TOO_SLOW_MS + 1); await a.go(); await a.go(); expect(a.to).toEqual(['', FAST, FAST]); expect(a.m.used).toBe(true);
    const b = make(); b.m.timed(SLOW_MS + 1); b.m.timed(SLOW_MS + 1); await b.go(); expect(b.to).toEqual([FAST]);
  });
  it('không có model nhỏ: hỏi một lần rồi thôi', async () => {
    const { m, f, to, go } = make(async () => ''); m.timed(TOO_SLOW_MS + 1); await go(); await go(); expect(to).toEqual(['', '']); expect(f).toHaveBeenCalledTimes(1); expect(m.used).toBe(false);
  });
  it('server nhanh lỗi: chính đoạn đó gửi lại tới model đang chọn; lỗi hai lần thì thôi dùng', async () => {
    const m = new LiveModel(async () => FAST); const to: string[] = []; m.timed(TOO_SLOW_MS + 1);
    const send = async (b: string) => { to.push(b); if (b) throw new Error('down'); return 'ok'; };
    for (let i = 0; i < 3; i++) expect(await m.run(send, none)).toBe('ok');
    expect(to).toEqual([FAST, '', FAST, '', '']); expect(m.used).toBe(false);
  });
  it('đã huỷ thì không gửi lại', async () => {
    const m = new LiveModel(async () => FAST); m.timed(TOO_SLOW_MS + 1); const c = new AbortController(); const to: string[] = [];
    await expect(m.run(async b => { to.push(b); c.abort(); throw new Error('aborted'); }, c.signal)).rejects.toThrow('aborted'); expect(to).toEqual([FAST]);
  });
});

describe('live-tap: hai server', () => {
  class Node { static last: any; port: any = { postMessage() {}, onmessage: null }; constructor() { Node.last = this; } disconnect() {} }
  const EP = 'http://127.0.0.1:8/main'; let sent: { url: string; lang: string }[] = []; let slow = 0; let clock = 0;
  const flush = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 0)); };
  beforeEach(() => {
    mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; sent = []; slow = 0; clock = 0;
    aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = EP;
    (window as any).tawny = { platform: 'darwin', whisper: { endpoint: EP }, whisperStart: async () => true, whisperLive: vi.fn(async () => FAST) };
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.stubGlobal('AudioWorkletNode', Node);
    vi.stubGlobal('fetch', vi.fn(async (url: string, o: any) => { sent.push({ url, lang: String(o.body.get('language')) }); if (url.startsWith(EP)) clock += slow; return new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: ` Câu số ${'abcdefgh'[sent.length]} đây.` }] }), { status: 200 }); }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete (window as any).tawny; });
  const start = async () => (await startLiveTap({ audioWorklet: { addModule: async () => {} } } as any, { connect() {} } as any, false, { onLine() {}, lang: () => 'vi' }))!;
  /** Một câu 0,5 giây rồi im 1 giây: đóng một đoạn */
  const say = async () => { Node.last.port.onmessage({ data: { mic: Float32Array.from({ length: 24000 }, (_, i) => (i < 8000 ? 0.3 * Math.sin(i / 3) : 0)) } }); await flush(); };

  it('model đang chọn chậm: đoạn sau tới server model nhanh, cùng ngôn ngữ bản ghi; dừng thì báo cần chép lại', async () => {
    slow = 6000; const tap = await start(); await say(); await say();
    expect(sent.map(x => x.url.split('/inference')[0])).toEqual([EP, FAST]); expect(sent.map(x => x.lang)).toEqual(['vi', 'vi']);
    expect(await finishLive(tap)).toEqual({ ok: true, lines: 2, redo: true });
  });
  it('báo lúc bắt đầu và lúc chép xong một đoạn: phần dịch nhường GPU theo tín hiệu này (#287)', async () => {
    const busy: boolean[] = []; const tap = (await startLiveTap({ audioWorklet: { addModule: async () => {} } } as any, { connect() {} } as any, false, { onLine() {}, onBusy: b => { busy.push(b); }, lang: () => 'vi' }))!;
    await say(); expect(busy).toEqual([true, false]); tap.session.abort();
  });
  it('đang chép file của ghi chú khác: chờ lượt không tính là chậm, không đổi model', async () => {
    const tap = await start(); const release = await whisperGate.acquire('file'); await say(); clock += 60_000; release(); await flush(); await say();
    expect(sent.map(x => x.url.startsWith(EP))).toEqual([true, true]); expect((window as any).tawny.whisperLive).not.toHaveBeenCalled();
    expect(await finishLive(tap)).toEqual({ ok: true, lines: 2 });
  });
  it('whisper-server do người dùng tự chạy: không đổi model', async () => {
    aiCfg().stt.endpoint = 'http://127.0.0.1:7777'; slow = 6000;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { sent.push({ url, lang: '' }); clock += slow; return new Response(JSON.stringify({ segments: [] }), { status: 200 }); }));
    const tap = await start(); await say(); await say();
    expect(sent).toHaveLength(2); expect((window as any).tawny.whisperLive).not.toHaveBeenCalled(); tap.session.abort();
  });
});
