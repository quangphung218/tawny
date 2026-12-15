import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/* electron/reminders.ts với helper giả (tests/e2e/electron/fake-helper.mjs): chạy tiến trình con thật, không chạm Lời nhắc của máy. */
const FAKE = path.resolve(import.meta.dirname, '../e2e/electron/fake-helper.mjs');
const handlers = new Map<string, (...a: any[]) => Promise<any>>();
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, f: any) => { handlers.set(ch, f); } }, app: { getAppPath: () => '/khong-co' } }));
const { cleanOps, MAX_OPS, remindersApply, remindersAsk, remindersRead, remindersStatus, setupReminders } = await import('../../electron/reminders');

const KEY = 'r' + 'a'.repeat(32), KEY2 = 'r' + 'b'.repeat(32);
const add = (key = KEY, extra = {}) => ({ op: 'add', key, note: 'n-1', title: 'A', due: '2026-12-10', done: false, notes: 'Từ cuộc họp', ...extra });
const FOREIGN = [{ title: 'Mua sữa', done: false }, { title: 'Link', url: 'https://example.com/?task=' + KEY, done: false }];
let dir = '', file = '';
const db = () => JSON.parse(readFileSync(file, 'utf8'));
const put = (o: object) => writeFileSync(file, JSON.stringify({ lists: [], items: FOREIGN, ...o }));

beforeEach(() => { chmodSync(FAKE, 0o755); dir = mkdtempSync(path.join(tmpdir(), 'tawny-rem-')); file = path.join(dir, 'db.json'); put({}); vi.stubEnv('FAKE_REMINDERS_FILE', file); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

it('thêm, đọc, sửa, xoá; lời nhắc khác của người dùng không đổi và không bị đọc ra', async () => {
  expect(await remindersApply(FAKE, '', [add()])).toEqual({ ok: true, results: [{ key: KEY, ok: true }] });
  expect(await remindersApply(FAKE, '', [add()])).toEqual({ ok: true, results: [{ key: KEY, ok: true, existed: true }] });
  expect(await remindersRead(FAKE)).toMatchObject({ ok: true, items: [{ key: KEY, note: 'n-1', title: 'A', due: '2026-12-10', done: false }] });
  await remindersApply(FAKE, '', [{ op: 'update', key: KEY, done: true }]);
  expect(db().items[2]).toMatchObject({ title: 'A', due: '2026-12-10', done: true });
  expect(await remindersApply(FAKE, '', [{ op: 'update', key: KEY2, title: 'x' }, { op: 'remove', key: KEY }])).toEqual({ ok: true, results: [{ key: KEY2, ok: false, kind: 'missing' }, { key: KEY, ok: true }] });
  expect(db().items).toEqual(FOREIGN);
});

it.each([
  ['không phải mảng', {}], ['khoá lạ', [{ op: 'remove', key: 'x-apple-reminder://1' }]], ['khoá kèm ký tự khác', [{ op: 'remove', key: KEY + '\n' }]], ['lệnh lạ', [{ op: 'removeAll', key: KEY }]],
  ['id ghi chú lạ', [add(KEY, { note: '../x' })]], ['thiếu tên', [{ op: 'add', key: KEY, note: 'n' }]], ['hạn sai dạng', [{ op: 'update', key: KEY, due: 'mai' }]], ['done sai kiểu', [{ op: 'update', key: KEY, done: 'yes' }]],
  ['một mục sai trong nhiều mục', [add(), { op: 'remove', key: '' }]], ['quá nhiều', Array.from({ length: MAX_OPS + 1 }, () => add())],
])('từ chối lệnh sai dạng, không chạy helper: %s', async (_n, ops) => {
  const log = path.join(dir, 'log'); vi.stubEnv('FAKE_REMINDERS_LOG', log);
  expect(cleanOps(ops)).toBeNull(); expect(await remindersApply(FAKE, '', ops)).toEqual({ ok: false, kind: 'error' }); expect(existsSync(log)).toBe(false);
});

it('trạng thái quyền; chỉ ask đổi quyền', async () => {
  put({ status: 'prompt' });
  expect(await remindersStatus(FAKE)).toEqual({ ok: true, status: 'prompt' }); expect(await remindersRead(FAKE)).toEqual({ ok: false, kind: 'denied' }); expect(db().status).toBe('prompt');
  expect(await remindersAsk(FAKE)).toEqual({ ok: true, status: 'granted' });
});

it('không có helper, helper cũ, đọc lỗi, helper thoát giữa chừng', async () => {
  expect(await remindersStatus(null)).toEqual({ ok: false, kind: 'missing' }); expect(await remindersRead(null)).toEqual({ ok: false, kind: 'missing' });
  put({ mode: 'old' }); expect(await remindersStatus(FAKE)).toEqual({ ok: false, kind: 'missing' }); expect(await remindersApply(FAKE, '', [add()])).toEqual({ ok: false, kind: 'missing' });
  put({ mode: 'error' }); expect(await remindersRead(FAKE)).toEqual({ ok: false, kind: 'error' });
  put({ mode: 'crash-after-add' }); expect(await remindersApply(FAKE, '', [add()])).toEqual({ ok: false, kind: 'error' }); expect(db().items).toHaveLength(3);
});

it('IPC: chặn trang lạ, lệnh lạ; hai lần tạo gửi cùng lúc chạy lần lượt nên chỉ ra một lời nhắc', async () => {
  vi.stubEnv('TAWNY_HELPER', FAKE); vi.stubEnv('FAKE_REMINDERS_MS', '150');
  setupReminders(u => u === 'app://tawny'); const call = handlers.get('tawny:reminders')!; const e = { senderFrame: { url: 'app://tawny' } };
  await expect(call({ senderFrame: { url: 'https://evil' } }, 'read')).rejects.toThrow(); await expect(call(e, 'wipe')).rejects.toThrow();
  const [a, b] = await Promise.all([call(e, 'apply', '', [add()]), call(e, 'apply', '', [add()])]);
  expect([a.results[0].existed, b.results[0].existed]).toEqual([undefined, true]); expect(db().items).toHaveLength(3);
});
