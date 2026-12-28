import { noteById, whoName } from '../data/query';
import { cleanName, placeholderTest } from '../data/speaker-names';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { bridge } from '../platform/bridge';
import { OTHER_NAME } from './channels';

/* Tên người nói do nhận giọng điền (#154). Phần sửa tên và nghe lại file ở voices.ts; file này không import whisper.ts vì diarize.ts dùng nó. */

/** Tên của người nói này là gợi ý, chưa ai xác nhận */
export const isGuess = (n: Note | null | undefined, id: string) => !!n?.guessed && n.guessed[id] !== undefined && n.guessed[id] === n.speakers?.[id];
/** Tên do người dùng đặt cho người khác; null khi là tên chung, gợi ý, hay chính người dùng */
export function givenName(n: Note, id: string): string | null {
  const name = id === 'me' || isGuess(n, id) ? '' : cleanName(n.speakers?.[id] || '');
  return name && !placeholderTest()(name.toLowerCase()) ? name : null;
}

/** Tên mặc định của một người bên kia: chỉ có một người thì "Người bên kia", nhiều người thì đánh số */
export const defaultOther = (n: Note, id: string) => (n.transcript.some(l => /^spk\d+$/.test(l[0]) && l[0] !== id) ? t('transcript.otherSideN', { n: Math.max(1, Number(id.slice(3)) - 1) }) : OTHER_NAME);

/** Sắp chép lại (whisper.ts): spk2 lại là cả kênh máy cho tới khi tách xong. Nhớ tên của lần tách trước, để phân biệt với tên người dùng gõ sau đó. */
export function forgetSplit(n: Note) {
  if (n.diarized || n.transcript.some(l => /^spk\d+$/.test(l[0]) && l[0] !== 'spk2')) n.splitNames = Object.fromEntries(Object.entries(n.speakers || {}).filter(([id]) => /^spk\d+$/.test(id)));
  delete n.diarized;
}

/** Sau khi tách: điền tên nhận ra được. ids: người nói → số thứ tự của bộ tách. Công tắc tắt hay lỗi thì trả false, không đổi gì.
    Tên có từ trước lần tách này thành gợi ý, trừ khi giọng đúng là giọng đã đặt tên đó.
    before: tên của lần tách trước (forgetSplit), theo giọng vì số thứ tự có thể đảo. Tên khác với đó là người dùng vừa gõ: giữ, trừ khi giọng cho thấy tên đó là của người khác. */
export async function suggestNames(noteId: string, run: number, ids: Map<string, number>, before: Record<string, string> = {}): Promise<boolean> {
  const v = bridge()?.voices; const n0 = noteById(noteId); if (!v || !n0) return false;
  const taken = [...new Set(['me', ...n0.transcript.map(l => l[0]), ...Object.keys(n0.speakers || {})])].filter(id => !ids.has(id) && !/^spk\d+$/.test(id)).map(id => String(whoName(n0, id)));
  const got = await v.bind(run, noteId, Object.fromEntries(ids), taken).catch(() => null);
  const n = noteById(noteId); if (!got || !n) return false;
  n.speakers = n.speakers || {}; const guessed: Record<string, string> = {}; const key = (s: string) => cleanName(s).toLowerCase(); const used = new Set(Object.values(got.names).map(x => key(String(x))));
  for (const id of ids.keys()) {
    const old = givenName(n, id);
    if (got.kept.includes(id) && old) continue;
    const mine = got.names[id]; const free = !!old && (!used.has(key(old)) || (!!mine && key(mine) === key(old)));
    const name = free && old !== cleanName(before[id] || '') ? old : mine || (free ? old : '');
    if (name) guessed[id] = n.speakers[id] = name; else n.speakers[id] = defaultOther(n, id);
  }
  if (Object.keys(guessed).length) n.guessed = guessed; else delete n.guessed;
  delete n.chunkCache;
  return Object.keys(got.names).length > 0;
}
