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
  const kept = (text: string, from = 10.3, to = 14.2) => dropEcho([['me', text, from, to]], them).length === 1;
  it('cùng lúc và gần đủ chữ, kể cả nghe sai dấu hay sai vài chữ: bỏ', () => {
    expect(kept('Chúng ta sẽ phát hành bản beta vào thứ sáu tuần này.')).toBe(false);
    expect(kept('chung ta se phat hanh bang beta vào thứ sáu tuần')).toBe(false);
  });
  it('câu khác, câu ngắn, hay cùng câu nhưng khác lúc: giữ', () => {
    expect(kept('Mình nghĩ thứ sáu thì hơi gấp, để tuần sau được không?')).toBe(true);
    expect(kept('Thứ sáu.')).toBe(true);
    expect(kept('Chúng ta sẽ phát hành bản beta vào thứ sáu tuần này.', 20, 24)).toBe(true);
  });
});
