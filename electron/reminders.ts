import { execFile } from 'node:child_process';
import { ipcMain } from 'electron';
import { findHelper } from './system-audio.js';

/* Lời nhắc của macOS qua tawny-helper reminders (native/tawny-helper/Reminders.swift, EventKit, #156). Renderer chỉ gửi khoá do Tawny
   sinh; helper tìm lời nhắc theo dấu chứa khoá đó, nên mã lạ không trỏ được tới lời nhắc khác của người dùng.
   Các lệnh chạy lần lượt: hai lần đồng bộ chồng nhau không cùng tạo một lời nhắc. */

const STATUS_TIMEOUT_MS = 5000;
const ASK_TIMEOUT_MS = 120000;
const DATA_TIMEOUT_MS = 90000;
const MAX_OUTPUT = 32 * 1024 * 1024;
export const MAX_OPS = 1000;

export type RemindersKind = 'missing' | 'denied' | 'error';
export type RemindersFail = { ok: false; kind: RemindersKind };
export type RemindersStatus = { ok: true; status: 'granted' | 'prompt' | 'denied' } | RemindersFail;
export interface ReminderItem { key: string; note: string; title: string; due: string; done: boolean }
export type RemindersRead = { ok: true; lists: { id: string; title: string }[]; items: ReminderItem[] } | RemindersFail;
export type ReminderOp =
  | { op: 'add'; key: string; note: string; title: string; due: string; done: boolean; notes: string }
  | { op: 'update'; key: string; title?: string; due?: string; done?: boolean }
  | { op: 'remove'; key: string };
export type ReminderResult = { key: string; ok: boolean; existed?: boolean; kind?: 'missing' | 'list' | 'error' };
export type RemindersApply = { ok: true; results: ReminderResult[] } | RemindersFail;

const STATUSES = new Set(['granted', 'prompt', 'denied']);
const KEY_RE = /^r[0-9a-f]{32}$/;
const NOTE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DUE_RE = /^(\d{4}-\d{2}-\d{2})?$/;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const fail = (kind: RemindersKind): RemindersFail => ({ ok: false, kind });

/** Một lệnh reminders. Helper cũ không có lệnh này thoát 64: missing, như máy không có helper. */
function runHelper(bin: string, flag: string, timeout: number, input?: string): Promise<any> {
  return new Promise(resolve => {
    const child = execFile(bin, ['reminders', flag], { timeout, windowsHide: true, maxBuffer: MAX_OUTPUT }, (err, stdout) => {
      if ((err as { code?: unknown } | null)?.code === 64) { resolve(fail('missing')); return; }
      try { resolve(JSON.parse(String(stdout).split('\n')[0])); } catch { resolve(null); }
    });
    // Helper thoát trước khi đọc hết stdin thì ghi lỗi EPIPE; kết quả lấy từ mã thoát và stdout ở trên
    child.stdin?.on('error', () => {});
    child.stdin?.end(input ?? '');
  });
}
const kindOf = (res: any): RemindersFail => fail(res?.kind === 'denied' || res?.kind === 'missing' ? res.kind : 'error');

async function permission(bin: string | null, flag: string, timeout: number): Promise<RemindersStatus> {
  if (!bin) return fail('missing');
  const res = await runHelper(bin, flag, timeout);
  return res?.ok === true && STATUSES.has(res.status) ? { ok: true, status: res.status } : kindOf(res);
}
export const remindersStatus = (bin: string | null) => permission(bin, '--status', STATUS_TIMEOUT_MS);
/** Chưa hỏi thì macOS hiện hộp xin quyền Lời nhắc */
export const remindersAsk = (bin: string | null) => permission(bin, '--ask', ASK_TIMEOUT_MS);

export async function remindersRead(bin: string | null): Promise<RemindersRead> {
  if (!bin) return fail('missing');
  const res = await runHelper(bin, '--read', DATA_TIMEOUT_MS);
  if (res?.ok !== true || !Array.isArray(res.lists) || !Array.isArray(res.items)) return kindOf(res);
  return {
    ok: true,
    lists: res.lists.filter((l: any) => l && str(l.id)).map((l: any) => ({ id: l.id, title: str(l.title) })),
    items: res.items.filter((i: any) => i && KEY_RE.test(str(i.key)) && typeof i.done === 'boolean')
      .map((i: any) => ({ key: i.key, note: str(i.note), title: str(i.title), due: DUE_RE.test(str(i.due)) ? str(i.due) : '', done: i.done })),
  };
}

/** Chỉ giữ các trường đã khai; một mục sai dạng thì null */
export function cleanOps(raw: unknown): ReminderOp[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_OPS) return null;
  const out: ReminderOp[] = [];
  for (const o of raw) {
    if (!o || !KEY_RE.test(str(o.key))) return null;
    if (o.op === 'remove') { out.push({ op: 'remove', key: o.key }); continue; }
    if ((o.title !== undefined && !str(o.title)) || (o.due !== undefined && !(typeof o.due === 'string' && DUE_RE.test(o.due))) || (o.done !== undefined && typeof o.done !== 'boolean')) return null;
    if (o.op === 'add' && o.title !== undefined && NOTE_RE.test(str(o.note))) out.push({ op: 'add', key: o.key, note: o.note, title: o.title, due: str(o.due), done: o.done === true, notes: str(o.notes) });
    else if (o.op === 'update') out.push({ op: 'update', key: o.key, ...(o.title !== undefined ? { title: o.title } : {}), ...(o.due !== undefined ? { due: o.due } : {}), ...(o.done !== undefined ? { done: o.done } : {}) });
    else return null;
  }
  return out;
}

export async function remindersApply(bin: string | null, list: unknown, raw: unknown): Promise<RemindersApply> {
  if (!bin) return fail('missing');
  const ops = cleanOps(raw);
  if (typeof list !== 'string' || !ops) return fail('error');
  const res = await runHelper(bin, '--apply', DATA_TIMEOUT_MS, JSON.stringify({ list, ops }));
  if (res?.ok !== true || !Array.isArray(res.results)) return kindOf(res);
  return { ok: true, results: res.results.filter((r: any) => r && str(r.key)).map((r: any) => ({ key: r.key, ok: r.ok === true, ...(r.existed === true ? { existed: true } : {}), ...(r.ok === true ? {} : { kind: r.kind === 'missing' || r.kind === 'list' ? r.kind : 'error' }) })) };
}

let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(run: () => Promise<T>): Promise<T> {
  const p = queue.then(run);
  queue = p.catch(() => {});
  return p;
}

export function setupReminders(isAppUrl: (url: string) => boolean) {
  ipcMain.handle('tawny:reminders', async (e, op: unknown, list?: unknown, ops?: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    if (op === 'status') return inOrder(() => remindersStatus(findHelper()));
    if (op === 'ask') return inOrder(() => remindersAsk(findHelper()));
    if (op === 'read') return inOrder(() => remindersRead(findHelper()));
    if (op === 'apply') return inOrder(() => remindersApply(findHelper(), list, ops));
    throw new Error('Invalid reminders request');
  });
}
