import './helpers/env';
import { describe, expect, it } from 'vitest';
import type { TranscriptLine } from '../../src/data/types';
import { OTHER_SPEAKER, speakerOf, trackOf } from '../../src/transcript/channels';
import { whisperLines } from '../../src/transcript/whisper';
import { dropEcho } from '../../src/transcript/whisper-lines';

const seg = (start: number, end: number, text: string) => ({ start, end, text, words: [{ word: ' ' + text }] });

describe('người nói theo track (#287)', () => {
  it('mọi dòng của một lần chép là của track đã nghe; chỉ có micro thì là "Tôi"', () => {
    const data = { segments: [seg(0, 1, 'Một.'), seg(1, 2, 'Hai.')] };
    expect(whisperLines(data).map(l => l[0])).toEqual(['me', 'me']);
    expect(whisperLines(data, speakerOf('them')).map(l => l[0])).toEqual([OTHER_SPEAKER, OTHER_SPEAKER]);
    expect(speakerOf('me')).toBe('me'); expect(speakerOf(undefined)).toBe('me');
  });
  it('server chỉ trả text: vẫn đúng người nói', () => { expect(whisperLines({ text: 'Hello.' }, OTHER_SPEAKER)).toEqual([[OTHER_SPEAKER, 'Hello.', 0]]); });
  it('đoạn ghép tiếp chữ bị tách giữ người nói', () => {
    expect(whisperLines({ segments: [seg(0, 2, 'về k'), { start: 2, end: 4, text: 'ế hoạch.', words: [{ word: 'ế' }] }] }, OTHER_SPEAKER)).toEqual([[OTHER_SPEAKER, 'về kế hoạch.', 0, 4]]);
  });
  it('trackOf: dòng đã đổi người nói thì không còn biết track nào', () => {
    expect(trackOf(['me', 'a', 0, 1])).toBe('me'); expect(trackOf([OTHER_SPEAKER, 'a', 0, 1])).toBe('them');
    expect(trackOf(['minh', 'a', 0, 1])).toBe('them'); expect(trackOf(['me', 'a', 0, 1, 1])).toBe('me'); expect(trackOf(['me', 'a', 0, 1, 2])).toBeNull();
  });
});

describe('dropEcho: câu của "Bạn" chỉ lặp lại lời người khác', () => {
  const them: TranscriptLine[] = [[OTHER_SPEAKER, 'Chúng ta sẽ phát hành bản beta vào thứ sáu tuần này.', 10, 14]];
  const kept = (text: string, from = 10.3, to = 14.2) => dropEcho([['me', text, from, to]], them, () => true).length === 1;
  it('cùng lúc và gần đủ chữ, kể cả nghe sai dấu hay sai vài chữ: bỏ', () => {
    expect(kept('Chúng ta sẽ phát hành bản beta vào thứ sáu tuần này.')).toBe(false);
    expect(kept('chung ta se phat hanh bang beta vào thứ sáu tuần')).toBe(false);
  });
  it('câu khác, câu ngắn, hay cùng câu nhưng khác lúc: giữ', () => {
    expect(kept('Mình nghĩ thứ sáu thì hơi gấp, để tuần sau được không?')).toBe(true);
    expect(kept('Thứ sáu.')).toBe(true);
    expect(kept('Chúng ta sẽ phát hành bản beta vào thứ sáu tuần này.', 20, 24)).toBe(true);
  });
  it('câu trả lời thật nhắc lại chữ của câu hỏi: giữ', () => {
    const stays = (theirs: string, a: number, b: number, mine: string, from: number, to: number) => dropEcho([['me', mine, from, to]], [[OTHER_SPEAKER, theirs, a, b]], () => true).length === 1;
    expect(stays('Phương án này có làm được trong tuần này không?', 2, 6, 'Làm được trong tuần này.', 6.4, 7.9)).toBe(true);
    expect(stays('Vậy mình chốt họp vào thứ sáu tuần sau nhé.', 2, 6, 'Thứ sáu tuần sau nhé.', 6.5, 8)).toBe(true);
    expect(stays('I think Friday works for the team and for me.', 2, 6, 'Friday works for me.', 6.3, 7.5)).toBe(true);
    // Nói chen giữa câu dài: các chữ có trong câu đó nhưng nằm rải rác
    expect(stays('Anh có thấy phương án này được triển khai trong tháng này không', 3, 12, 'Có được không?', 8, 9)).toBe(true);
    // Bắt đầu khi họ sắp nói xong: phần lớn dòng nằm sau câu của họ
    expect(stays('Vậy mình chốt họp vào thứ sáu tuần sau nhé.', 2, 6, 'Thứ sáu tuần sau nhé.', 5.8, 7.5)).toBe(true);
  });
  it('micro khác hẳn kênh máy ở khoảng đó (đeo tai nghe): giữ dù trùng chữ và cùng lúc', () => {
    const asked: number[][] = []; const line: TranscriptLine = ['me', 'Phát hành bản beta vào thứ sáu', 11, 13];
    expect(dropEcho([line], them, (a, b) => { asked.push([a, b]); return false; })).toEqual([line]); expect(asked).toEqual([[11, 13]]); expect(dropEcho([line], them, () => true)).toEqual([]);
  });
});
