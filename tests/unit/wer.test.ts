// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { noisy, normWords, readWav, viNumber, wer, writeWav } from '../wer/wer-lib';

/* Hàm tính WER của benchmark whisper (#62, tests/wer): chạy cùng bộ unit để CI giữ đúng, dù benchmark cần model */

describe('wer', () => {
  it('giống hệt là 0; sai một chữ trong bốn là 0,25; thiếu và thừa chữ đều tính', () => {
    expect(wer('xin chào mọi người', 'Xin chào, mọi người!')).toBe(0);
    expect(wer('xin chào mọi người', 'xin chào mọi ngươi')).toBe(0.25);
    expect(wer('xin chào mọi người', 'xin chào')).toBe(0.5);
    expect(wer('xin chào', 'xin chào mọi người')).toBe(1);
    expect(wer('', '')).toBe(0);
  });

  it('số viết bằng chữ số khớp với số đọc bằng chữ; % là phần trăm; NFC', () => {
    expect(wer('ngân sách ba trăm năm mươi triệu đồng', 'Ngân sách 350 triệu đồng.')).toBe(0);
    expect(wer('tăng hai mươi phần trăm', 'tăng 20%')).toBe(0);
    expect(wer('ngày mười lăm', 'ngày 15')).toBe(0);
    expect(wer('quý bốn', 'Quý 4'.normalize('NFD'))).toBe(0);
    expect(normWords('1.200 người')).toEqual(['một', 'nghìn', 'hai', 'trăm', 'người']);
  });

  it('viNumber theo cách đọc thường', () => {
    expect([0, 5, 10, 15, 20, 21, 24, 25, 105, 350, 1000, 2024, 1_500_000].map(viNumber)).toEqual([
      'không', 'năm', 'mười', 'mười lăm', 'hai mươi', 'hai mươi mốt', 'hai mươi tư', 'hai mươi lăm', 'một trăm lẻ năm', 'ba trăm năm mươi',
      'một nghìn', 'hai nghìn không trăm hai mươi tư', 'một triệu năm trăm nghìn',
    ]);
  });

  it('WAV đọc ghi lại được; nhiễu cố định theo seed, có 1 giây im ở đầu', () => {
    const s = Float32Array.from({ length: 1600 }, (_, i) => 0.5 * Math.sin(i / 7));
    const back = readWav(writeWav(s)).samples;
    expect(back.length).toBe(1600); expect(Math.abs(back[100] - s[100])).toBeLessThan(1e-3);
    const a = noisy(s, 1); const b = noisy(s, 1); const c = noisy(s, 2);
    expect(a.length).toBe(1600 + 16000); expect(a).toEqual(b); expect(a).not.toEqual(c);
  });
});
