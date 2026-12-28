import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recCfg } from '../../src/config/recording';
import { replaceState, state } from '../../src/core/state';
import { blankNote, whoName } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { DiarizeResult, VoiceChange } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { speakersModal, speakersSave } from '../../src/recording/review';
import { tLine } from '../../src/screens/editor';
import { diarizeNote } from '../../src/transcript/diarize';
import { setSpeaker } from '../../src/transcript/edit';
import { forgetSplit } from '../../src/transcript/voice-names';
import { confirmGuess, LISTEN_MS, rejectGuess } from '../../src/transcript/voices';

/* Nhận giọng (#154) ở renderer: tên gợi ý sau khi tách, xác nhận, bỏ, gộp, sửa dòng; đúng thay đổi nào được gửi sang tiến trình chính. */
vi.mock('../../src/transcript/whisper', async orig => ({ ...await orig<any>(), systemTrack: async () => ({ wav: new Uint8Array([1]), seconds: 60 }) }));
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async () => {}, get: async () => new Blob(['x']), del: async () => {} } }));

const WAV = { wav: new Uint8Array([1, 2, 3]), seconds: 60 };
let bound: any; let need: string[]; let result: DiarizeResult; let onBind: () => void;
const voices = {
  state: vi.fn(async () => ({ on: true, broken: false, profiles: [] })), enable: vi.fn(), remove: vi.fn(), clear: vi.fn(),
  bind: vi.fn(async (_run: number, _note: string, _who: Record<string, number>, _taken: string[]) => { onBind(); return bound; }),
  set: vi.fn(async (_note: string, _c: VoiceChange[]) => { const n = need; need = []; return { need: n }; }),
  listen: vi.fn(async (..._a: any[]) => true),
};
const sent = () => voices.set.mock.calls.map(c => c[1]);
const TWO: DiarizeResult = { ok: true, segments: [[4, 15, 1], [28, 40, 0]] };

function note(speakers: Record<string, string> = { spk2: 'Other side' }): any {
  const n: any = blankNote('Họp nhóm'); n.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: 40, createdAt: 0, channels: 'mic+system' };
  n.transcript = [['me', 'Chào.', 0], ['spk2', 'Chào anh.', 4], ['spk2', 'Em là Lan.', 10], ['me', 'Bắt đầu.', 20], ['spk2', 'Em là Minh.', 30]]; n.tsource = 'whisper-local'; n.speakers = speakers;
  state.notes.unshift(n); return n;
}
const split = (n: any) => diarizeNote(n.id, async () => WAV);
const field = (id: string) => document.querySelector(`#modal-root [data-spk="${id}"]`) as HTMLInputElement;

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.notes = []; state.settings.onboarded = true; recCfg().diarizeLocal = true;
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null });
  bound = { names: {}, kept: [] }; need = []; result = TWO; onBind = () => {}; vi.clearAllMocks();
  (window as any).tawny = { platform: 'darwin', diarize: { run: async () => result, abort() {} }, voices };
});
afterEach(() => { delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('sau khi tách người nói', () => {
  it('điền tên nhận ra, đánh dấu gợi ý trong lời thoại; người không chắc giữ tên mặc định; chưa gửi mẫu giọng nào', async () => {
    const n = note(); bound = { names: { spk3: 'Hùng' }, kept: [] }; await split(n);
    expect(voices.bind.mock.calls[0].slice(1)).toEqual([n.id, { spk2: 1, spk3: 0 }, [String(whoName(n, 'me'))], n.split, {}]);
    expect(n.speakers).toEqual({ spk2: 'Other side 1', spk3: 'Hùng' }); expect(n.guessed).toEqual({ spk3: 'Hùng' }); expect(n.diarized).toBe('a-1');
    expect(tLine(n.transcript[4], 4, n)).toContain('class="t-guess">suggested<'); expect(tLine(n.transcript[1], 1, n)).not.toContain('t-guess');
    expect(voices.set).not.toHaveBeenCalled();
  });
  it('họp 1:1: vẫn gợi ý tên', async () => {
    const n = note(); result = { ok: true, segments: [[4, 40, 0]] }; bound = { names: { spk2: 'Lan' }, kept: [] }; await split(n);
    expect(n.speakers.spk2).toBe('Lan'); expect(n.guessed).toEqual({ spk2: 'Lan' }); expect(JSON.parse(mem.get('tawny-v1')!).notes[0].guessed).toEqual({ spk2: 'Lan' });
  });
  it('công tắc tắt: như trước khi có tính năng này', async () => {
    const n = note({ spk2: 'Chị Hà' }); bound = null; await split(n); expect(n.speakers).toEqual({ spk2: 'Chị Hà', spk3: 'Other side 2' }); expect(n.guessed).toBeUndefined();
  });
  it('tên đặt trước khi tách (spk2 còn là cả kênh máy): thành gợi ý, không gửi mẫu giọng cho tới khi xác nhận', async () => {
    const n = note(); speakersModal(n); field('spk2').value = 'Lan'; speakersSave(n); expect(voices.set).not.toHaveBeenCalled();
    await split(n); expect(n.speakers.spk2).toBe('Lan'); expect(n.guessed).toEqual({ spk2: 'Lan' }); expect(voices.set).not.toHaveBeenCalled();
    confirmGuess(n.id, 'spk2'); expect(sent()).toEqual([[{ id: 'spk2', name: 'Lan' }]]); expect(n.guessed).toEqual({});
  });
  it('tách lại, thứ tự người nói đảo: tên theo giọng; giọng vẫn đúng thì tên giữ nguyên là đã xác nhận', async () => {
    const n = note({ spk2: 'Lan', spk3: 'Hùng' }); n.diarized = 'a-1'; forgetSplit(n); expect(n.diarized).toBeUndefined(); bound = { names: { spk2: 'Hùng', spk3: 'Lan' }, kept: [] }; await split(n);
    expect(n.speakers).toEqual({ spk2: 'Hùng', spk3: 'Lan' });
    const m = note({ spk2: 'Lan', spk3: 'Hùng' }); m.diarized = 'a-1'; forgetSplit(m); bound = { names: { spk3: 'Lan' }, kept: [] }; await split(m); expect(m.splitNames).toBeUndefined(); expect(m.speakers).toEqual({ spk2: 'Other side 1', spk3: 'Lan' });
    const k = note({ spk2: 'Lan' }); bound = { names: {}, kept: ['spk2'] }; await split(k); expect(k.speakers.spk2).toBe('Lan'); expect(k.guessed).toBeUndefined();
  });
  it('chép lại rồi gõ tên mới trước khi tách xong: tên vừa gõ được giữ, tên của lần tách trước theo giọng', async () => {
    const n = note({ spk2: 'Lan', spk3: 'Hùng' }); n.diarized = 'a-1'; forgetSplit(n); speakersModal(n); field('spk2').value = 'Phạm Lan'; speakersSave(n);
    bound = { names: { spk2: 'Lan', spk3: 'Mai' }, kept: [] }; await split(n); expect(n.speakers).toEqual({ spk2: 'Phạm Lan', spk3: 'Mai' }); expect(n.guessed).toEqual(n.speakers);
  });
  it('ghi chú tách bằng bản cũ (không có diarized), chép lại: tên vẫn theo giọng', async () => {
    const n = note({ spk2: 'Lan', spk3: 'Hùng' }); n.transcript[4][0] = 'spk3'; forgetSplit(n); n.transcript[4][0] = 'spk2'; bound = { names: { spk2: 'Hùng', spk3: 'Lan' }, kept: [] }; await split(n); expect(n.speakers).toEqual({ spk2: 'Hùng', spk3: 'Lan' });
  });
  it('gợi ý của lần tách trước không còn giọng khớp thì về tên mặc định', async () => {
    const n = note({ spk2: 'Lan' }); n.guessed = { spk2: 'Lan' }; await split(n); expect(n.speakers.spk2).toBe('Other side 1'); expect(n.guessed).toBeUndefined();
  });
  it('ghi chú vào thùng rác lúc đang nhận giọng: không báo gì', async () => {
    const n = note(); onBind = () => { state.notes = []; }; expect(await split(n)).toBe(false); expect(toasts()).toEqual([]);
  });
});

describe('xác nhận, bỏ, sửa', () => {
  async function guessed() { const n = note(); bound = { names: { spk2: 'Lan', spk3: 'Hùng' }, kept: [] }; await split(n); return n; }
  it('Lưu ở hộp Người nói xác nhận tên gợi ý, kể cả khi không sửa gì; ô có nhãn gợi ý', async () => {
    const n = await guessed(); speakersModal(n); expect(document.querySelector('label[for="spk-spk2"] .t-guess')!.textContent).toBe('suggested');
    speakersSave(n); expect(sent()).toEqual([[{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }]]); expect(n.guessed).toEqual({});
    speakersModal(n); speakersSave(n); expect(sent()).toHaveLength(1); // không còn gì để xác nhận
  });
  it('hộp mở từ trước khi tách xong: ô không sửa không đè tên vừa gợi ý, ô đã sửa thì lưu', async () => {
    const n = note({ spk2: 'Other side' }); speakersModal(n); field('me').value = 'Quang'; bound = { names: { spk2: 'Lan' }, kept: [] }; await split(n);
    speakersSave(n); expect(n.speakers).toMatchObject({ me: 'Quang', spk2: 'Lan' }); expect(n.guessed).toEqual({ spk2: 'Lan' }); expect(sent().flat().filter(c => c.id === 'spk2')).toEqual([]);
  });
  it('tên chung, tên trống và tên của người dùng không thành mẫu giọng', async () => {
    state.settings.name = 'Quang Phùng'; const n = await guessed();
    for (const name of ['Speaker 2', 'Người bên kia 1', '', 'Quang Phung', 'Me']) { speakersModal(n); field('spk3').value = name; speakersSave(n); }
    expect(sent().flat().filter(c => c.id === 'spk3').every(c => c.name === null)).toBe(true);
    speakersModal(n); field('me').value = 'Lan'; speakersSave(n); expect(sent().flat().some(c => c.id === 'me')).toBe(false);
  });
  it('"Không phải": về tên mặc định, việc ghi theo tên đó đi theo, không gửi mẫu giọng', async () => {
    const n = await guessed(); n.enhanced = { summary: '', actions: [{ text: 'Gửi báo giá', owner: 'me', otherOwner: 'Lan', done: false }], decisions: [], questions: [] }; n.chunkCache = {};
    rejectGuess(n.id, 'spk2'); expect(n.speakers.spk2).toBe('Other side 1'); expect(n.guessed).toEqual({ spk3: 'Hùng' }); expect(n.enhanced.actions[0].otherOwner).toBe('Other side 1'); expect(n.chunkCache).toBeUndefined(); expect(voices.set).not.toHaveBeenCalled();
    rejectGuess(n.id, 'spk2'); expect(n.speakers.spk2).toBe('Other side 1');
  });
  it('chuyển hết dòng sang người khác là gộp; Hoàn tác trả lại', async () => {
    const n = await guessed(); confirmGuess(n.id, 'spk2'); confirmGuess(n.id, 'spk3'); voices.set.mockClear();
    setSpeaker(n.id, 4, 'spk2'); expect(sent()).toEqual([[{ id: 'spk3', to: 'spk2', name: 'Lan' }]]);
    ([...document.querySelectorAll('#toast-root button')].filter(b => /Undo/.test(b.textContent!)).pop() as HTMLElement).click(); expect(sent()[1]).toEqual([{ id: 'spk3', to: 'spk2', back: true, name: 'Hùng' }]);
  });
  it('gộp vào người có tên chưa xác nhận: không thành mẫu giọng', async () => {
    const n = await guessed(); setSpeaker(n.id, 4, 'spk2'); expect(sent()).toEqual([[{ id: 'spk3', to: 'spk2', name: null }]]);
  });
  it('chuyển một phần dòng: giọng của người cũ được nghe lại theo các dòng còn lại, gom các lần sửa', async () => {
    const n = await guessed(); confirmGuess(n.id, 'spk2'); voices.set.mockClear(); need = ['spk2'];
    setSpeaker(n.id, 1, 'spk3'); expect(sent()).toEqual([[{ id: 'spk2', redo: true, name: 'Lan' }]]);
    await vi.advanceTimersByTimeAsync(LISTEN_MS + 10); expect(voices.listen).toHaveBeenCalledTimes(1);
    expect(voices.listen.mock.calls[0][3]).toEqual({ spk2: [[10, 20]] }); expect(sent().at(-1)).toEqual([{ id: 'spk2', name: 'Lan', heard: true }]);
  });
  it('đang xử lý việc khác thì chờ; đổi dòng trong lúc nghe thì nghe lại; bỏ tên thì thôi', async () => {
    const n = await guessed(); confirmGuess(n.id, 'spk2'); voices.set.mockClear(); need = ['spk2']; proc.noteId = 'khac';
    setSpeaker(n.id, 1, 'spk3'); await vi.advanceTimersByTimeAsync(LISTEN_MS * 3); expect(voices.listen).not.toHaveBeenCalled(); proc.noteId = null;
    voices.listen.mockImplementationOnce(async () => { n.transcript[1][0] = 'spk2'; return true; });
    await vi.advanceTimersByTimeAsync(LISTEN_MS + 10); expect(sent().at(-1)).toEqual([{ id: 'spk2', name: 'Lan', redo: true }]);
  });
  it('file ghi âm đã xoá: sửa một dòng không làm mất mẫu giọng đã có tên', async () => {
    const n = await guessed(); confirmGuess(n.id, 'spk2'); voices.set.mockClear(); delete n.audio; setSpeaker(n.id, 1, 'spk3'); expect(sent()).toEqual([]);
  });
});
