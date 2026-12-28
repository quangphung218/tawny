// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { joinText, wordCount } from '../../src/core/cjk';
import { mergeTurns } from '../../src/transcript/live';
import { dropClipped, dropEcho, dropOverlap, whisperLines } from '../../src/transcript/whisper-lines';

/* #287: tiếng Nhật viết liền, không có dấu cách giữa các từ. Các bước ghép và lọc của lời thoại phải hiểu điều đó, và giữ nguyên với tiếng Việt, tiếng Anh. */
const seg = (text: string, start: number, end: number, first = text.trim().slice(0, 1)) => ({ text, start, end, words: [{ word: first }] });
describe('lời thoại tiếng Nhật', () => {
  it('mỗi đoạn là một dòng, không dồn cả lần chép vào một dòng', () => {
    expect(whisperLines({ segments: [seg('会議を始めましょう。', 0, 2), seg('来週、見積もりを送ります。', 2, 5), seg('ありがとう。', 5, 6)] }, 'spk2').map(l => l[1])).toEqual(['会議を始めましょう。', '来週、見積もりを送ります。', 'ありがとう。']);
  });
  it('tiếng Việt: phần còn lại của chữ bị cắt vẫn được ghép vào dòng trước', () => { expect(whisperLines({ segments: [{ text: ' về k', start: 0, end: 1, words: [{ word: ' về' }] }, { text: 'ế hoạch', start: 1, end: 2, words: [{ word: 'ế' }] }] }, 'me').map(l => l[1])).toEqual(['về kế hoạch']); });
  it('gộp lượt nói: chữ Nhật nối liền, chữ Latin có dấu cách', () => {
    expect(mergeTurns([['spk2', '来週', 0, 1], ['spk2', '送ります', 1.1, 2]] as any).map(l => l[1])).toEqual(['来週送ります']); expect([joinText('Lan', 'さん'), joinText('来週', 'Lan'), joinText('a', 'b'), joinText('', 'b')]).toEqual(['Lanさん', '来週Lan', 'a b', 'b']);
  });
  it('chỗ cắt lặp chữ: bỏ phần đã có; trùng một hai chữ thì giữ', () => {
    const run = (text: string, prev: string) => dropOverlap([['spk2', text, 0, 3]] as any, prev, 1).lines.map(l => l[1]); expect(run('見積もりを送ります', '来週、見積もりを')).toEqual(['送ります']); expect(run('ですから行きます', 'これは本です')).toEqual(['ですから行きます']);
  });
  it('đoạn bị cắt khi đang nói: chỉ bỏ từ cuối, không bỏ cả câu', () => { const { lines, held } = dropClipped([['spk2', '来週の会議で見積もり', 0, 4]] as any); expect(lines[0]![1].length).toBeGreaterThan(4); expect(lines[0]![1] + held![1]).toBe('来週の会議で見積もり'); });
  it('tiếng lọt vào micro: câu lặp bị bỏ, câu trả lời khác được giữ', () => {
    const them = [['spk2', '来週、見積もりをお客様に送ります', 0, 4]] as any; expect(dropEcho([['me', '来週見積もりをお客様に送ります', 0.2, 4]] as any, them, () => true)).toEqual([]); expect(dropEcho([['me', '分かりました、確認してから連絡します', 0.2, 4]] as any, them, () => true)).toHaveLength(1);
  });
  it('đếm chữ: hai chữ Nhật tính một từ', () => { expect([wordCount('来週送る'), wordCount('hai từ'), wordCount('')]).toEqual([2, 2, 0]); });
});
