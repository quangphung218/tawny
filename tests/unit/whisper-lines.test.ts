import './helpers/env';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { whisperLines } from '../../src/transcript/whisper';
import { SPLIT_JOINED, SPLIT_SEGMENTS } from './helpers/whisper';

/** Đoạn verbose_json với words tách từ text theo khoảng trắng như token của whisper */
const seg = (start: number, text: string) => ({ start, text, words: text.split(/(?= )/).map(word => ({ word })) });

describe('whisperLines: ghép chữ bị tách giữa hai đoạn của whisper.cpp', () => {
  it('token đầu đoạn không có khoảng trắng thì ghép vào chữ cuối đoạn trước: "k" + "ế hoạch" → "kế hoạch"', () => {
    expect(whisperLines({ segments: SPLIT_SEGMENTS })).toEqual([['me', SPLIT_JOINED, 0]]);
  });

  it('verbose_json thật của whisper-server v1.7.6 (ggml-small-q5_1, say -v Linh): đoạn sau mở đầu bằng "ế" → "kế hoạch"', () => {
    const data = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures', 'whisper-verbose-ke-hoach.json'), 'utf8'));
    expect(whisperLines(data)).toEqual([['me', 'Xin chào mọi người, hôm nay chúng ta hợp về kế hoạch Quý 4.', 0]]);
  });

  it('câu tiếng Việt bình thường: mỗi đoạn một dòng, giữ mốc thời gian', () => {
    const data = { segments: [seg(0, ' Xin chào mọi người.'), seg(3, ' Hôm nay mình chốt kế hoạch quý bốn.')] };
    expect(whisperLines(data)).toEqual([['me', 'Xin chào mọi người.', 0], ['me', 'Hôm nay mình chốt kế hoạch quý bốn.', 3]]);
  });

  it('tiếng Anh, số và dấu câu trong đoạn giữ nguyên, không ghép sai', () => {
    const data = { segments: [seg(0, ' So we agreed on Q4.'), seg(2, ' Revenue is 1,200 dollars, up 15%.'), seg(5, ' Ngày 09/10, họp lúc 14:30.')] };
    expect(whisperLines(data).map(l => l[1])).toEqual(['So we agreed on Q4.', 'Revenue is 1,200 dollars, up 15%.', 'Ngày 09/10, họp lúc 14:30.']);
  });

  it('đoạn mở đầu bằng dấu câu dính liền chữ trước thì ghép không chèn khoảng trắng', () => {
    const data = { segments: [seg(0, ' Mình chốt kế hoạch'), { start: 2, text: ', quý bốn.', words: [{ word: ',' }, { word: ' quý' }, { word: ' bốn' }, { word: '.' }] }] };
    expect(whisperLines(data)).toEqual([['me', 'Mình chốt kế hoạch, quý bốn.', 0]]);
  });

  it('đoạn đầu tiên không có khoảng trắng vẫn là một dòng mới', () => {
    expect(whisperLines({ segments: [{ start: 0, text: 'Chào.', words: [{ word: 'Chào' }, { word: '.' }] }] })).toEqual([['me', 'Chào.', 0]]);
  });

  it('không có words (server khác, dữ liệu cũ): giữ nguyên từng đoạn, không đoán trên chữ', () => {
    const data = { segments: [{ start: 0, text: 'Xin chào mọi người.' }, { start: 2, text: 'Hôm nay mình chốt.' }] };
    expect(whisperLines(data).map(l => l[1])).toEqual(['Xin chào mọi người.', 'Hôm nay mình chốt.']);
  });

  it('bỏ đoạn rỗng; không có segments thì dùng text', () => {
    expect(whisperLines({ segments: [seg(0, ' Một.'), { start: 1, text: ' ', words: [] }, seg(2, ' Hai.')] }).map(l => l[1])).toEqual(['Một.', 'Hai.']);
    expect(whisperLines({ text: ' Chỉ có text. ' })).toEqual([['me', 'Chỉ có text.', 0]]);
  });
});
