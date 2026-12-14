import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ollamaStream, sumJSON } from './helpers/llm';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { closeModal } from '../../src/overlays/modal';
import { useFor } from '../../src/ai/providers';

/* #173: thông báo hệ thống (và số trên Dock) cho mọi đường người dùng bấm tay, không chỉ hàng chờ nền (opts.bg).
   Tiến trình chính quyết có hiện không theo cửa sổ (electron/notify.ts shouldNotify); renderer luôn gửi khi xong, lỗi hay không có tiếng,
   không gửi khi huỷ. Mỗi ô của bảng {whisper: xong, lỗi, không có tiếng, huỷ} × {then: không, enhance} × {tóm tắt: xong, lỗi,
   chưa chọn model, tóm tắt nhanh} và enhancePair {cả hai xong, một bên lỗi, cả hai lỗi, huỷ} là một test. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); }, delPrefix: async () => {}, clear: async () => { db.clear(); }, forget: () => {} },
}));
(Element.prototype as any).scrollIntoView ||= function () {};

const { whisperTranscribe, postLive } = await import('../../src/transcript/whisper');
const { enhance, enhanceLocal, enhancePair, enhanceReal } = await import('../../src/ai/summary');
const { reviewSave } = await import('../../src/recording/review');

/** AudioContext giả: 1 giây ở 16 kHz, có tiếng */
class FakeAC {
  sampleRate = 16000;
  async decodeAudioData() { const d = new Float32Array(16000).map((_, i) => Math.sin(i / 5) * 0.5); return { numberOfChannels: 1, sampleRate: 16000, length: d.length, duration: 1, getChannelData: () => d }; }
  async close() {}
}

type Whisper = 'ok' | 'empty' | 'error';
type Llm = 'ok' | 'error';
let shown: { title: string }[] = [];
const titles = () => shown.map(s => s.title);
/** fetch giả: /inference của whisper và /api/chat của Ollama */
function stub(w: Whisper, llm: Llm | ((model: string) => Llm) = 'ok') {
  setFetch(vi.fn(async (url: string, init: any = {}) => {
    const u = String(url);
    if (u.endsWith('/inference')) {
      if (w === 'error') return new Response('boom', { status: 500 });
      return new Response(JSON.stringify({ language: 'en', segments: w === 'empty' ? [] : [{ start: 0, end: 1, text: 'Hello team.' }] }), { status: 200 });
    }
    if (u.endsWith('/api/chat')) {
      const model = init.body ? JSON.parse(init.body).model : '';
      const r = typeof llm === 'function' ? llm(model) : llm;
      if (r === 'error') throw new TypeError('Failed to fetch');
      return ollamaStream(sumJSON());
    }
    return new Response('', { status: 404 });
  }));
}
function noteWithAudio(title = 'Họp khách hàng') {
  const n: any = blankNote(title); state.notes.unshift(n);
  n.audio = { id: 'a-' + n.id, mime: 'audio/wav', size: 10, duration: 1, createdAt: 1 };
  db.set(n.audio.id, new Blob([new Uint8Array(10)], { type: 'audio/wav' }));
  return n;
}
// Đồng hồ giả (freezeTime): chạy hết hẹn giờ đang chờ
const settle = async () => { await vi.advanceTimersByTimeAsync(1000); };
// Không dùng vi.stubGlobal: unstubAllGlobals sẽ bỏ cả CSS.escape giả của helpers/env
const realFetch = globalThis.fetch;
const setFetch = (f: any) => { (globalThis as any).fetch = f; };

beforeEach(() => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.language = 'en';
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null });
  ui.noteTab = 'mine';
  aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = 'http://127.0.0.1:17821';
  aiCfg().llm.provider = 'ollama'; aiCfg().llm.model = 'qwen2.5:7b'; aiCfg().llm.endpoint = 'http://127.0.0.1:11434';
  shown = [];
  (window as any).tawny = { platform: 'darwin', notify: { show: async (n: any) => { shown.push(n); return true; }, onOpen: () => {} } };
  (window as any).AudioContext = FakeAC;
  history.replaceState(null, '', '#/home');
});
afterEach(() => { closeModal(true); delete (window as any).tawny; delete (window as any).AudioContext; setFetch(realFetch); vi.clearAllTimers(); vi.useRealTimers(); });

describe('whisper bấm tay (Tạo lời thoại, Tải file lên, Finder/Dock, Xem lại › Lưu): báo như hàng chờ nền', () => {
  it('xong, then không có: một thông báo "Transcript ready"', async () => {
    stub('ok'); const n = noteWithAudio();
    await whisperTranscribe(n.id, { confirmed: true });
    expect(n.tsource).toBe('whisper-local');
    expect(shown).toEqual([{ noteId: n.id, title: 'Transcript ready', body: 'Họp khách hàng' }]);
  });
  it('lỗi server: một thông báo "Couldn’t create the transcript"', async () => {
    stub('error'); const n = noteWithAudio();
    await whisperTranscribe(n.id, { confirmed: true });
    expect(titles()).toEqual(['Couldn’t create the transcript']);
  });
  it('không đọc được file: một thông báo lỗi', async () => {
    stub('ok'); const n = noteWithAudio(); db.clear();
    await whisperTranscribe(n.id, { confirmed: true });
    expect(titles()).toEqual(['Couldn’t create the transcript']);
  });
  it('không nghe thấy tiếng: một thông báo lỗi', async () => {
    stub('empty'); const n = noteWithAudio();
    await whisperTranscribe(n.id, { confirmed: true });
    expect(titles()).toEqual(['Couldn’t create the transcript']);
  });
  it('huỷ (nút Huỷ của hộp tiến trình): không báo', async () => {
    stub('ok'); const n = noteWithAudio();
    const p = whisperTranscribe(n.id, { confirmed: true });
    await Promise.resolve(); (document.querySelector('#w-cancel') as HTMLElement).click();
    await p; await settle();
    expect(shown).toEqual([]);
  });
  it('đóng hộp tiến trình (Esc, ×, #223): job chạy nền tới xong, vẫn báo', async () => {
    stub('ok'); const n = noteWithAudio();
    const p = whisperTranscribe(n.id, { confirmed: true });
    await Promise.resolve(); closeModal(true);
    await p; await settle();
    expect(titles()).toEqual(['Transcript ready']);
    expect(n.tsource).toBe('whisper-local');
  });
  it('then=enhance, tóm tắt xong: chỉ một thông báo "Summary ready" (không báo lời thoại riêng)', async () => {
    stub('ok'); const n = noteWithAudio();
    await whisperTranscribe(n.id, { confirmed: true, then: 'enhance' });
    await vi.waitFor(() => expect(titles()).toEqual(['Summary ready']));
  });
  it('then=enhance, tóm tắt lỗi: lời thoại xong không báo riêng, tóm tắt báo lỗi', async () => {
    stub('ok', 'error'); const n = noteWithAudio();
    await whisperTranscribe(n.id, { confirmed: true, then: 'enhance' });
    await vi.waitFor(() => expect(titles()).toEqual(['Couldn’t create the summary']));
  });
  it('then=enhance, chưa chọn model (hộp Chưa có AI): báo lời thoại đã xong', async () => {
    stub('ok'); aiCfg().llm.model = ''; const n = noteWithAudio();
    await whisperTranscribe(n.id, { confirmed: true, then: 'enhance' });
    expect(titles()).toEqual(['Transcript ready']);
  });
  it('then=enhance chạy nền (tự xử lý), chưa chọn model: tóm tắt nhanh xong thì chỉ báo "Summary ready"', async () => {
    stub('ok'); aiCfg().llm.model = ''; const n = noteWithAudio();
    n.raw = '- Gửi báo giá cho khách trước thứ Sáu\n- Chốt lịch demo tuần sau';
    await whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'enhance' });
    expect(titles()).toEqual(['Summary ready']);
  });
  it('then=enhance chạy nền, chưa chọn model, tóm tắt nhanh không có gì để tóm: báo lời thoại xong', async () => {
    stub('ok'); aiCfg().llm.model = ''; const n = noteWithAudio();
    await whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'enhance' });
    expect(titles()).toEqual(['Transcript ready']);
  });
  it('then=enhance, lời thoại lỗi: chỉ báo lỗi lời thoại', async () => {
    stub('error'); const n = noteWithAudio();
    await whisperTranscribe(n.id, { confirmed: true, then: 'enhance' });
    await settle();
    expect(titles()).toEqual(['Couldn’t create the transcript']);
  });
});

describe('Xem lại › Lưu khi lời thoại trực tiếp đã xong (postLive)', () => {
  const liveNote = () => { const n = noteWithAudio(); n.transcript = [['me', 'Hello', 0]]; n.tsource = 'whisper-local'; n.whisper = { at: 1, model: '', seconds: 1, lang: 'en', live: true, post: true }; return n; };
  it('Lưu: báo lời thoại xong', async () => {
    stub('ok'); const n = liveNote();
    await postLive(n.id, {});
    expect(titles()).toEqual(['Transcript ready']);
  });
  it('Lưu và tóm tắt: báo tóm tắt xong', async () => {
    stub('ok'); const n = liveNote();
    await postLive(n.id, { then: 'enhance' });
    await vi.waitFor(() => expect(titles()).toEqual(['Summary ready']));
  });
  it('Lưu và tóm tắt qua hộp Xem lại (reviewSave), whisper chạy cả file: báo tóm tắt xong', async () => {
    stub('ok'); const n = noteWithAudio(); n.tsource = 'whisper-pending';
    reviewSave(n, 'enhance');
    await vi.waitFor(() => expect(titles()).toEqual(['Summary ready']));
  });
});

describe('tóm tắt bấm tay (Tóm tắt cuộc họp, Thử model khác, Tóm tắt nhanh)', () => {
  const withTranscript = () => { const n = noteWithAudio(); n.transcript = [['me', 'Hello team, we agreed on plan two.', 0]]; return n; };
  it('enhanceReal xong: "Summary ready"', async () => {
    stub('ok'); const n = withTranscript();
    await enhanceReal(n, null);
    expect(titles()).toEqual(['Summary ready']);
  });
  it('enhanceReal lỗi: "Couldn’t create the summary"', async () => {
    stub('ok', 'error'); const n = withTranscript();
    await enhanceReal(n, null);
    expect(titles()).toEqual(['Couldn’t create the summary']);
  });
  it('enhanceReal huỷ: không báo', async () => {
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    setFetch(vi.fn(async (_u: string, init: any) => { await gate; if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError'); return ollamaStream(sumJSON()); }));
    const n = withTranscript();
    const p = enhanceReal(n, null);
    await Promise.resolve(); closeModal(true); release();
    await p;
    expect(shown).toEqual([]);
  });
  it('enhance() chưa chọn model: mở hộp Chưa có AI, không báo, trả false', () => {
    stub('ok'); aiCfg().llm.model = ''; const n = withTranscript();
    expect(enhance(n.id)).toBe(false);
    expect(shown).toEqual([]);
  });
  it('tóm tắt nhanh bấm tay: "Summary ready"', () => {
    const n = withTranscript();
    expect(enhanceLocal(n)).toBe(true);
    expect(titles()).toEqual(['Summary ready']);
  });
  it('enhancePair: cả hai xong → "Summary ready"', async () => {
    stub('ok'); const n = withTranscript();
    await enhancePair(n, [useFor('ollama', 'a:1'), useFor('ollama', 'b:1')]);
    expect(titles()).toEqual(['Summary ready']);
  });
  it('enhancePair: một bên lỗi → "Summary ready"', async () => {
    stub('ok', m => (m === 'a:1' ? 'error' : 'ok')); const n = withTranscript();
    await enhancePair(n, [useFor('ollama', 'a:1'), useFor('ollama', 'b:1')]);
    expect(titles()).toEqual(['Summary ready']);
  });
  it('enhancePair: cả hai lỗi → "Couldn’t create the summary"', async () => {
    stub('ok', 'error'); const n = withTranscript();
    await enhancePair(n, [useFor('ollama', 'a:1'), useFor('ollama', 'b:1')]);
    expect(titles()).toEqual(['Couldn’t create the summary']);
  });
  it('enhancePair: huỷ → không báo', async () => {
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    setFetch(vi.fn(async (_u: string, init: any) => { await gate; if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError'); return ollamaStream(sumJSON()); }));
    const n = withTranscript();
    const p = enhancePair(n, [useFor('ollama', 'a:1'), useFor('ollama', 'b:1')]);
    await Promise.resolve(); closeModal(true); release();
    await p;
    expect(shown).toEqual([]);
  });
});
