// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from '@typescript/typescript6'; // TS 7 không có JS API; gói tương thích chính thức giữ API 6.0
import { describe, expect, it } from 'vitest';

/* Guard #349: đọc thẳng `owner` của một việc rồi hiện tên thì việc của người ngoài danh sách người dự mang tên người dùng app.
   Lấy tên qua ownerName() ở src/data/people.ts. Quét bằng AST: a.owner, a?.owner, a['owner'], const { owner } = a. */
const ROOT = path.resolve(import.meta.dirname, '../..');
/** Chỗ được đọc hay ghi thẳng: file → [số chỗ, lý do]. Thêm chỗ mới thì ghi rõ vì sao không hiện tên. */
const ALLOW: Record<string, [number, string]> = {
  'src/data/people.ts': [9, 'Nơi đặt luật (outsideOwner, unassigned, ownerName) và nơi chuyển việc sang người khác'],
  'src/transcript/voice-names.ts': [5, 'Đổi id người nói của việc khi tách lại hay ghi đè; tên bằng chữ lấy từ whoName, không hiện'],
  'src/events/forms.ts': [1, 'Ghi người vừa chọn (set-owner), không đọc'],
  'src/export/minutes-page.ts': [1, 'Hàm owner của MinutesView, không phải owner của việc'],
  'src/export/share-page.ts': [2, 'Gom id để đánh số Person N; hàm owner của names()'],
  'src/screens/editor.ts': [1, 'Ô chọn người làm: so id với danh sách, tên lấy từ ownerChoices và ownerName'],
  'src/reminders/link.ts': [3, 'So owner với "me" và với bản cũ để chọn việc gửi sang Lời nhắc, không hiện tên'],
  'src/export/send-doc.ts': [1, 'Hàm owner của names(), không phải owner của việc'],
  'electron/send-doc.ts': [2, 'Tên người làm renderer đã tính bằng ownerName (#155), không phải owner của việc'],
  'electron/send-slack.ts': [2, 'Như electron/send-doc.ts'],
  'electron/send-notion.ts': [2, 'Như electron/send-doc.ts'],
  'electron/updater.ts': [2, 'REPO.owner của GitHub, không phải việc'],
};
export function ownerReads(code: string, file = 'x.ts'): number {
  let count = 0;
  const visit = (n: ts.Node) => {
    if (ts.isPropertyAccessExpression(n) && n.name.text === 'owner') count++;
    else if (ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) && n.argumentExpression.text === 'owner') count++;
    else if (ts.isBindingElement(n) && ts.isObjectBindingPattern(n.parent)) { const key = n.propertyName || n.name; if ((ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && key.text === 'owner') count++; }
    ts.forEachChild(n, visit);
  };
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true)); return count;
}

describe('đọc thẳng owner của việc', () => {
  it('chỉ ở các chỗ đã ghi lý do', () => {
    const found: Record<string, number> = {};
    for (const dir of ['src', 'electron']) for (const f of readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })) {
      if (!f.endsWith('.ts')) continue;
      const code = readFileSync(path.join(ROOT, dir, f), 'utf8'); if (!code.includes('owner')) continue;
      const n = ownerReads(code, f); if (n) found[`${dir}/${f.split(path.sep).join('/')}`] = n;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(ALLOW).map(([f, [n]]) => [f, n])));
  });
  it('bắt mọi cách viết; không bắt khoá khi tạo object hay comment', () => {
    for (const s of ['a.owner', 'a?.owner', 'a\n  .owner', "a['owner']", 'const { owner } = a', 'const { owner: who } = a', 'f(({ owner }) => owner)']) expect(ownerReads(s), s).toBe(1);
    for (const s of ["const a = { owner: 'me' }", '// a.owner', "'a.owner'", 'a.otherOwner']) expect(ownerReads(s), s).toBe(0);
  });
});
