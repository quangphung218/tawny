import { dueTail, isDay, tailDue, withoutDueTail } from '../ai/due';
import { meetingLang, p } from '../ai/prompts';
import { state } from '../core/state';
import { onlyOthers } from '../data/people';
import { isSampleNote } from '../data/sample';
import type { ActionItem, Note } from '../data/types';
import { allLocales } from '../i18n';

/* =====================================================================
   Liên kết một việc với lời nhắc của nó (#156). Phần này chỉ đọc và sửa dữ liệu, không gọi app Lời nhắc (reminders/sync.ts).
   reminderId là khoá ngẫu nhiên do Tawny sinh, không phải mã của Apple. Một khoá chỉ thuộc một việc của một bản tóm tắt.
   ===================================================================== */
const KEY_RE = /^r[0-9a-f]{32}$/;
export const isKey = (v: unknown): v is string => typeof v === 'string' && KEY_RE.test(v);
const newKey = () => 'r' + [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

export const remindersOn = () => !!state.settings.reminders?.on;

/** Việc gửi được: của người dùng, có chữ, không thuộc ghi chú mẫu */
export const sendable = (n: Note, a: ActionItem) => !!a && a.owner === 'me' && typeof a.text === 'string' && !!reminderTitle(a) && !isSampleNote(n.id);
/** Lời nhắc của việc đang có, hoặc có thể đang có, trong app Lời nhắc. Có khoá mà chưa gửi lệnh tạo thì chưa. */
export const maybeThere = (a: ActionItem) => isKey(a.reminderId) && !a.reminderGone && !!(a.reminderSync || a.reminderSent);

/** Tên lời nhắc: chữ của việc; đã có hạn dạng ngày thì bỏ "(hạn: …)" ở cuối */
export function reminderTitle(a: ActionItem): string {
  // electron/reminders.ts bỏ nửa cặp surrogate (chữ bị cắt giữa emoji) trước khi gửi; bỏ ở đây để so đúng với tên đọc về
  const text = a.text.replace(/\p{Cs}/gu, '').replace(/\s+/g, ' ').trim();
  return (dueOf(a) && withoutDueTail(text)) || text;
}
/** Hạn hợp lệ, không thì rỗng (dữ liệu nhập có thể mang giá trị lạ) */
export const dueOf = (a: ActionItem): string => (isDay(a.due) ? a.due : '');

/** Bỏ liên kết (ghi chú nhân đôi: hai việc không được chung một lời nhắc) */
export function unlink(a: ActionItem) { delete a.reminderId; delete a.reminderSync; delete a.reminderSent; delete a.reminderGone; }
/** Giữ khoá, bỏ mốc đồng bộ: lần sau gặp lời nhắc cùng khoá thì nối lại, không gặp thì tạo */
export function relink(a: ActionItem) { if (a.reminderSync && !a.reminderGone) a.reminderSent = true; delete a.reminderSync; delete a.reminderGone; }

function link(n: Note, a: ActionItem) {
  if (a.due === undefined) { const due = tailDue(a.text, n.date); if (due) a.due = due; }
  if (isKey(a.reminderId)) relink(a); else { unlink(a); a.reminderId = newKey(); }
}
/** Người dùng bấm gửi một việc. Việc có lời nhắc đã bị xoá thì tạo lại theo khoá cũ. */
export function sendOne(n: Note, a: ActionItem) { if (sendable(n, a)) link(n, a); }

/** Việc của bản tóm tắt vừa thành bản đang dùng: gửi việc đang mở chưa có khoá. `at`: lúc tạo bản đó; tạo trước lúc bật Lời nhắc thì
    là việc cũ, không tự gửi. Việc model giao cho người khác (otherOwner) cũng không.
    Còn lời nhắc đang mở của bản cũ mà không việc nào nhận: việc mới có thể là chính việc đó viết lại bằng câu khác, nên cũng không tự
    gửi để khỏi trùng; người dùng gửi từng việc ở màn Việc cần làm. */
export function linkNew(n: Note, actions: ActionItem[] | undefined, at: number) {
  const now = real(actions); const held = new Set(now.map(a => a.reminderId));
  const left = oldActions(n).filter(a => isKey(a.reminderId) && !held.has(a.reminderId));
  // Khoá của bản cũ chưa gửi lệnh tạo thì bỏ: đổi lại bản đó không được tự tạo thêm lời nhắc
  left.forEach(a => { if (!maybeThere(a) && !a.reminderGone) unlink(a); });
  const r = state.settings.reminders;
  if (!r?.on || at < r.since || left.some(a => maybeThere(a) && !a.done)) return;
  for (const a of now) if (!a.done && !a.otherOwner && !isKey(a.reminderId) && sendable(n, a)) link(n, a);
}

/** Người dùng sửa chữ của việc: đổi phần "(hạn: …)" thì đọc lại hạn; việc thêm tay được đặt tên lần đầu thì gửi. */
export function setActionText(n: Note, a: ActionItem, text: string) {
  const was = a.text; a.text = text;
  if (dueTail(text) !== dueTail(was)) { const due = tailDue(text, n.date); if (due) a.due = due; else delete a.due; }
  if (text !== was && remindersOn() && allLocales('events.action.new').includes(was)) sendOne(n, a);
}

/** Người dùng sửa hạn ở tờ biên bản (#351): hạn nằm ở cuối chữ của việc như model ghi, nên đọc lại ngày theo cùng luật. Rỗng là bỏ hạn. */
export function setDue(n: Note, a: ActionItem, due: string) {
  const text = withoutDueTail(a.text); const said = due.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  setActionText(n, a, said ? p(meetingLang(n), 'prompts.due', { task: text, due: said }) : text); if (!said) delete a.due;
}

const norm = (s: string) => s.trim().toLowerCase();
/** Dữ liệu khôi phục từ bản sao lưu: giữ khoá đã đồng bộ (gặp lại lời nhắc thì nối), bỏ khoá sai dạng và khoá còn chờ gửi, để khôi phục
    không tự tạo lời nhắc nào */
export function dropUnsent(notes: Note[]) {
  for (const n of notes) for (const a of [...real(n.enhanced?.actions), ...oldActions(n)]) if (a.reminderId !== undefined && !(isKey(a.reminderId) && a.reminderSync)) unlink(a);
}

const words = (a: ActionItem) => new Set(norm(withoutDueTail(a.text)).match(/[\p{L}\p{N}]+/gu) || []);
/** Hệ số Dice trên tập từ, 0–1 */
function likeness(a: Set<string>, b: Set<string>) {
  let both = 0; for (const w of a) if (b.has(w)) both++;
  return a.size + b.size ? 2 * both / (a.size + b.size) : 0;
}
/** Model tóm tắt lại hay đổi vài chữ của cùng một việc */
const SAME_TASK = 0.6;

/** Danh sách việc bị thay bằng danh sách khác (tóm tắt lại, đổi phiên bản): khoá đi theo việc, mỗi khoá một việc.
    Theo khoá, rồi đúng chữ, rồi gần giống (chỉ việc đang mở, để việc khác không bị coi là đã xong; việc của người dùng không khớp gần giống
    với việc của riêng người khác). */
export function carryReminders(n: Note, from: ActionItem[], to: ActionItem[]) {
  let pool = from.filter(a => isKey(a.reminderId));
  const give = (old: ActionItem, a: ActionItem) => {
    unlink(a); a.reminderId = old.reminderId; a.done = old.done;
    if (old.reminderSync) a.reminderSync = { ...old.reminderSync };
    if (old.reminderSent) a.reminderSent = true;
    if (old.reminderGone) a.reminderGone = true;
    pool = pool.filter(o => o !== old);
  };
  for (const a of to) { const old = isKey(a.reminderId) && pool.find(o => o.reminderId === a.reminderId); if (old) give(old, a); }
  for (const a of to) { const old = !a.reminderId && pool.find(o => norm(o.text) === norm(a.text)); if (old) give(old, a); }
  const pairs = to.filter(a => !a.reminderId && !a.done).flatMap(a => pool.filter(o => !o.done && o.owner === a.owner && (o.otherOwner || !onlyOthers(n, a))).map(old => ({ a, old, like: likeness(words(a), words(old)) })))
    .filter(p => p.like >= SAME_TASK).sort((x, y) => y.like - x.like);
  for (const { a, old } of pairs) if (!a.reminderId && pool.includes(old)) give(old, a);
}

/** Dữ liệu nhập hỏng có thể mang null trong danh sách việc */
const real = (l: unknown): ActionItem[] => (Array.isArray(l) ? l.filter(Boolean) : []);
/** Các việc của những phiên bản tóm tắt không đang dùng */
export const oldActions = (n: Note): ActionItem[] => (n.versions || []).flatMap(v => (v.id !== n.vActive ? real(v.data?.actions) : []));

/** Bỏ liên kết của mọi việc trong ghi chú, gồm cả phiên bản cũ */
export function unlinkNote(n: Note) { [...real(n.enhanced?.actions), ...oldActions(n)].forEach(unlink); }
/** Khôi phục ghi chú đã xoá kèm lời nhắc (#316): việc của bản đang dùng giữ khoá, lần đồng bộ sau tạo lại lời nhắc */
export function relinkNote(n: Note) { real(n.enhanced?.actions).filter(maybeThere).forEach(relink); }
/** Khoá của các lời nhắc có thể còn ở app Lời nhắc của một ghi chú, gồm cả phiên bản cũ */
export function noteKeys(n: Note): string[] {
  if (n.unreminded) return []; // trong thùng rác, lời nhắc đã xoá lúc xoá ghi chú
  return [...new Set([...real(n.enhanced?.actions), ...oldActions(n)].filter(maybeThere).map(a => a.reminderId as string))];
}
