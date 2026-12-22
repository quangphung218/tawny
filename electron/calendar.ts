import { execFile } from 'node:child_process';
import { ipcMain } from 'electron';
import { findHelper } from './system-audio.js';

/* Lịch trên máy Mac qua tawny-helper events (native/tawny-helper/Calendar.swift, EventKit). Helper in đúng 1 dòng JSON ra stdout.
   Lần đầu fetch thì macOS hiện hộp xin quyền lịch cho Tawny.app, nên chờ lâu hơn để người dùng kịp bấm. */

const STATUS_TIMEOUT_MS = 5000;
const FETCH_TIMEOUT_MS = 120000;

export type CalendarKind = 'missing' | 'denied' | 'error';
export interface CalendarEvent { id: string; title: string; start: string; end: string; allDay: boolean; calendar: string; attendees: string[]; occurrence?: string }
export type CalendarStatus = { ok: true; status: 'granted' | 'prompt' | 'denied'; calendars?: number } | { ok: false; kind: CalendarKind };
export type CalendarFetch = { ok: true; calendars: number; events: CalendarEvent[] } | { ok: false; kind: CalendarKind };

const STATUSES = new Set(['granted', 'prompt', 'denied']);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Lọc sự kiện helper trả về: bỏ mục thiếu id hay giờ, giữ đúng các trường đã khai. */
export function parseEvents(raw: unknown): CalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(e => e && str(e.id) && str(e.start) && str(e.end)).map(e => ({
    id: e.id, title: str(e.title), start: e.start, end: e.end, allDay: e.allDay === true, calendar: str(e.calendar),
    attendees: Array.isArray(e.attendees) ? e.attendees.filter((a: unknown) => typeof a === 'string' && a) : [],
    ...(str(e.occurrence) ? { occurrence: e.occurrence } : {}),
  }));
}

function runHelper(bin: string, args: string[], timeout: number): Promise<any> {
  return new Promise(resolve => {
    execFile(bin, ['events', ...args], { timeout, windowsHide: true }, (_err, stdout) => {
      try { resolve(JSON.parse(String(stdout).split('\n')[0])); } catch { resolve(null); }
    });
  });
}

export async function calendarStatus(bin: string | null): Promise<CalendarStatus> {
  if (!bin) return { ok: false, kind: 'missing' };
  const res = await runHelper(bin, ['--status'], STATUS_TIMEOUT_MS);
  if (res?.ok !== true || !STATUSES.has(res.status)) return { ok: false, kind: 'error' };
  return Number.isInteger(res.calendars) ? { ok: true, status: res.status, calendars: res.calendars } : { ok: true, status: res.status };
}

export async function calendarFetch(bin: string | null, from: unknown, to: unknown): Promise<CalendarFetch> {
  if (!bin) return { ok: false, kind: 'missing' };
  const a = new Date(String(from)), b = new Date(String(to));
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || a >= b) return { ok: false, kind: 'error' };
  const res = await runHelper(bin, ['--from', a.toISOString(), '--to', b.toISOString()], FETCH_TIMEOUT_MS);
  if (res?.ok === true) return { ok: true, calendars: Number(res.calendars) || 0, events: parseEvents(res.events) };
  return { ok: false, kind: res?.kind === 'denied' ? 'denied' : 'error' };
}

export function setupCalendar(isAppUrl: (url: string) => boolean) {
  // op 'status': chỉ đọc trạng thái quyền; 'fetch': xin quyền nếu chưa hỏi rồi lấy sự kiện trong [from, to)
  ipcMain.handle('tawny:calendar', async (e, op: unknown, from?: unknown, to?: unknown) => {
    if (!isAppUrl(e.senderFrame?.url || '')) throw new Error('Not allowed');
    if (op === 'status') return calendarStatus(findHelper());
    if (op === 'fetch') return calendarFetch(findHelper(), from, to);
    throw new Error('Invalid calendar request');
  });
}
