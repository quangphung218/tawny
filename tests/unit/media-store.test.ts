import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { freezeTime, mem, mountApp } from './helpers/env';
import { replaceState, state } from '../../src/core/state';
import { MediaDB, type MediaRecord } from '../../src/data/media-db';
import { fresh } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { assetPath, noteMarkdownWithAssets, noteMediaIds, noteZipEntries } from '../../src/media/export';
import { fitSize, gcMedia, hasPreview, mediaRefs, mermaidBlocks, MAX_SIDE, referencedIds, unreferenced } from '../../src/media/store';
import { crc32, makeZip } from '../../src/media/zip';

/* #58 Ảnh trong ghi chú: tham chiếu media:<id>, dọn ảnh không còn ghi chú nào dùng, zip không nén, Markdown với link tương đối. */

const N = (o: Partial<Note>): Note => ({ id: 'n', title: 'T', date: '2026-10-02', start: '', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...o } as Note);
const rec = (id: string, mime = 'image/png', bytes = [1, 2, 3]): MediaRecord => ({ id, noteId: 'n', mime, size: bytes.length, createdAt: 0, caption: '', blob: new Blob([new Uint8Array(bytes)], { type: mime }) });

beforeEach(() => { freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('tham chiếu ảnh', () => {
  it('mediaRefs đọc chú thích và id theo thứ tự, bỏ link thường và id lạ', () => {
    expect(mediaRefs('a ![Bảng](media:m-1) b ![](media:m_2)\n![x](https://e.com/a.png) ![y](media:../etc)')).toEqual([{ caption: 'Bảng', id: 'm-1' }, { caption: '', id: 'm_2' }]);
  });
  it('referencedIds gồm ghi chú tay, ảnh chụp và tài liệu của mọi ghi chú', () => {
    const notes = [N({ raw: '![a](media:m-a)' }), N({ id: 'n2', shots: [{ id: 'm-s', t: 5 }] }), N({ id: 'n3', doc: { tpl: 'x', name: 'x', at: 0, sections: [{ title: 'S', body: '![d](media:m-d)' }] } })];
    expect([...referencedIds(notes)].sort()).toEqual(['m-a', 'm-d', 'm-s']);
  });
  it('unreferenced: ảnh mà ghi chú bản sao còn dùng thì giữ sau khi xoá bản gốc', () => {
    const orig = N({ raw: '![a](media:m-a) ![b](media:m-b)' });
    const copy = N({ id: 'n-copy', raw: '![a](media:m-a)' });
    const recs = [{ id: 'm-a' }, { id: 'm-b' }, { id: 'm-x' }];
    expect(unreferenced(recs, [orig, copy])).toEqual(['m-x']);
    expect(unreferenced(recs, [copy])).toEqual(['m-b', 'm-x']);
  });
  it('gcMedia xoá đúng ảnh không còn ai dùng; kho không mở được thì không xoá gì', async () => {
    state.notes = [N({ raw: '![a](media:m-a)' })];
    vi.spyOn(MediaDB, 'all').mockResolvedValue([rec('m-a'), rec('m-b')]);
    const del = vi.spyOn(MediaDB, 'del').mockResolvedValue(undefined);
    expect(await gcMedia()).toBe(1);
    expect(del.mock.calls.map(c => c[0])).toEqual(['m-b']);
    vi.spyOn(MediaDB, 'all').mockRejectedValue(new Error('no-idb'));
    del.mockClear();
    expect(await gcMedia()).toBe(0);
    expect(del).not.toHaveBeenCalled();
  });
  it('mermaidBlocks lấy nội dung khối ```mermaid, bỏ khối rỗng và khối ngôn ngữ khác', () => {
    expect(mermaidBlocks('x\n```mermaid\ngraph TD\nA-->B\n```\n```js\n1\n```\n```mermaid\n```')).toEqual(['graph TD\nA-->B']);
  });
  it('hasPreview chỉ đúng khi có ảnh, sơ đồ hay ảnh chụp', () => {
    expect(hasPreview(N({ raw: 'chữ thường' }))).toBe(false);
    expect(hasPreview(N({ raw: '![a](media:m-1)' }))).toBe(true);
    expect(hasPreview(N({ raw: '```mermaid\ngraph TD\nA-->B\n```' }))).toBe(true);
    expect(hasPreview(N({ shots: [{ id: 'm', t: 1 }] }))).toBe(true);
  });
  it('fitSize thu cạnh dài về MAX_SIDE, giữ tỉ lệ; ảnh nhỏ giữ nguyên', () => {
    expect(fitSize(5120, 2880)).toEqual({ w: MAX_SIDE, h: 1440 });
    expect(fitSize(1000, 4000)).toEqual({ w: 640, h: MAX_SIDE });
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 });
  });
});

describe('zip không nén', () => {
  it('crc32 đúng giá trị chuẩn', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('makeZip: header từng file, tên UTF-8, thư mục trung tâm và bản ghi kết thúc khớp số file và vị trí', () => {
    const files = [{ name: 'note.md', data: new TextEncoder().encode('# Họp') }, { name: 'assets/m-1.png', data: new Uint8Array([9, 8, 7]) }];
    const z = makeZip(files, new Date(2026, 9, 2, 13, 45, 10));
    const v = new DataView(z.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint16(6, true) & 0x0800).toBe(0x0800);
    expect(v.getUint32(14, true)).toBe(crc32(files[0].data));
    const nameLen = v.getUint16(26, true);
    expect(new TextDecoder().decode(z.slice(30, 30 + nameLen))).toBe('note.md');
    expect(new TextDecoder().decode(z.slice(30 + nameLen, 30 + nameLen + files[0].data.length))).toBe('# Họp');
    const end = z.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    const cdOff = v.getUint32(end + 16, true);
    expect(v.getUint32(cdOff, true)).toBe(0x02014b50);
    // file thứ hai: vị trí header ghi trong thư mục trung tâm trỏ đúng header
    const cd2 = cdOff + 46 + v.getUint16(cdOff + 28, true);
    const off2 = v.getUint32(cd2 + 42, true);
    expect(v.getUint32(off2, true)).toBe(0x04034b50);
    expect(new TextDecoder().decode(z.slice(off2 + 30, off2 + 30 + v.getUint16(off2 + 26, true)))).toBe('assets/m-1.png');
  });
});

describe('xuất Markdown kèm ảnh', () => {
  it('link media: đổi thành assets/<id>.<đuôi>; ảnh không còn trong kho giữ link cũ; ảnh chụp có mục riêng kèm mốc', () => {
    const n = N({ raw: 'Bảng giá\n![Bảng](media:m-1)\n![Mất](media:m-gone)\n![Chụp](media:m-2)', shots: [{ id: 'm-3', t: 75 }] });
    const md = noteMarkdownWithAssets(n, { 'm-1': 'image/png', 'm-2': 'image/jpeg', 'm-3': 'image/png' });
    expect(md).toContain('![Bảng](assets/m-1.png)');
    expect(md).toContain('![Chụp](assets/m-2.jpg)');
    expect(md).toContain('![Mất](media:m-gone)');
    expect(md).toMatch(/## Screenshots\n- \[01:15\] !\[Screenshot 01:15\]\(assets\/m-3\.png\)/);
  });
  it('noteMediaIds không trùng, ghi chú tay trước ảnh chụp', () => {
    expect(noteMediaIds(N({ raw: '![a](media:m-1) ![a](media:m-1)', shots: [{ id: 'm-2', t: 1 }, { id: 'm-1', t: 2 }] }))).toEqual(['m-1', 'm-2']);
  });
  it('các file của zip: note.md trước, rồi ảnh đúng bytes trong assets/', async () => {
    const n = N({ raw: '![a](media:m-1)' });
    const files = await noteZipEntries(n, [rec('m-1', 'image/png', [137, 80, 78, 71])]);
    expect(files.map(f => f.name)).toEqual(['note.md', assetPath('m-1', 'image/png')]);
    expect([...files[1].data]).toEqual([137, 80, 78, 71]);
    expect(new TextDecoder().decode(files[0].data)).toContain('](assets/m-1.png)');
  });
});
