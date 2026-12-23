import { allNotes } from '../data/trash';
import type { CalState } from '../calendar/sync';
import { esc } from '../core/dom';
import { state } from '../core/state';
import { toast } from '../core/toast';
import { noteWritten } from '../data/notes-store';
import { onSaved, save } from '../data/save';
import { storeIssue } from '../data/store';
import type { ActionItem, Note } from '../data/types';
import { t } from '../i18n';
import { bridge, type ReminderItem, type ReminderOp } from '../platform/bridge';
import { dueOf, isKey, maybeThere, noteKeys, oldActions, reminderTitle, remindersOn, sendable, unlink } from './link';

/* =====================================================================
   Đồng bộ việc của người dùng với app Lời nhắc (#156, bản macOS, mặc định tắt). Chạy khi mở app, khi focus cửa sổ, mỗi 10 phút và sau
   mỗi lần lưu có việc đổi. Một lần chạy: đọc lời nhắc của Tawny → nhận thay đổi từ Apple → ghi thay đổi của Tawny.
   Luật khi hai bên khác nhau, so với reminderSync (giá trị hai bên thống nhất lần trước):
   - Xong/chưa xong: bên nào đổi thì theo bên đó. Chưa có reminderSync thì "đã xong" thắng.
   - Tên, hạn: Tawny ghi sang, chỉ ghi phần Tawny đã đổi. Người dùng sửa trong Lời nhắc thì giữ.
   - Không thấy lời nhắc đã tạo: giữ nguyên việc, không tạo lại. Đọc lỗi thì không đổi gì.
   Lần đồng bộ không ghi được gì thì không tự hẹn lần sau: chờ focus, chu kỳ, hoặc người dùng đổi việc hay cài đặt (tried).
   ===================================================================== */
const EVERY_MS = 10 * 60 * 1000;
const PUSH_MS = 800;
const BATCH = 500;

/** prompt: macOS chưa hỏi hoặc đã quên quyền, chờ người dùng bật lại; nolist: danh sách đã chọn không còn */
export type RemState = CalState | 'prompt' | 'nolist';
/** stale: các lời nhắc đang mở mà việc của chúng chỉ còn ở phiên bản tóm tắt cũ */
export const rem: { state: RemState; lists: { id: string; title: string }[]; stale: { key: string; title: string }[] } = { state: 'off', lists: [], stale: [] };

export const remindersAvailable = () => !!bridge()?.reminders;
// Dữ liệu hỏng chưa sao lưu được (storeIssue blocked) thì không đồng bộ: state đang dùng không phải của người dùng
const active = () => remindersAvailable() && remindersOn() && storeIssue.kind !== 'blocked';

type Tracked = { n: Note; a: ActionItem };
/** Việc đang theo dõi. Khoá sai dạng hay trùng (dữ liệu nhập, ghép tay) thì bỏ khoá ở việc sau. */
function tracked(): { list: Tracked[]; cleaned: boolean } {
  const list: Tracked[] = []; const seen = new Set<string>(); let cleaned = false;
  for (const n of state.notes) for (const a of n.enhanced?.actions || []) {
    if (!a || a.reminderId === undefined) continue;
    if (!isKey(a.reminderId) || seen.has(a.reminderId)) { unlink(a); cleaned = true; continue; }
    seen.add(a.reminderId);
    if (sendable(n, a)) list.push({ n, a });
  }
  return { list, cleaned };
}
function syncedOf(a: ActionItem) {
  const s = a.reminderSync;
  return s && typeof s.title === 'string' && typeof s.due === 'string' && typeof s.done === 'boolean' ? s : null;
}
const want = (a: ActionItem) => ({ title: reminderTitle(a), due: dueOf(a), done: !!a.done });

/** Việc có thay đổi chưa sang Lời nhắc */
function unsent(a: ActionItem) {
  if (a.reminderGone) return false;
  const s = syncedOf(a), w = want(a);
  return s ? s.title !== w.title || s.due !== w.due || s.done !== w.done : !w.done;
}
const waiting = () => state.notes.flatMap(n => (n.enhanced?.actions || []).filter(a => a && isKey(a.reminderId) && sendable(n, a) && unsent(a)));
/** Trạng thái lỗi cần báo ở màn Việc cần làm: có việc chờ gửi mà đồng bộ đang không chạy được */
export function stuck(): RemState | '' { return active() && ['denied', 'missing', 'prompt', 'error', 'nolist'].includes(rem.state) && waiting().length ? rem.state : ''; }
export const remHint = (s: RemState): string => ({
  off: t('reminders.hintOff'), idle: t('reminders.hintIdle'), asking: t('reminders.hintAsking'), ok: t('reminders.hintOk'), prompt: t('reminders.hintPrompt'),
  nolist: t('reminders.hintNoList'), denied: t('reminders.hintDenied'), missing: t('reminders.hintMissing'), error: t('reminders.hintError'),
}[s]);

/** Mọi thứ cần ghi sang Lời nhắc: khoá → giá trị muốn có */
const pending = () => new Map([...(state.settings.reminders?.del || []).map((k): [string, string] => [k, 'remove']), ...waiting().map((a): [string, string] => [a.reminderId as string, JSON.stringify(want(a))])]);
/** Những thứ lần đồng bộ gần nhất đã thử ghi. Mục còn chờ mà giống hệt lần đó thì đã thử và chưa được, lần lưu không hẹn thử lại. */
let tried = new Map<string, string>();
/** Có thay đổi mà lần đồng bộ gần nhất chưa thử, kể cả thay đổi người dùng làm trong lúc nó đang chạy */
function untried() {
  const now = pending();
  for (const k of tried.keys()) if (!now.has(k)) tried.delete(k);
  return [...now].some(([k, v]) => tried.get(k) !== v);
}
/** Khoá của các lệnh lỗi ở lô gần nhất: lô sau xếp cuối, để chúng không chiếm hết chỗ của việc khác */
let failed = new Set<string>();

export interface Plan { ops: (ReminderOp & { a: ActionItem; n: Note; sent: { title: string; due: string; done: boolean } })[]; changed: boolean }
/** So việc của Tawny với lời nhắc vừa đọc. Áp ngay phần nhận từ Apple vào `list`, trả các lệnh cần ghi sang Lời nhắc. */
export function reconcile(list: Tracked[], items: ReminderItem[], removing: string[] = []): Plan {
  const byKey = new Map(items.map(i => [i.key, i])); const used = new Set(list.map(x => x.a.reminderId));
  const out: Plan = { ops: [], changed: false };
  const settle = (a: ActionItem, s: { title: string; due: string; done: boolean }) => { if (a.reminderSent || JSON.stringify(a.reminderSync) !== JSON.stringify(s)) { a.reminderSync = s; delete a.reminderSent; out.changed = true; } };
  for (const { n, a } of list) {
    const base = syncedOf(a); const w = want(a);
    let item = byKey.get(a.reminderId as string);
    if (!item && !base && !a.reminderGone) {
      // Cùng ghi chú, cùng tên, không việc nào giữ khoá (khôi phục bản sao lưu cũ rồi gửi lại): nối vào lời nhắc đó
      item = items.find(i => !i.done && i.note === n.id && i.title === w.title && !used.has(i.key) && !removing.includes(i.key));
      if (item) { used.add(item.key); a.reminderId = item.key; out.changed = true; }
    }
    if (!item) {
      if (a.reminderSent) { delete a.reminderSent; out.changed = true; } // đọc được mà không thấy: lệnh tạo trước đó không thành
      if (base) { if (!a.reminderGone) { a.reminderGone = true; out.changed = true; } continue; }
      if (!a.reminderGone && !w.done) out.ops.push({ op: 'add', key: a.reminderId as string, note: n.id, ...w, notes: t('reminders.from', { title: n.title }), a, n, sent: w });
      continue;
    }
    if (a.reminderGone) { delete a.reminderGone; out.changed = true; }
    const done = !base ? w.done || item.done : w.done !== base.done ? w.done : item.done;
    if (done !== a.done) { a.done = done; out.changed = true; }
    const op = {
      ...((!base || base.title !== w.title) && item.title !== w.title ? { title: w.title } : {}),
      ...((!base || base.due !== w.due) && item.due !== w.due ? { due: w.due } : {}),
      ...(item.done !== done ? { done } : {}),
    };
    const sent = { title: w.title, due: w.due, done };
    if (!Object.keys(op).length) { settle(a, sent); continue; }
    if (!base && !a.reminderSent) { a.reminderSent = true; out.changed = true; }
    out.ops.push({ op: 'update', key: item.key, ...op, a, n, sent });
  }
  return out;
}

let redraw: () => void = () => {};
/** Vẽ lại màn. Đang sửa chữ ở bản tóm tắt thì chờ rời ô: chữ đang gõ chỉ lưu lúc rời ô, mà vẽ lại khớp dòng theo chữ (core/morph.ts). */
function onChange() {
  const el = document.activeElement as HTMLElement | null;
  if (el?.dataset?.enh === undefined || el.getAttribute('contenteditable') !== 'true') { redraw(); return; }
  if (el.dataset.redraw) return;
  el.dataset.redraw = '1';
  el.addEventListener('focusout', () => { delete el.dataset.redraw; setTimeout(onChange, 0); }, { once: true });
}
let running: Promise<void> | null = null;
let again = false;
let askNext = false;

function setState(s: RemState) { if (rem.state === s) return; rem.state = s; onChange(); }

/** Một lần đồng bộ; đang chạy thì chạy thêm một lần sau đó. ask: người dùng vừa bật, được phép hiện hộp xin quyền. */
export function syncReminders(ask = false): Promise<void> {
  if (!active()) { rem.stale = []; setState('off'); return Promise.resolve(); }
  if (ask) askNext = true;
  if (running) { again = true; return running; }
  running = (async () => {
    do { again = false; await run().catch(() => setState('error')); } while (again && active());
    if (!active()) setState('off');
  })().finally(() => { running = null; });
  return running;
}

async function run() {
  const api = bridge()!.reminders!;
  const ask = askNext; askNext = false;
  tried = pending();
  if (rem.state === 'off') setState('idle');
  let st = await api.status();
  if (!('kind' in st) && st.status === 'prompt' && ask && active()) { setState('asking'); st = await api.ask(); }
  if ('kind' in st) { setState(st.kind); return; }
  if (st.status !== 'granted') { setState(st.status); return; }
  const read = await api.read();
  if (!active()) return;
  if ('kind' in read) { setState(read.kind); return; }

  const cfg = state.settings.reminders!;
  const { list, cleaned } = tracked();
  const keep = new Set(list.map(x => x.a.reminderId));
  const before = cfg.del.length; cfg.del = cfg.del.filter(k => isKey(k) && !keep.has(k)); // hoàn tác xoá: việc lại giữ khoá
  const plan = reconcile(list, read.items, cfg.del);
  const open = new Map(read.items.filter(i => !i.done).map(i => [i.key, i.title]));
  const live = new Set(list.map(x => x.a.reminderId));
  const stale = [...new Set(state.notes.flatMap(oldActions).map(a => a.reminderId as string))].filter(k => open.has(k) && !live.has(k) && !cfg.del.includes(k)).map(key => ({ key, title: open.get(key)! }));
  const differs = plan.changed || JSON.stringify(stale) !== JSON.stringify(rem.stale) || JSON.stringify(read.lists) !== JSON.stringify(rem.lists);
  rem.stale = stale; rem.lists = read.lists;

  // Danh sách đã chọn không còn: không tạo được, nhưng vẫn sửa và xoá lời nhắc đã có
  let lost = !!cfg.list && !read.lists.some(l => l.id === cfg.list);
  const todo = [...cfg.del.map(key => ({ op: 'remove' as const, key })), ...plan.ops.filter(o => !(lost && o.op === 'add'))].sort((x, y) => Number(failed.has(x.key)) - Number(failed.has(y.key)));
  const picked = todo.slice(0, BATCH);
  const adds = picked.filter((o): o is Plan['ops'][number] => o.op === 'add');
  adds.forEach(o => { o.a.reminderSent = true; });
  tried = pending();
  // Khoá phải nằm trên đĩa trước khi tạo lời nhắc: app thoát ngay sau đó thì lần sau nhận ra lời nhắc, không tạo thêm
  const written = new Map<string, boolean>();
  if ((plan.changed || cleaned || before !== cfg.del.length || adds.length) && save() && adds.length) {
    bridge()?.flushStorage?.();
    for (const id of new Set(adds.map(o => o.n.id))) written.set(id, await noteWritten(id));
  }
  // Khôi phục, xoá toàn bộ hay tắt trong lúc chờ ghi đĩa: các lệnh này thuộc dữ liệu cũ
  if (!active() || state.settings.reminders !== cfg) { again = true; return; }
  let wrong = false; // có lệnh không ghi được
  for (const o of adds) if (!written.get(o.n.id)) { delete o.a.reminderSent; wrong = true; }
  // Trong lúc chờ, việc có thể đã bị xoá (không tạo nữa) hay được hoàn tác (không xoá nữa)
  const holders = new Map(tracked().list.map(x => [x.a.reminderId as string, x.a]));
  const batch = picked.filter(o => (o.op === 'remove' ? !holders.has(o.key) : holders.has(o.key) && !cfg.del.includes(o.key) && (o.op !== 'add' || written.get(o.n.id))));
  let progress = false;
  if (batch.length) {
    const res = await api.apply(cfg.list, batch.map(o => { const { a: _a, n: _n, sent: _s, ...op } = o as any; return op as ReminderOp; }));
    if ('kind' in res) {
      // Thiếu quyền hay helper không có lệnh: chắc chắn chưa tạo. Lỗi khác (quá giờ, helper thoát giữa chừng): có thể đã tạo
      if (res.kind !== 'error') { adds.forEach(o => { delete o.a.reminderSent; }); save(); }
      if (differs) onChange(); setState(res.kind); return;
    }
    const byKey = new Map(res.results.map(r => [r.key, r])); const now = new Map(tracked().list.map(x => [x.a.reminderId as string, x.a]));
    failed = new Set();
    for (const o of batch) {
      const r = byKey.get(o.key);
      if (r?.kind === 'list') lost = true; else if (!r || (!r.ok && r.kind !== 'missing')) wrong = true;
      if (!r?.ok) failed.add(o.key);
      if (o.op === 'remove') { if (r && (r.ok || r.kind === 'missing')) { const c = state.settings.reminders; if (c) c.del = c.del.filter(k => k !== o.key); progress = true; } continue; }
      const { a: was, sent } = o as Plan['ops'][number];
      // Tóm tắt lại trong lúc chờ thì khoá đã sang việc khác: ghi mốc cho việc đang giữ khoá
      const a = now.get(o.key) || was; if (!r || a.reminderId !== o.key) continue;
      // existed: chưa ghi gì vào lời nhắc có sẵn, lần sau đọc rồi so từng trường
      if (r.ok && !r.existed) { a.reminderSync = sent; delete a.reminderSent; progress = true; } else if (!r.ok && o.op === 'add') delete a.reminderSent;
    }
    save();
  }
  if (todo.length > BATCH && progress) again = true;
  const next: RemState = lost ? 'nolist' : wrong ? 'error' : 'ok';
  if (rem.state === next) { if (differs || batch.length) onChange(); } else setState(next);
}

/** Xoá các lời nhắc này ở lần đồng bộ ngay sau đó. Giữ khoá chờ xoá trên đĩa tới khi xoá được. */
export function queueRemove(keys: string[]) {
  const cfg = state.settings.reminders; if (!cfg || !keys.length) return;
  cfg.del = [...new Set([...cfg.del, ...keys])];
  for (const n of state.notes) for (const a of oldActions(n)) if (keys.includes(a.reminderId as string)) unlink(a);
}

/** Số lời nhắc sẽ hỏi khi xoá các ghi chú này. Đang tắt thì không hỏi: app không được đụng tới Lời nhắc. */
export const keysOf = (notes: Note[]) => (active() ? [...new Set(notes.flatMap(noteKeys))] : []);
export const keyOf = (a: ActionItem): string[] => (active() && maybeThere(a) ? [a.reminderId as string] : []);
/** Ô "Xoá cả lời nhắc" nối vào câu hỏi xác nhận (confirmModal bọc chữ trong <p>); không có lời nhắc thì rỗng. Mặc định giữ. */
export function askRemoveHtml(count: number, label = t('reminders.removeToo', { count: esc(count) })) {
  return count ? `</p><p><label class="od-row" style="--od-gap:8px"><input type="checkbox" id="remove-reminders"><span>${label}</span></label>` : '';
}
export const removeChecked = (root: HTMLElement) => !!root.querySelector<HTMLInputElement>('#remove-reminders')?.checked;
/** Dữ liệu và cài đặt sắp bị thay hết (Xoá toàn bộ, Đặt lại): xoá ngay, không qua hàng chờ. Gồm cả khoá người dùng đã chọn xoá trước đó
    mà chưa xoá được; `all`: người dùng tick ô xoá mọi lời nhắc. */
export function removeNow(all: boolean) {
  const api = bridge()?.reminders; if (!api || !active()) return;
  const keys = [...new Set([...state.settings.reminders!.del.filter(isKey), ...(all ? keysOf(allNotes()) : [])])];
  void (async () => {
    for (let i = 0; i < keys.length; i += BATCH) {
      const r = await api.apply('', keys.slice(i, i + BATCH).map(key => ({ op: 'remove', key })));
      if ('kind' in r || r.results.some(x => !x.ok && x.kind !== 'missing')) return false;
    }
    return true;
  })().catch(() => false).then(ok => { if (!ok) toast(t('reminders.removeFailed'), 'error', 8000); });
}

/** Công tắc ở Cài đặt. Bật: ghi mốc `since` để việc có từ trước không tự gửi, rồi xin quyền. */
export function toggleReminders(on: boolean) {
  const cur = state.settings.reminders;
  state.settings.reminders = { list: cur?.list || '', del: cur?.del || [], since: on ? Date.now() : cur?.since || 0, on };
  save();
  void syncReminders(on);
}
export function setRemindersList(id: string) {
  const cfg = state.settings.reminders; if (!cfg) return;
  cfg.list = id; save();
  void syncReminders();
}

/** Bản macOS: đồng bộ ngay, khi focus cửa sổ, mỗi 10 phút và sau mỗi lần lưu có thay đổi. `changed` vẽ lại màn. */
export function startRemindersSync(changed: () => void) {
  if (!remindersAvailable()) return;
  redraw = changed;
  window.addEventListener('focus', () => { void syncReminders(); });
  setInterval(() => { void syncReminders(); }, EVERY_MS);
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Mọi đường sửa việc (tick, sửa chữ, tóm tắt, đổi phiên bản, hoàn tác) đều đi qua save()
  onSaved(() => {
    if (!active() || timer) return;
    timer = setTimeout(() => { timer = null; if (untried()) void syncReminders(); }, PUSH_MS);
  });
  setTimeout(() => { void syncReminders(); }, 0);
}
