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

/** Sau khi tách: điền tên nhận ra được. ids: người nói → số thứ tự của bộ tách. Công tắc tắt hay lỗi thì trả false, không đổi gì.
    Tên có từ trước lần tách này thành gợi ý, trừ khi giọng đúng là giọng đã đặt tên đó. */
export async function suggestNames(noteId: string, run: number, ids: Map<string, number>): Promise<boolean> {
  const v = bridge()?.voices; const n0 = noteById(noteId); if (!v || !n0) return false;
  const taken = [...new Set(['me', ...n0.transcript.map(l => l[0]), ...Object.keys(n0.speakers || {})])].filter(id => !ids.has(id) && !/^spk\d+$/.test(id)).map(id => String(whoName(n0, id)));
  const got = await v.bind(run, noteId, Object.fromEntries(ids), taken).catch(() => null);
  const n = noteById(noteId); if (!got || !n) return false;
  n.speakers = n.speakers || {}; const guessed: Record<string, string> = {}; const used = new Set(Object.values(got.names));
  for (const id of ids.keys()) {
    const old = givenName(n, id);
    if (got.kept.includes(id) && old) continue;
    const name = got.names[id] || (old && !used.has(old) ? old : '');
    if (name) guessed[id] = n.speakers[id] = name; else n.speakers[id] = defaultOther(n, id);
  }
  if (Object.keys(guessed).length) n.guessed = guessed; else delete n.guessed;
  delete n.chunkCache;
  return Object.keys(got.names).length > 0;
}
