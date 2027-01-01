// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* #351: gọi render() ngay trong focusout thì trình duyệt bỏ lần chuyển focus đang dở, chữ gõ tiếp thành phím tắt. Guard đọc thân các
   hàm mà onFocusOut (events/forms.ts) gọi. Thêm nhánh mới vào onFocusOut thì thêm hàm của nó vào HANDLERS. */
const SRC = path.resolve(import.meta.dirname, '../../src');
const read = (f: string) => readFileSync(path.join(SRC, f), 'utf8');
function body(src: string, name: string) {
  const start = src.search(new RegExp(`function ${name}\\(`)); if (start < 0) throw new Error(`Không thấy hàm ${name}`);
  const open = src.indexOf('{', src.indexOf(')', start)); let depth = 0;
  for (let i = open; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1); }
  return src.slice(open);
}
const HANDLERS: [file: string, name: string][] = [
  ['events/forms.ts', 'onFocusOut'], ['events/forms.ts', 'minutesFocusOut'], ['screens/editor.ts', 'patchTask'], ['screens/editor.ts', 'dropDecision'],
  ['screens/folders.ts', 'commitFolderEdit'], ['screens/tags.ts', 'tagEditFocusOut'], ['screens/tags.ts', 'tagMenuFocusOut'], ['transcript/edit.ts', 'editFocusOut'],
];
/** Có từ trước #351, chưa thấy mất chữ: ô đóng lại sau khi lưu */
const ALLOWED: Record<string, string> = { commitFolderEdit: 'đổi tên thư mục ở thanh bên: ô biến mất sau khi lưu' };

describe('guard: không vẽ lại màn trong focusout', () => {
  it.each(HANDLERS)('%s %s', (file, name) => {
    const draws = /(?<![\w.])render(?:Main|Sidebar)?\(/.test(body(read(file), name));
    expect(draws).toBe(name in ALLOWED);
  });
});
