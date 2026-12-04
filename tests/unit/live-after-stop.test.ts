import { freezeTime, mem, mountApp, modalTitle, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Lời thoại trực tiếp (#61), phần sau khi dừng ghi: kết quả chép trực tiếp × cần tách người nói × tự tóm tắt hay Xem lại × giữ/xoá file.
   Tách người nói, tóm tắt và file ghi âm là bản giả: chỉ kiểm thứ tự (tách trước khi gộp dòng và trước khi xoá file). */
const h = vi.hoisted(() => ({ diarize: false, order: [] as string[], whisperRuns: 0 }));
vi.mock('../../src/transcript/diarize', async orig => {
  const real: any = await orig();
  return {
    ...real,
    shouldDiarize: () => h.diarize,
    canDiarize: () => h.diarize,
    diarizeNote: async (id: string, load: () => Promise<any>) => {
      const { noteById } = await import('../../src/data/query');
      const n = noteById(id)!;
      h.order.push(`diarize(audio=${!!n.audio},lines=${n.transcript.length})`);
      await load().catch(() => {});
      // Chia lại người bên kia: dòng thứ hai thành spk3
      n.transcript = n.transcript.map((l, i) => (i === 1 ? ['spk3', ...l.slice(1)] : l)) as any;
      return true;
    },
  };
});
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async () => {}, get: async () => new Blob(['x']), del: async () => { h.order.push('drop'); }, delPrefix: async () => {}, clear: async () => {} } }));

import { state, replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { blankNote } from '../../src/data/query';
import type { Note, TranscriptLine } from '../../src/data/types';
import { autoProcess } from '../../src/processing';
import { liveDone } from '../../src/recording/capture';
import { reviewSave } from '../../src/recording/review';
import * as whisper from '../../src/transcript/whisper';
import { liveTailBusy, markLiveTail } from '../../src/transcript/live';

const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)); };
let n: Note;
const LIVE: TranscriptLine[] = [['me', 'Hello there.', 0, 1], ['spk2', 'Hi, can you hear me?', 1.5, 3], ['spk2', 'Yes I can.', 3.5, 4.5], ['me', 'Great.', 9, 10]];

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  n = blankNote('Live'); n.tsource = 'whisper-pending'; n.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: 10, createdAt: 0, channels: 'mic+system' } as any;
  n.transcript = LIVE.map(l => [...l]) as any; state.notes.unshift(n);
  h.diarize = false; h.order.length = 0;
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('liveDone: kết quả chép trực tiếp', () => {
  it('đủ, không cần tách: lời thoại xong (whisper-local, live), gộp dòng ngay, không còn bước sau', async () => {
    await liveDone(n, Promise.resolve({ ok: true, lines: 4 }));
    expect(n.tsource).toBe('whisper-local');
    expect(n.whisper).toMatchObject({ live: true });
    expect(n.whisper.post).toBeUndefined();
    expect(n.transcript).toEqual([['me', 'Hello there.', 0, 1], ['spk2', 'Hi, can you hear me? Yes I can.', 1.5, 4.5], ['me', 'Great.', 9, 10]]);
    expect(n.speakers!.spk2).toBeTruthy();
  });
  it('đủ, cần tách người nói: chưa gộp (tách cần từng đoạn của người bên kia), đánh dấu bước sau', async () => {
    h.diarize = true;
    await liveDone(n, Promise.resolve({ ok: true, lines: 4 }));
    expect(n.tsource).toBe('whisper-local');
    expect(n.whisper.post).toBe(true);
    expect(n.transcript).toHaveLength(4);
  });
  it('lỗi giữa chừng: giữ whisper-pending để chạy cả file', async () => {
    await liveDone(n, Promise.resolve({ ok: false, lines: 2 }));
    expect(n.tsource).toBe('whisper-pending');
    expect(n.whisper).toBeUndefined();
  });
  it('không ra dòng nào: giữ whisper-pending để chạy cả file', async () => {
    n.transcript = [];
    await liveDone(n, Promise.resolve({ ok: true, lines: 0 }));
    expect(n.tsource).toBe('whisper-pending');
  });
  it('ghi chú bị xoá trong lúc chờ: không ghi gì', async () => {
    state.notes = state.notes.filter(x => x !== n);
    await liveDone(n, Promise.resolve({ ok: true, lines: 4 }));
    expect(n.tsource).toBe('whisper-pending');
  });
  it('trong lúc chờ đoạn cuối: chạy lại cả file bị chặn (không ra dòng trùng)', async () => {
    let end!: (r: any) => void;
    markLiveTail(n.id, true);
    const p = liveDone(n, new Promise(r => { end = r; }));
    expect(liveTailBusy(n.id)).toBe(true);
    n.tsource = 'whisper-local'; // như khi người dùng bấm Tạo lại lời thoại
    await whisper.whisperTranscribe(n.id, { confirmed: true });
    expect(toasts().join(' ')).toContain('still being finished');
    expect(n.transcript).toHaveLength(4);
    n.tsource = 'whisper-pending';
    end({ ok: true, lines: 4 }); await p;
    expect(liveTailBusy(n.id)).toBe(false);
  });
});

describe('bước sau khi chép trực tiếp: tách người nói → gộp dòng → xoá file → tóm tắt', () => {
  for (const auto of [true, false]) for (const drop of [false, true]) {
    if (auto && drop) continue; // tự tóm tắt không có lựa chọn xoá file (Xem lại mới có)
    it(`${auto ? 'tự tóm tắt' : `Xem lại, ${drop ? 'chỉ giữ lời thoại' : 'giữ file'}`}: tách khi còn file, gộp sau khi tách${drop ? ', xoá file sau cùng' : ''}`, async () => {
      h.diarize = true;
      await liveDone(n, Promise.resolve({ ok: true, lines: 4 }));
      if (auto) autoProcess(n);
      else {
        document.body.insertAdjacentHTML('beforeend', `<input type="radio" name="rv-keep" value="${drop ? 'drop' : 'keep'}" checked>`);
        reviewSave(n, 'enhance');
      }
      await settle();
      expect(h.order[0]).toBe('diarize(audio=true,lines=4)');
      expect(h.order).toEqual(['diarize(audio=true,lines=4)', ...(drop ? ['drop'] : [])]);
      // Rồi mới tóm tắt: chưa chọn model nên tự tóm tắt ra bản tóm tắt nhanh, Xem lại mở hộp chọn model
      if (auto) expect(n.enhanced).not.toBeNull(); else expect(modalTitle()).toBeTruthy();
      // Gộp sau khi tách: dòng spk3 (tách ra) không bị gộp với spk2
      expect(n.transcript.map(l => l[0])).toEqual(['me', 'spk3', 'spk2', 'me']);
      expect(n.whisper.post).toBeUndefined();
      expect(!!n.audio).toBe(!drop);
    });
  }
  it('không cần tách: tự tóm tắt đi thẳng tới tóm tắt, không giải mã file', async () => {
    await liveDone(n, Promise.resolve({ ok: true, lines: 4 }));
    autoProcess(n); await settle();
    expect(h.order).toEqual([]);
    expect(n.enhanced).not.toBeNull();
  });
});
