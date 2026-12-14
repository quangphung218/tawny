import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { freezeTime, mem, mountApp } from './helpers/env';
import { rec, replaceState, state } from '../../src/core/state';
import { MediaDB, type MediaRecord } from '../../src/data/media-db';
import { fresh } from '../../src/data/store';
import * as saveMod from '../../src/data/save';
import type { Note } from '../../src/data/types';
import { makeBackup, makeBackupFull, readBackup, restoreBackup, restoreMedia } from '../../src/data/backup';
import { docPrintHtml } from '../../src/docs/export';
import { assetPath, noteMarkdownWithAssets, noteZipEntries, printImages } from '../../src/media/export';
import { addMedia, addShot, baseMime, referencedIds, revokeMedia } from '../../src/media/store';
import { morph } from '../../src/core/morph';
import { CLIP_MAX_S, clipMime, clipStopReason, fillMedia, onDesktopShot, previewHtml } from '../../src/media/view';
import { appendDiagram, diagramMessages, extractMermaid, validMermaid } from '../../src/ai/diagram';

/* #58 phần còn lại: sao lưu kèm ảnh/clip, PDF có ảnh, clip quay màn hình, AI Vẽ sơ đồ. Kho ảnh là Map trong bộ nhớ (spy MediaDB). */

const N = (o: Partial<Note>): Note => ({ id: 'n', title: 'T', date: '2026-10-02', start: '', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...o } as Note);
const PNG = [0x89, 0x50, 0x4e, 0x47, 1, 2, 3];
const R = (id: string, mime = 'image/png', bytes = PNG, o: Partial<MediaRecord> = {}): MediaRecord => ({ id, noteId: 'n', mime, size: bytes.length, createdAt: 1, caption: 'c', blob: new Blob([new Uint8Array(bytes)], { type: mime }), ...o });

let db: Map<string, MediaRecord>;
function fakeDB() {
  db = new Map();
  vi.spyOn(MediaDB, 'get').mockImplementation(async id => db.get(id));
  vi.spyOn(MediaDB, 'put').mockImplementation(async r => { db.set(r.id, r); });
  vi.spyOn(MediaDB, 'del').mockImplementation(async id => { db.delete(id); });
  vi.spyOn(MediaDB, 'all').mockImplementation(async () => [...db.values()]);
}
const bytesOf = async (b: Blob) => [...new Uint8Array(await b.arrayBuffer())];

beforeEach(() => { freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); fakeDB(); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('sao lưu kèm ảnh và clip', () => {
  it('makeBackupFull ghi media của mọi id đang dùng (ghi chú tay, ảnh chụp, clip, tài liệu); bỏ id thiếu trong kho và ảnh không ai dùng', async () => {
    state.notes = [N({ raw: '![a](media:m-a) ![gone](media:m-gone)', shots: [{ id: 'm-s', t: 5 }, { id: 'm-v', t: 9, kind: 'video' }] })];
    db.set('m-a', R('m-a')); db.set('m-s', R('m-s', 'image/png', PNG, { t: 5 })); db.set('m-v', R('m-v', 'video/webm;codecs=vp9', [26, 69, 223, 163]));
    db.set('m-unused', R('m-unused'));
    const f = JSON.parse(await makeBackupFull());
    expect(f.media.map((m: any) => m.id).sort()).toEqual(['m-a', 'm-s', 'm-v']);
    const v = f.media.find((m: any) => m.id === 'm-v');
    expect(v.mime).toBe('video/webm');
    expect(v.blob).toBeUndefined();
    expect(atob(v.data).split('').map(c => c.charCodeAt(0))).toEqual([26, 69, 223, 163]);
    expect(f.media.find((m: any) => m.id === 'm-s').t).toBe(5);
    expect(readBackup(JSON.stringify(f)).ok).toBe(true);
  });
  it('không có ảnh thì file giống makeBackup (không có trường media)', async () => {
    expect(JSON.parse(await makeBackupFull()).media).toBeUndefined();
  });
  it('readBackup từ chối cả file khi media hỏng: id lạ, trùng id, loại file ngoài PNG/JPEG/WebM, data không phải base64', () => {
    const base = JSON.parse(makeBackup());
    const ok = { id: 'm-1', noteId: 'n', mime: 'video/webm;codecs=vp9', size: 3, createdAt: 0, caption: '', data: 'AQID' };
    const read = (media: unknown) => readBackup(JSON.stringify({ ...base, media })).ok;
    expect(read([ok])).toBe(true);
    expect(read('x')).toBe(false);
    expect(read([{ ...ok, id: '../x' }])).toBe(false);
    expect(read([ok, ok])).toBe(false);
    expect(read([{ ...ok, mime: 'image/svg+xml' }])).toBe(false);
    expect(read([{ ...ok, mime: 'text/html' }])).toBe(false);
    expect(read([{ ...ok, data: 'not base64!' }])).toBe(false);
    expect(read([{ ...ok, data: 'AQI' }])).toBe(false);
    expect(read([{ ...ok, t: '5' }])).toBe(false);
  });
  it('khôi phục: ghi ảnh mà ghi chú khôi phục dùng, bỏ mục thừa, dọn ảnh cũ không còn ai dùng khi đã lưu', async () => {
    state.notes = [N({ id: 'old', raw: '![x](media:m-old)' })]; db.set('m-old', R('m-old'));
    const f = { ...JSON.parse(makeBackup({ ...state, notes: [N({ id: 'new', raw: '![a](media:m-a)', shots: [{ id: 'm-v', t: 3, kind: 'video' }] })] } as any)),
      media: [{ id: 'm-a', noteId: 'new', mime: 'image/png', size: 3, createdAt: 0, caption: 'a', data: btoa('\x01\x02\x03') },
        { id: 'm-v', noteId: 'new', mime: 'video/webm;codecs=vp8', size: 1, createdAt: 0, caption: '', t: 3, data: btoa('\x1a') },
        { id: 'm-extra', noteId: 'x', mime: 'image/png', size: 1, createdAt: 0, caption: '', data: btoa('\x01') }] };
    const r = readBackup(JSON.stringify(f)); expect(r.ok).toBe(true);
    const res = restoreBackup((r as any).data); expect(res).toBe('saved');
    expect(await restoreMedia((r as any).data, res as 'saved')).toBe(0);
    expect([...db.keys()].sort()).toEqual(['m-a', 'm-v']);
    expect(await bytesOf(db.get('m-a')!.blob)).toEqual([1, 2, 3]);
    expect(db.get('m-v')!.mime).toBe('video/webm');
    expect(db.get('m-v')!.blob.type).toBe('video/webm');
    expect(db.get('m-v')!.t).toBe(3);
  });
  it('khôi phục mà bộ nhớ đầy (unsaved): ảnh của dữ liệu cũ còn trong kho, vì lần mở sau ghi chú cũ quay lại', async () => {
    state.notes = [N({ id: 'old', raw: '![x](media:m-old)' })]; db.set('m-old', R('m-old'));
    const f = { ...JSON.parse(makeBackup({ ...state, notes: [N({ id: 'new', raw: '![a](media:m-a)' })] } as any)),
      media: [{ id: 'm-a', noteId: 'new', mime: 'image/png', size: 1, createdAt: 0, caption: '', data: btoa('\x01') }] };
    vi.spyOn(saveMod, 'save').mockReturnValue(false);
    const data = (readBackup(JSON.stringify(f)) as any).data;
    const res = restoreBackup(data); expect(res).toBe('unsaved');
    await restoreMedia(data, res as 'unsaved');
    expect([...db.keys()].sort()).toEqual(['m-a', 'm-old']);
  });
  it('khôi phục: mục ghi kho lỗi thì đếm, các mục khác vẫn ghi', async () => {
    const f = { ...JSON.parse(makeBackup({ ...state, notes: [N({ id: 'new', raw: '![a](media:m-a) ![b](media:m-b)' })] } as any)),
      media: ['m-a', 'm-b'].map(id => ({ id, noteId: 'new', mime: 'image/png', size: 1, createdAt: 0, caption: '', data: btoa('\x01') })) };
    const put = MediaDB.put as any; const real = put.getMockImplementation();
    put.mockImplementation(async (r: MediaRecord) => { if (r.id === 'm-a') throw new Error('quota'); return real(r); });
    const data = (readBackup(JSON.stringify(f)) as any).data;
    expect(await restoreMedia(data, restoreBackup(data) as 'saved')).toBe(1);
    expect([...db.keys()]).toEqual(['m-b']);
  });
});

describe('PDF có ảnh', () => {
  const doc = { tpl: 'x', name: 'Biên bản', at: 0, sections: [{ title: 'Bảng', body: 'Trước <b>\n![Bảng giá](media:m-1)\n![Mất](media:m-gone)\nSau' }] };
  it('docPrintHtml nhúng ảnh có trong imgs, ảnh thiếu giữ chú thích, chữ vẫn escape', () => {
    const html = docPrintHtml(N({ doc } as any), { 'm-1': 'data:image/png;base64,AAA' });
    expect(html).toContain('<img src="data:image/png;base64,AAA" alt="Bảng giá">');
    expect(html).toContain('[Mất]');
    expect(html).toContain('Trước &lt;b&gt;');
    expect(html).not.toContain('media:m-1');
  });
  it('ảnh chụp màn hình có mục riêng kèm mốc; clip chỉ ghi một dòng, không nhúng', () => {
    const html = docPrintHtml(N({ doc, shots: [{ id: 'm-s', t: 75 }, { id: 'm-v', t: 90, kind: 'video' }] } as any), { 'm-s': 'data:image/png;base64,BBB' });
    expect(html).toContain('<h2>Screenshots</h2>');
    expect(html).toContain('<img src="data:image/png;base64,BBB" alt="Screenshot 01:15">');
    expect(html).toContain('Screen recording 01:30 (not included in the PDF)');
    expect(html).not.toContain('m-v');
  });
  it('không truyền imgs thì như trước: không có thẻ img', () => {
    expect(docPrintHtml(N({ doc } as any))).not.toContain('<img');
  });
  it('printImages chỉ đọc ảnh PNG/JPEG có trong kho', async () => {
    db.set('m-1', R('m-1')); db.set('m-v', R('m-v', 'video/webm'));
    const out = await printImages(['m-1', 'm-v', 'm-gone', 'm-1']);
    expect(Object.keys(out)).toEqual(['m-1']);
    expect(out['m-1']).toMatch(/^data:image\/png;base64,/);
  });
});

describe('clip quay màn hình', () => {
  it('addMedia không thu nhỏ clip, lưu mime bỏ codecs', async () => {
    const id = await addMedia({ id: 'n' }, new Blob([new Uint8Array([1, 2])], { type: 'video/webm;codecs=vp9' }), { t: 4 });
    expect(db.get(id)!.mime).toBe('video/webm');
    expect(db.get(id)!.t).toBe(4);
    expect(baseMime(' Video/WebM ; codecs=vp8')).toBe('video/webm');
  });
  it('addShot thêm vào n.shots với kind video; ghi chú đã bị xoá trong lúc quay thì xoá bản ghi vừa thêm', async () => {
    const n = N({ id: 'live' }); state.notes = [n];
    const id = await addShot('live', new Blob([new Uint8Array([1])], { type: 'video/webm' }), 12, 'c');
    expect(n.shots).toEqual([{ id, t: 12, kind: 'video' }]);
    const png = await addShot('live', new Blob([new Uint8Array(PNG)], { type: 'image/png' }), 13, 'c');
    expect(n.shots![1]).toEqual({ id: png, t: 13 });
    state.notes = [];
    expect(await addShot('live', new Blob([new Uint8Array([1])], { type: 'video/webm' }), 14, 'c')).toBeNull();
    expect([...db.keys()].sort()).toEqual([id, png].sort());
  });
  it('clipStopReason: dừng khi bản ghi dừng hay đổi ghi chú, khi đủ CLIP_MAX_S giây; còn lại quay tiếp', () => {
    const c = { noteId: 'a', started: 1000 };
    expect(clipStopReason(c, 2000, { active: true, noteId: 'a' })).toBeNull();
    expect(clipStopReason(c, 1000 + CLIP_MAX_S * 1000 - 1, { active: true, noteId: 'a' })).toBeNull();
    expect(clipStopReason(c, 1000 + CLIP_MAX_S * 1000, { active: true, noteId: 'a' })).toBe('max');
    expect(clipStopReason(c, 2000, { active: false, noteId: 'a' })).toBe('rec');
    expect(clipStopReason(c, 2000, { active: true, noteId: 'b' })).toBe('rec');
    expect(CLIP_MAX_S).toBe(60);
  });
  it('clipMime chọn WebM đầu tiên được hỗ trợ; không có MediaRecorder thì rỗng', () => {
    expect(clipMime({ isTypeSupported: (m: string) => m === 'video/webm;codecs=vp8' })).toBe('video/webm;codecs=vp8');
    expect(clipMime({ isTypeSupported: () => false })).toBe('');
    expect(clipMime(undefined)).toBe('');
  });
  it('khung xem trước: clip là <video controls>, ảnh chụp vẫn là <img>', () => {
    const html = previewHtml(N({ shots: [{ id: 'm-s', t: 1 }, { id: 'm-v', t: 2, kind: 'video' }] }));
    expect(html).toMatch(/<video data-media-id="m-v" controls/);
    expect(html).toMatch(/<img data-media-id="m-s"/);
  });
  it('zip: clip ra assets/<id>.webm, Markdown là link thường không phải cú pháp ảnh', async () => {
    const n = N({ shots: [{ id: 'm-v', t: 75, kind: 'video' }] });
    expect(assetPath('m-v', 'video/webm;codecs=vp9')).toBe('assets/m-v.webm');
    const md = noteMarkdownWithAssets(n, { 'm-v': 'video/webm' });
    expect(md).toContain('- [01:15] [Screen recording 01:15](assets/m-v.webm)');
    expect(md).not.toContain('![Screen recording');
    const files = await noteZipEntries(n, [R('m-v', 'video/webm', [26, 69])]);
    expect(files.map(f => f.name)).toEqual(['note.md', 'assets/m-v.webm']);
  });
  it('referencedIds tính cả clip, nên xoá ghi chú thì clip cũng bị dọn', () => {
    expect([...referencedIds([N({ shots: [{ id: 'm-v', t: 1, kind: 'video' }] })])]).toEqual(['m-v']);
  });
});

describe('AI Vẽ sơ đồ', () => {
  it('extractMermaid: khối ```mermaid, khối ``` không nhãn mở bằng loại sơ đồ, câu trả lời trần; còn lại rỗng', () => {
    expect(extractMermaid('Đây:\n```mermaid\ngraph TD\nA-->B\n```\nhết')).toBe('graph TD\nA-->B');
    expect(extractMermaid('```\nsequenceDiagram\nA->>B: hi\n```')).toBe('sequenceDiagram\nA->>B: hi');
    expect(extractMermaid('```js\nconsole.log(1)\n```')).toBe('');
    expect(extractMermaid('flowchart LR\nA-->B')).toBe('flowchart LR\nA-->B');
    expect(extractMermaid('Sorry, I cannot draw that.')).toBe('');
    expect(extractMermaid('')).toBe('');
  });
  it('validMermaid: parse ném lỗi hay trả false thì không hợp lệ; chuỗi rỗng không gọi parse', async () => {
    const parse = vi.fn(async (s: string) => { if (s.includes('bad')) throw new Error('syntax'); return s.includes('nope') ? false : { diagramType: 'flowchart' }; });
    expect(await validMermaid('graph TD\nA-->B', parse)).toBe(true);
    expect(await validMermaid('graph TD\nbad', parse)).toBe(false);
    expect(await validMermaid('nope', parse)).toBe(false);
    expect(await validMermaid('  ', parse)).toBe(false);
    expect(parse).toHaveBeenCalledTimes(3);
  });
  it('diagramMessages: prompt theo ngôn ngữ cuộc họp, có lời thoại và tóm tắt, cắt lời thoại dài như Hỏi đáp', () => {
    const long = Array.from({ length: 2000 }, (_, i) => ['me', `Câu số ${i} về kế hoạch quý tới của nhóm sản phẩm.`, i] as any);
    const m = diagramMessages(N({ transcript: long, enhanced: { summary: 'Chốt lịch ra mắt', points: [], decisions: [], actions: [] } as any }));
    expect(m[0].content).toMatch(/^Bạn vẽ một sơ đồ Mermaid/);
    expect(m[0].content).toContain('Chốt lịch ra mắt');
    expect(m[0].content.length).toBeLessThan(20000);
    expect(m[1]).toEqual({ role: 'user', content: 'Vẽ sơ đồ cho cuộc họp này.' });
  });
  it('appendDiagram: ô ghi chú đang mở thì thêm vào cuối qua ô, giữ con trỏ; không mở thì sửa n.raw', () => {
    const n = N({ id: 'n1', raw: 'abc' }); state.notes = [n];
    document.body.insertAdjacentHTML('beforeend', '<textarea id="notes-area" data-note="n1">abc</textarea>');
    const area = document.querySelector('#notes-area') as HTMLTextAreaElement;
    area.setSelectionRange(1, 1);
    appendDiagram(n, 'graph TD\nA-->B');
    expect(area.value).toBe('abc\n\n```mermaid\ngraph TD\nA-->B\n```\n');
    expect(n.raw).toBe(area.value);
    expect([area.selectionStart, area.selectionEnd]).toEqual([1, 1]);
    area.remove();
    const m = N({ id: 'n2', raw: 'x\n\n' }); state.notes.push(m);
    appendDiagram(m, 'graph TD\nA-->B');
    expect(m.raw).toBe('x\n\n```mermaid\ngraph TD\nA-->B\n```\n');
  });
});

describe('phím chụp desktop: renderer nhận PNG', () => {
  afterEach(() => { Object.assign(rec, { active: false, noteId: null, seconds: 0 }); });
  const png = new Uint8Array(PNG);
  it('không đang ghi thì bỏ qua, không lưu gì', async () => {
    state.notes = [N({ id: 'a' })];
    await onDesktopShot({ ok: true, png });
    expect(db.size).toBe(0);
  });
  it('đang ghi: lưu vào ghi chú đang ghi tại mốc giây của bản ghi', async () => {
    const n = N({ id: 'a' }); state.notes = [n]; Object.assign(rec, { active: true, noteId: 'a', seconds: 42.4 });
    await onDesktopShot({ ok: true, png });
    expect(n.shots).toHaveLength(1);
    expect(n.shots![0].t).toBe(42);
    expect(db.get(n.shots![0].id)!.mime).toBe('image/png');
    expect(document.querySelector('#toast-root')!.textContent).toContain('Screenshot saved at 00:42.');
  });
  it('lỗi quyền: báo cách cấp quyền, không lưu', async () => {
    state.notes = [N({ id: 'a' })]; Object.assign(rec, { active: true, noteId: 'a', seconds: 3 });
    await onDesktopShot({ ok: false, error: 'permission' });
    expect(db.size).toBe(0);
    expect(document.querySelector('#toast-root')!.textContent).toContain('Screen Recording');
  });
});

/* #230: vẽ lại cùng màn (Idiomorph) giữ node <img>/<video> cũ nhưng markup mới không có src. Ảnh phải còn sau mọi lần vẽ lại. */
describe('#230 vẽ lại ghi chú giữ ảnh và clip', () => {
  const note = () => N({ raw: '![a](media:m-r1)', shots: [{ id: 'm-r2', t: 3, kind: 'video' }] });
  const els = () => [...document.querySelectorAll('[data-media-id]')] as HTMLElement[];
  beforeEach(() => { revokeMedia(); db.set('m-r1', R('m-r1')); db.set('m-r2', R('m-r2', 'video/webm', [26, 69, 223, 163])); });

  it('fillMedia gắn lại src cho node đã gắn trước đó mà bị gỡ src; dùng lại object URL, không đọc kho lần nữa', async () => {
    const view = document.querySelector('#view')!; view.innerHTML = previewHtml(note());
    let k = 0; const make = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:u' + (++k));
    await fillMedia();
    const first = els().map(e => e.getAttribute('src'));
    expect(first.every(Boolean)).toBe(true);
    els().forEach(e => e.removeAttribute('src')); // như Idiomorph gỡ src theo markup mới
    const reads = (MediaDB.get as any).mock.calls.length;
    await fillMedia();
    expect(els().map(e => e.getAttribute('src'))).toEqual(first);
    expect((MediaDB.get as any).mock.calls.length).toBe(reads);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('fillMedia không gắn lại src đang có (clip đang phát không bị nạp lại); hai lần gọi chồng nhau chỉ tạo một object URL mỗi file', async () => {
    const view = document.querySelector('#view')!; view.innerHTML = previewHtml(note());
    const make = vi.spyOn(URL, 'createObjectURL');
    await Promise.all([fillMedia(), fillMedia()]); // afterRender và refreshPreview cùng lúc
    expect(make).toHaveBeenCalledTimes(2);
    const video = els()[1] as HTMLVideoElement; const set = vi.fn();
    Object.defineProperty(video, 'src', { set, get: () => video.getAttribute('src'), configurable: true });
    await fillMedia();
    expect(set).not.toHaveBeenCalled();
  });

  it('id đổi trong lúc chờ đọc kho: không gắn file cũ vào ảnh mới; lần gọi sau gắn đúng file mới', async () => {
    db.set('m-r3', R('m-r3', 'image/png', [1, 2, 3]));
    let k = 0; vi.spyOn(URL, 'createObjectURL').mockImplementation(b => 'blob:' + (b as Blob).size + '-' + (++k));
    const view = document.querySelector('#view')!; view.innerHTML = previewHtml(N({ raw: '![a](media:m-r1)' }));
    const img = els()[0];
    const p = fillMedia(); img.dataset.mediaId = 'm-r3'; await p;
    expect(img.getAttribute('src')).toBeNull();
    await fillMedia();
    expect(img.getAttribute('src')).toMatch(/^blob:3-/);
  });

  it('morph giữ src của ảnh và clip khi id không đổi; đổi id thì bỏ src cũ để fillMedia gắn file mới', async () => {
    const view = document.querySelector('#view') as HTMLElement; view.innerHTML = previewHtml(note());
    await fillMedia();
    const [img, video] = els(); const srcs = [img.getAttribute('src'), video.getAttribute('src')];
    morph(view, previewHtml(note()));
    expect(els()).toEqual([img, video]);
    expect([img.getAttribute('src'), video.getAttribute('src')]).toEqual(srcs);
    morph(view, previewHtml(note()).replace('data-media-id="m-r1"', 'data-media-id="m-r3"'));
    expect(els()[0]).toBe(img);
    expect(img.getAttribute('src')).toBeNull();
  });
});

/* #230 cùng lớp: sơ đồ mermaid trong khung xem trước cũng bị lần vẽ lại làm rỗng. */
describe('#230 vẽ lại ghi chú giữ sơ đồ mermaid', () => {
  const SRC = 'graph TD\nA-->B';
  const note = (src = SRC) => N({ raw: '```mermaid\n' + src + '\n```' });
  const box = () => document.querySelector('.mermaid-box') as HTMLElement;

  it('fillMedia vẽ lại khung đã vẽ mà bị làm rỗng; hai lần gọi chồng nhau chỉ vẽ một lần', async () => {
    const mm = (await import('mermaid')).default; // view.ts dùng cùng đối tượng này
    const render = vi.spyOn(mm, 'render').mockImplementation(async () => ({ svg: '<svg data-x="1"></svg>' }) as any);
    // Lần vẽ của test trước (khung đã rời trang) có thể còn chờ lần nạp mermaid đầu: cho chạy xong rồi mới đếm
    await vi.dynamicImportSettled(); for (let i = 0; i < 20; i++) await Promise.resolve(); render.mockClear();
    const view = document.querySelector('#view')!; view.innerHTML = previewHtml(note());
    await Promise.all([fillMedia(), fillMedia()]);
    expect(render).toHaveBeenCalledTimes(1);
    expect(box().querySelector('svg')).not.toBeNull();
    await fillMedia(); // khung còn sơ đồ: không vẽ lại
    expect(render).toHaveBeenCalledTimes(1);
    box().innerHTML = ''; box().classList.remove('is-drawn'); // như Idiomorph làm theo markup mới
    await fillMedia();
    expect(render).toHaveBeenCalledTimes(2);
    expect(box().querySelector('svg')).not.toBeNull();
  });

  it('morph giữ khung đã vẽ khi nguồn sơ đồ không đổi; nguồn đổi thì khung rỗng để vẽ lại', () => {
    const view = document.querySelector('#view') as HTMLElement; view.innerHTML = previewHtml(note());
    const b = box(); b.innerHTML = '<svg></svg>'; b.classList.add('is-drawn');
    morph(view, previewHtml(note()));
    expect(box()).toBe(b);
    expect(b.querySelector('svg')).not.toBeNull();
    expect(b.classList.contains('is-drawn')).toBe(true);
    morph(view, previewHtml(note()).replace(/data-sig="[^"]*"/, 'data-sig="x"').replace('A--&gt;B', 'A--&gt;C'));
    expect(box().hasChildNodes()).toBe(false);
  });
});
