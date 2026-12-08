// @vitest-environment node
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

/* File mở từ Finder/Dock (electron/open-files.ts readOpened): đọc byte của file app nhận (âm thanh, video, lời thoại #164),
   không đọc file lạ, file quá giới hạn theo loại, file 0 byte (renderer báo không đọc được). */
vi.mock('electron', () => ({ ipcMain: { on: vi.fn() } }));
const { OPEN_IMPORT, openMaxBytes, readOpened } = await import('../../electron/open-files');

const dir = mkdtempSync(path.join(tmpdir(), 'tawny-open-unit-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const put = (name: string, data: string | number) => { const f = path.join(dir, name); if (typeof data === 'number') { writeFileSync(f, ''); truncateSync(f, data); } else writeFileSync(f, data); return f; };

describe('readOpened', () => {
  it('lời thoại và video: có byte', () => {
    expect(readOpened(put('a.vtt', 'WEBVTT')).data?.length).toBe(6);
    expect(readOpened(put('b.mov', 'xx')).data?.length).toBe(2);
    expect(readOpened(put('c.SRT', '1')).data?.length).toBe(1);
  });
  it('file lạ, file 0 byte, lời thoại quá 20 MB: chỉ tên và cỡ', () => {
    expect(readOpened(put('d.pdf', '%PDF'))).toEqual({ name: 'd.pdf', size: 4 });
    expect(readOpened(put('e.srt', ''))).toEqual({ name: 'e.srt', size: 0 });
    expect(readOpened(put('f.vtt', 21 * 1024 * 1024))).toEqual({ name: 'f.vtt', size: 21 * 1024 * 1024 });
  });
  it('giới hạn theo loại khớp renderer (src/transcript/import.ts importMaxBytes)', async () => {
    const { importMaxBytes } = await import('../../src/transcript/import-types');
    for (const n of ['a.mp4', 'a.MOV', 'a.m4v', 'a.m4a', 'a.wav', 'a.vtt', 'a.srt', 'a.txt']) expect(openMaxBytes(n)).toBe(importMaxBytes({ name: n }));
  });
  it('đuôi đọc từ Finder khớp đuôi renderer nhận (isImportFile)', async () => {
    const { isImportFile } = await import('../../src/transcript/import-types');
    for (const n of ['a.mp4', 'a.mov', 'a.m4v', 'a.m4a', 'a.mp3', 'a.wav', 'a.webm', 'a.ogg', 'a.aac', 'a.vtt', 'a.srt', 'a.txt', 'a.pdf', 'a.docx', 'a.mkv', 'a.avi'])
      expect([n, OPEN_IMPORT.test(n)]).toEqual([n, isImportFile({ name: n })]);
  });
});
