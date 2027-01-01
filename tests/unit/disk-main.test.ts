// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/* #405, tiến trình chính: ghi file khi đĩa gần đầy, dung lượng trống, hộp hỏi lúc thoát, file tải về bị lỗi. */
const h = vi.hoisted(() => ({ on: new Map<string, any>(), short: false }));
vi.mock('electron', () => ({ ipcMain: { handle: (k: string, f: unknown) => h.on.set(k, f), on: (k: string, f: unknown) => h.on.set(k, f) } }));
// Đĩa gần đầy: write(2) ghi được một phần, trả số byte đã ghi và không báo lỗi
vi.mock('node:fs', async orig => {
  const fs = await orig<typeof import('node:fs')>(); const writeSync = (fd: number, s: string) => fs.writeSync(fd, h.short ? s.slice(0, 5) : s);
  return { ...fs, writeSync, default: { ...fs, writeSync } };
});
const { writeAtomic } = await import('../../electron/notes-store');
const { closeQuestion, forgetUnsaved, freeBytes, setupDisk } = await import('../../electron/disk');
const { en } = await import('../../electron/i18n/en'); const { vi: viText } = await import('../../electron/i18n/vi');

let dir = '';
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'tawny-disk-')); h.on.clear(); h.short = false; });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('hệ điều hành chỉ nhận một phần: file không bị thay bằng bản cụt', () => {
  const f = path.join(dir, 'a.json'); writeAtomic(f, '{"title":"cũ"}'); h.short = true;
  writeAtomic(f, '{"title":"mới, dài hơn"}'); expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({ title: 'mới, dài hơn' });
});
it('dung lượng trống: số byte thật; thư mục không có thì null', async () => { expect(await freeBytes(dir)).toBeGreaterThan(0); expect(await freeBytes(path.join(dir, 'x'))).toBeNull(); });
it('hộp hỏi lúc thoát nói đúng lý do', () => {
  expect(closeQuestion(true, false)).toEqual({ message: 'closeRec.message', detail: ['closeRec.detail'] });
  expect(closeQuestion(true, true).detail).toEqual(['closeRec.detail', 'closeUnsaved.detail']); expect(closeQuestion(false, true).message).toBe('closeUnsaved.message');
});
it('thoát lúc bản ghi vừa dừng đang được lưu: nói đúng như vậy, không nhắc ổ đĩa; tin "đang ghi" còn cũ cũng vậy', () => {
  const session = { on: vi.fn() }; setupDisk({ dir, session: session as any, allowed: () => true }); const say = (on: boolean, saving: boolean) => h.on.get('tawny:unsaved')({ senderFrame: { url: '' } }, on, saving);
  say(false, true); for (const recording of [false, true]) expect(closeQuestion(recording)).toEqual({ message: 'closeSaving.message', detail: ['closeSaving.detail'] });
  say(true, true); expect(closeQuestion(false).detail).toEqual(['closeSaving.detail', 'closeUnsaved.detail']);
  say(true, true); forgetUnsaved(); expect(closeQuestion(true).message).toBe('closeRec.message');
  for (const m of [en, viText]) expect(`${m['closeSaving.message']} ${m['closeSaving.detail']}`).not.toMatch(/disk|đĩa/i);
});
it('IPC chỉ nhận từ trang của app', () => {
  const session = { on: vi.fn() }; setupDisk({ dir, session: session as any, allowed: u => u === 'app://tawny/' });
  const from = (url: string) => ({ senderFrame: { url } });
  expect(() => h.on.get('tawny:disk-free')(from('https://x/'))).toThrow('Not allowed');
  h.on.get('tawny:unsaved')(from('https://x/'), true); expect(closeQuestion(true).detail).toHaveLength(1);
  h.on.get('tawny:unsaved')(from('app://tawny/'), true); expect(closeQuestion(true).detail).toHaveLength(2);
  h.on.get('tawny:unsaved')(from('app://tawny/'), false); expect(closeQuestion(true).detail).toHaveLength(1);
});
it.each([['interrupted', 1], ['completed', 0], ['cancelled', 0]])('tải về kết thúc %s: báo %i lần', (state, times) => {
  const session = { on: vi.fn() }; setupDisk({ dir, session: session as any, allowed: () => true });
  let done: any; const page = { isDestroyed: () => false, send: vi.fn() };
  session.on.mock.calls[0]![1]({}, { once: (_: string, f: unknown) => { done = f; }, getFilename: () => 'hop.webm' }, page); done({}, state);
  expect(page.send).toHaveBeenCalledTimes(times); if (times) expect(page.send).toHaveBeenCalledWith('tawny:download-failed', 'hop.webm');
});
