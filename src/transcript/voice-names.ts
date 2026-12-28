import { noteById, uid, whoName } from '../data/query';
import { cleanName, placeholderTest } from '../data/speaker-names';
import type { ActionItem, Note, NoteAudio, TranscriptLine } from '../data/types';
import { t } from '../i18n';
import { bridge } from '../platform/bridge';
import { detachAudio } from '../recording/files';
import { isOtherName, OTHER_NAME, OTHER_SPEAKER } from './channels';

/* Người nói nào, tên nào, thuộc lượt tách nào (#154). File này không import whisper.ts vì diarize.ts dùng nó.
   spkN chỉ chỉ đúng một người trong một lượt. Lượt mới bắt đầu khi file ghi âm đổi, khi lời thoại đã tách bị thay, và khi tách xong.
   - note.split: id của lượt, '<file>.<lượt>'. Phần file đổi khi ghi chú nhận file ghi âm khác. Thiếu: ghi chú cũ, hay chưa có lượt nào kết thúc.
   - note.namedIn: người nói → lượt mà người dùng đã đặt tên. Chỉ tên của đúng lượt hiện tại mới được gửi đi thành mẫu giọng (profileName).
     Tên mặc định không có namedIn. Khi file ghi âm đổi, mọi tên của file cũ được ghi lượt cũ vào đây, nên tên không có namedIn luôn là của file đang dùng.
   Mọi chỗ đổi file ghi âm hay thay cả lời thoại đi qua replaceContent; tests/unit/voice-splits.test.ts quét src/ để giữ luật này. */

const SPK = /^spk\d+$/;
const keyOf = (s: unknown) => cleanName(String(s ?? '')).toLowerCase();
const fileOf = (split: string) => split.split('.')[0];
/** Lượt hiện tại của ghi chú */
export const splitOf = (n: Pick<Note, 'split'>) => n.split || '';
/** Vẫn là file ghi âm của lượt `split`: việc nền bắt đầu ở lượt đó còn đúng cho ghi chú này */
export const sameFile = (n: Note, split: string) => fileOf(splitOf(n)) === fileOf(split);
const nextSplit = (n: Note, file = fileOf(splitOf(n))) => `${file}.${uid('s')}`;
/** Tên gõ trong hộp mở từ lượt trước: vẫn là tên người dùng vừa gõ, nhưng id người nói là của lượt trước */
const LATE = '+';

/** Tên của người nói này là gợi ý, chưa ai xác nhận */
export const isGuess = (n: Note | null | undefined, id: string) => !!n?.guessed && n.guessed[id] !== undefined && n.guessed[id] === n.speakers?.[id];
/** Tên do người dùng đặt cho người khác; null khi là tên chung, gợi ý, hay chính người dùng */
function givenName(n: Note, id: string): string | null {
  const name = id === 'me' || isGuess(n, id) ? '' : cleanName(n.speakers?.[id] || '');
  return name && !placeholderTest()(name.toLowerCase()) ? name : null;
}
/** Tên được phép gắn với giọng: người dùng đặt hay xác nhận trong đúng lượt này. Ghi chú cũ không có lượt nào thì mọi tên là của lượt đó. */
export const profileName = (n: Note, id: string) => (!SPK.test(id) || (n.namedIn?.[id] ?? '') === splitOf(n) ? givenName(n, id) : null);
/** Người dùng vừa đặt, đổi, xoá hay xác nhận tên của người nói này */
export function markNamed(n: Note, id: string) {
  if (n.guessed) delete n.guessed[id];
  if (SPK.test(id) && splitOf(n)) n.namedIn = { ...n.namedIn, [id]: splitOf(n) };
}

/** Tên mặc định của một người bên kia: chỉ có một người thì "Người bên kia", nhiều người thì đánh số */
export const defaultOther = (n: Note, id: string) => (n.transcript.some(l => SPK.test(l[0]) && l[0] !== id) ? t('transcript.otherSideN', { n: Math.max(1, Number(id.slice(3)) - 1) }) : OTHER_NAME);

/* ---------- Đi từ lượt này sang lượt khác ---------- */
/** Người nói và giờ của từng dòng trong một lượt, để tìm lại đúng người ở lượt sau. done: lượt đã tách, mỗi spkN là một người */
export interface SplitView { split: string; done: boolean; spans: [who: string, from: number, to: number][] }
const spansOf = (lines: TranscriptLine[]): SplitView['spans'] => lines.map((l, i) => { const from = l[2] || 0; return [l[0], from, Math.max(from + 1, l[3] ?? lines[i + 1]?.[2] ?? 0)]; });
const wasSplit = (n: Note) => !!n.diarized || n.transcript.some(l => SPK.test(l[0]) && l[0] !== OTHER_SPEAKER);
export const viewSplit = (n: Note): SplitView => ({ split: splitOf(n), done: wasSplit(n), spans: spansOf(n.transcript) });
/** Lượt đã tách gần nhất của mỗi ghi chú. Chỉ trong bộ nhớ: app mở lại thì tên cũ theo số thứ tự, và vẫn chỉ là gợi ý */
const last = new Map<string, SplitView>();
/** Người nói của lượt trước → người nói bây giờ: chồng giờ nhiều nhất, mỗi người một chỗ */
function follow(view: SplitView, now: TranscriptLine[]): Map<string, string> {
  const sum = new Map<string, number>(); const spans = spansOf(now).filter(s => SPK.test(s[0]));
  for (const [a, from, to] of view.spans) if (SPK.test(a)) for (const [b, s, e] of spans) { const d = Math.min(to, e) - Math.max(from, s); if (d > 0) sum.set(`${a} ${b}`, (sum.get(`${a} ${b}`) || 0) + d); }
  const out = new Map<string, string>(); const taken = new Set<string>();
  for (const [k] of [...sum].sort((x, y) => y[1] - x[1])) { const [a, b] = k.split(' '); if (!out.has(a) && !taken.has(b)) { out.set(a, b); taken.add(b); } }
  return out;
}

/** Việc trong biên bản ghi theo id người nói: sang id mới của người đó, không còn thì giữ tên bằng chữ. Gọi khi speakers còn tên cũ. */
function moveOwners(n: Note, to: (id: string) => string | undefined) {
  const lists = [n.enhanced, ...(n.versions || []).map(v => v?.data)].map(e => e?.actions).filter(Array.isArray) as ActionItem[][];
  for (const a of new Set(lists.flat())) if (SPK.test(a.owner)) { const id = to(a.owner); if (id) a.owner = id; else { a.otherOwner = String(whoName(n, a.owner)); a.owner = 'me'; } }
}

/** Lời thoại đã tách sắp bị thay, vẫn file ghi âm đó: spk2 lại là cả kênh máy cho tới khi tách xong */
export function forgetSplit(n: Note) {
  if (!wasSplit(n)) return;
  last.set(n.id, viewSplit(n)); n.split = nextSplit(n); delete n.diarized;
}
/** Chỗ duy nhất đổi file ghi âm hay thay cả lời thoại của ghi chú.
    audio: file mới; null là bỏ file để ghi lại hay nhập lời thoại; thiếu là vẫn file đó. lines: lời thoại mới; thiếu là giữ.
    File khác thì tên người bên kia và gợi ý của file cũ bị bỏ cùng lời thoại cũ. Bản ghi vừa dừng, vừa khôi phục (chỉ có audio, ghi chú chưa có file)
    là của chính lời thoại trực tiếp đang có. Trả hàm xoá file cũ, gọi sau save(). */
export function replaceContent(n: Note, by: { audio?: NoteAudio | null; lines?: TranscriptLine[] }): () => void {
  const empty = !n.audio && !n.transcript.length && !n.split && !Object.keys(n.speakers || {}).some(id => SPK.test(id));
  const stale = !!n.diarized && !!n.audio && n.audio.id !== n.diarized;
  if (stale || (by.audio !== undefined && !empty && (by.audio === null || !!by.lines || !!n.audio || !!n.diarized))) {
    for (const id of Object.keys(n.speakers || {})) if (SPK.test(id) && n.namedIn?.[id] === undefined) n.namedIn = { ...n.namedIn, [id]: splitOf(n) };
    n.split = nextSplit(n, uid('f')); last.delete(n.id); delete n.diarized; delete n.splitNames;
  } else if (by.lines) forgetSplit(n);
  const dropOld = by.audio === undefined ? () => {} : detachAudio(n);
  if (by.audio) n.audio = by.audio;
  if (by.lines) {
    n.transcript = by.lines;
    const gone = Object.keys(n.speakers || {}).filter(id => SPK.test(id) && n.namedIn?.[id] !== undefined && fileOf(n.namedIn[id]) !== fileOf(splitOf(n)));
    moveOwners(n, id => (gone.includes(id) ? undefined : id));
    for (const id of gone) { delete n.speakers![id]; if (n.guessed) delete n.guessed[id]; if (n.namedIn) delete n.namedIn[id]; }
  }
  return dropOld;
}

/** Các lượt mà kho giọng đã trả lời (công tắc bật): tên khác lượt mang nhãn gợi ý. Công tắc tắt thì không có nhãn. */
const listened = new Set<string>();
/** Bộ tách vừa xong: hỏi tên theo giọng, rồi đổi lời thoại, lượt và tên cùng một lúc. was: lượt lúc bắt đầu tách. ids: người nói → số thứ tự của bộ tách.
    Trả false, không đổi gì, khi ghi chú đã xoá hay đã nhận file ghi âm khác. Tên của mỗi người, theo thứ tự ưu tiên:
    1. giọng vẫn đúng là giọng người dùng đã đặt tên ở lượt trước: giữ tên, là tên đã xác nhận;
    2. tên người dùng gõ sau lượt trước, trừ khi giọng cho thấy tên đó là của người khác;
    3. tên theo giọng; 4. tên ở lượt trước của người nói cùng giờ. 2, 3 và 4 là gợi ý. */
export async function finishSplit(noteId: string, was: { split: string; audio: string }, run: number, ids: Map<string, number>, lines: TranscriptLine[]): Promise<boolean> {
  const cur = () => { const n = noteById(noteId); return n && splitOf(n) === was.split && (!n.audio || n.audio.id === was.audio) ? n : null; };
  const n0 = cur(); if (!n0) return false; const text = n0.transcript;
  const split = nextSplit(n0); const v = bridge()?.voices;
  const taken = [...new Set(['me', ...lines.map(l => l[0]), ...Object.keys(n0.speakers || {})])].filter(id => !SPK.test(id)).map(id => String(whoName(n0, id)));
  // Kho giọng lỗi thì như không nhận ra ai: tên cũ thành gợi ý
  const got = v ? await v.bind(run, noteId, Object.fromEntries(ids), taken, split, n0.namedIn || {}).catch(() => ({ names: {} as Record<string, string>, kept: [] as string[] })) : null;
  const n = cur(); if (!n || n.transcript !== text) return false;

  const typed = new Map<string, string>(), before = new Map<string, string>(); const view = n.diarized ? viewSplit(n) : last.get(n.id); const now = view && follow(view, lines);
  const unsure = new Set<string>(); const at = (id: string) => (now ? now.get(id) : id);
  for (const id of Object.keys(n.speakers || {})) {
    const name = SPK.test(id) && givenName(n, id); if (!name) continue;
    const tag = n.namedIn?.[id]; const late = !!tag?.endsWith(LATE);
    // Ghi chú cũ đang chờ tách: splitNames là tên của lượt trước
    const fresh = late || (!n.diarized && (tag ?? '') === was.split && !(n.splitNames && n.splitNames[id] === n.speakers![id]));
    if (fresh && (tag !== undefined || n.splitNames)) unsure.add(id);
    const to = fresh && !late ? id : at(id); if (to) (fresh ? typed : before).set(to, name);
  }
  const names = { ...got?.names }; const kept = (got?.kept || []).filter(id => givenName(n, id) && !unsure.has(id));
  const out = new Map<string, string>(kept.map(id => [id, givenName(n, id)!])); const holder = new Map<string, string>();
  for (const [id, name] of [...Object.entries(names), ...out]) holder.set(keyOf(name), id);
  const give = (id: string, name?: string) => { if (!name || out.has(id) || (holder.get(keyOf(name)) ?? id) !== id) return; out.set(id, name); holder.set(keyOf(name), id); };
  const words = (s: string) => keyOf(s).split(' ');
  const all = [...new Set([...ids.keys(), ...lines.map(l => l[0]).filter(id => SPK.test(id))])];
  for (const id of all) give(id, typed.get(id));
  for (const id of all) { const mine = names[id]; const old = before.get(id); give(id, mine && old && words(mine).every(w => words(old).includes(w)) ? old : mine); } // "Phạm Lan" người dùng đã viết, hồ sơ ghi "Lan"
  for (const id of all) give(id, before.get(id));

  if (now) moveOwners(n, at);
  n.transcript = lines; n.split = split; n.diarized = was.audio; delete n.splitNames; last.delete(n.id);
  const speakers = n.speakers = n.speakers || {}; const guessed: Record<string, string> = {}; const namedIn: Record<string, string> = {}; const generic = placeholderTest();
  for (const id of Object.keys(speakers)) if (SPK.test(id) && !all.includes(id)) delete speakers[id];
  for (const id of all) {
    const name = out.get(id);
    if (!name) { if (got || !speakers[id] || isOtherName(speakers[id]) || !generic(keyOf(speakers[id]))) speakers[id] = defaultOther(n, id); continue; }
    speakers[id] = name; namedIn[id] = kept.includes(id) ? split : `${fileOf(split)}.`; if (got && !kept.includes(id)) guessed[id] = name;
  }
  n.namedIn = namedIn; if (Object.keys(guessed).length) n.guessed = guessed; else delete n.guessed;
  if (got) listened.add(split);
  delete n.chunkCache;
  return true;
}

/** Tên gõ trong hộp mở từ lượt `view`, lưu khi ghi chú đã sang lượt khác: chỉ là gợi ý, cho đúng người của lượt đó. Kết quả giống như lưu trước khi đổi lượt.
    Ghi chú đã nhận file khác thì bỏ: tên đó là của cuộc họp cũ. Trả true khi có tên đổi. */
export function nameLate(n: Note, view: SplitView, typed: [id: string, name: string][]): boolean {
  if (fileOf(view.split) !== fileOf(splitOf(n))) return false;
  const generic = placeholderTest(); const names = typed.map(([id, v]) => [id, cleanName(v)]).filter(([, v]) => v && !generic(v.toLowerCase()));
  const speakers = n.speakers = n.speakers || {};
  const put = (id: string, name: string, tag: string) => { speakers[id] = name; if (n.guessed) delete n.guessed[id]; n.namedIn = { ...n.namedIn, [id]: tag }; };
  if (!n.diarized) { for (const [id, name] of names) put(id, name, view.split + LATE); return names.length > 0; }
  const now = view.done ? follow(view, n.transcript) : null; const to = new Map(names.flatMap(([id, name]): [string, string][] => { const x = now ? now.get(id) : id; return x ? [[x, name]] : []; }));
  const others = new Set(n.transcript.map(l => l[0]).filter(id => !to.has(id)).map(id => keyOf(whoName(n, id)))); let changed = false;
  for (const [id, name] of to) {
    if (others.has(keyOf(name)) || speakers[id] === name) continue;
    put(id, name, `${fileOf(splitOf(n))}.`); changed = true;
    if (listened.has(splitOf(n))) n.guessed = { ...n.guessed, [id]: name };
  }
  return changed;
}
