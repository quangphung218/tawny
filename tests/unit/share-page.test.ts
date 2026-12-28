import { mem, mountApp, modalTitle, toasts } from './helpers/env';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { MediaDB } from '../../src/data/media-db';
import { fresh } from '../../src/data/store';
import { openShare, writeShare } from '../../src/export/share-dialog';
import { AUDIO, imageKey, shareFileName, shareImageIds, sharePage, shareSize, type ShareOptions } from '../../src/export/share-page';
import { setLocale } from '../../src/i18n';
import { closeMenu } from '../../src/overlays/menu';
import { closeModal } from '../../src/overlays/modal';
import { exportMenu } from '../../src/screens/editor';

/* Trang chia sẻ (#158): nội dung, CSP, chữ độc, ẩn tên, cỡ file; hộp chọn và mặc định của nó */
const ALL: ShareOptions = { summary: true, transcript: true, notes: true, images: true, audio: true, filed: true, redact: false };
const note = (over: Record<string, unknown> = {}): any => ({
  id: 'n-share', title: 'Họp với Chị Hà', date: '2026-10-12', start: '09:30', attendees: ['me', 'minh', 'Lan Phạm'], folder: '', tags: ['kế hoạch'], raw: 'Ghi tay\n![bảng](media:m-1)',
  speakers: { spk2: 'Chị Hà' }, transcript: [['me', 'Bắt đầu nhé', 1.5], ['spk2', 'Ok anh', 65]],
  enhanced: { summary: 'Chốt phạm vi.', points: ['Ý một'], decisions: [], actions: [{ text: 'Viết helper', owner: 'minh', done: false }, { text: 'Gửi biên bản', owner: 'spk2', done: true }], questions: [] },
  audio: { id: 'a-1', mime: 'audio/webm;codecs=opus', size: 5, duration: 70, createdAt: 1 }, shots: [{ id: 'm-2', t: 12 }, { id: 'm-3', t: 20, kind: 'video' }], ...over,
});
const PNG = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
const SOUND = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'audio/webm;codecs=opus' });
const ASSETS = { [AUDIO]: SOUND, [imageKey('m-1')]: PNG, [imageKey('m-2')]: PNG };
/** Trang với base64 của file thật, và tài liệu đã phân tích */
const text = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsText(b); });
async function build(n: any, o: Partial<ShareOptions> = {}, assets: Record<string, Blob> = ASSETS, kind: 'html' | 'pdf' = 'html') {
  const blob = (await writeShare(sharePage(n, { ...ALL, ...o }, assets, kind), assets))!;
  const html = await text(blob);
  return { html, blob, doc: new DOMParser().parseFromString(html, 'text/html') };
}

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.name = 'Quang Phùng'; });
afterEach(() => { closeMenu(false); closeModal(true); setLocale('en'); delete (window as any).tawny; vi.restoreAllMocks(); });

describe('nội dung trang', () => {
  it('tiêu đề, ngày, người dự, nhãn, mục tóm tắt, việc kèm người làm, ghi chú, ảnh, lời thoại có mốc', async () => {
    const { doc } = await build(note());
    expect(doc.title).toBe('Họp với Chị Hà');
    expect(doc.querySelector('header')!.textContent).toMatch(/Monday, Oct 12, 2026 · 09:30.*Attendees: Quang Phùng, Ben Carter, Lan Phạm.*Tags: kế hoạch/s);
    expect([...doc.querySelectorAll('h2')].map(h => h.textContent)).toEqual(['Overview', 'Key points', 'Tasks', 'My notes', 'Screenshots', 'Transcript']);
    expect(doc.body.textContent).toContain('☐ Viết helper (Ben Carter)');
    expect(doc.body.textContent).toContain('☑ Gửi biên bản (Chị Hà)');
    expect([...doc.querySelectorAll('#lines > li')].map(l => l.textContent)).toEqual(['[00:01]Quang Phùng: Bắt đầu nhé', '[01:05]Chị Hà: Ok anh']);
    expect([...doc.querySelectorAll('#lines button.ts')].map(b => (b as HTMLElement).dataset.t)).toEqual(['1.5', '65']);
    expect(doc.querySelector('audio')!.getAttribute('src')).toBe('data:audio/webm;base64,AQIDBAU=');
    expect([...doc.querySelectorAll('img')].map(i => i.getAttribute('src'))).toEqual(['data:image/png;base64,iVBORw==', 'data:image/png;base64,iVBORw==']);
    expect(doc.body.textContent).toContain('Screen recording 00:20 (not included)');
  });
  it('tắt mục nào thì nội dung mục đó không có trong file', async () => {
    const { html } = await build(note(), { summary: false, transcript: false, notes: false, images: false, audio: false });
    for (const s of ['Chốt phạm vi', 'Viết helper', 'Bắt đầu nhé', 'Ghi tay', 'data:image', 'data:audio', '<audio']) expect(html, s).not.toContain(s);
  });
  it('không âm thanh: mốc là chữ thường, không phải nút', async () => {
    const { doc } = await build(note(), { audio: false });
    expect(doc.querySelectorAll('button').length).toBe(0);
    expect(doc.querySelector('#lines .ts')!.textContent).toBe('[00:01]');
  });
  it('ghi chú trống: chưa tóm tắt, không lời thoại, không âm thanh, trang vẫn đủ khung', async () => {
    const { doc } = await build(note({ enhanced: null, transcript: [], raw: '', audio: undefined, shots: undefined, attendees: [], tags: [] }), {}, {});
    expect(doc.querySelector('h1')!.textContent).toBe('Họp với Chị Hà');
    expect(doc.querySelectorAll('section').length).toBe(0);
  });
  it('ảnh không có trong kho hay không phải PNG, JPEG: giữ chú thích, không nhúng', async () => {
    const { doc, html } = await build(note(), {}, { [imageKey('m-1')]: new Blob(['<svg onload=alert(1)>'], { type: 'image/svg+xml' }) });
    expect(doc.querySelectorAll('img').length).toBe(0);
    expect(html).not.toContain('svg');
    expect(doc.querySelector('.notes')!.textContent).toBe('Ghi tay\n[bảng]');
  });
  it('mime lạ của file ghi âm không thoát khỏi thuộc tính', async () => {
    const { doc } = await build(note(), {}, { [AUDIO]: new Blob(['x'], { type: 'audio/x"><script>alert(1)</script>' }) });
    expect(doc.querySelector('audio')!.getAttribute('src')).toBe('data:audio/webm;base64,eA==');
    expect(doc.querySelectorAll('script').length).toBe(1);
  });
  it('PDF: cùng nội dung, không script, không âm thanh, không ô tìm', async () => {
    const { doc, html } = await build(note(), {}, ASSETS, 'pdf');
    expect(doc.querySelectorAll('script, audio, input, button').length).toBe(0);
    expect(html).not.toContain('script-src');
    expect(doc.querySelectorAll('#lines > li').length).toBe(2);
    expect(doc.querySelectorAll('img').length).toBe(2);
  });
});

describe('CSP và chữ độc', () => {
  const csp = (d: Document) => d.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content')!;
  it('mặc định chặn hết; script và style đúng hash, không unsafe-inline', async () => {
    const { doc } = await build(note());
    const c = csp(doc);
    expect(c).toMatch(/^default-src 'none';/);
    expect(c).not.toContain('unsafe');
    expect(c).not.toMatch(/https?:|\*/);
    const hash = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
    // Đỏ sau khi sửa SCRIPT hay STYLE: chép giá trị nhận được vào SCRIPT_HASH, STYLE_HASH
    expect(c).toContain(`script-src ${hash(doc.querySelector('script')!.textContent!)};`);
    expect(c).toContain(`style-src ${hash(doc.querySelector('style')!.textContent!)};`);
    // CSP đứng trước mọi thẻ có thể nạp hay chạy gì
    expect(doc.head.children[1]).toBe(doc.querySelector('meta[http-equiv]'));
  });
  it('script là hằng số: giống nhau giữa hai ghi chú khác nhau', async () => {
    const a = await build(note()); const b = await build(note({ title: 'Khác', transcript: [['me', 'khác', 1]] }), { redact: true });
    expect(a.doc.querySelector('script')!.textContent).toBe(b.doc.querySelector('script')!.textContent);
  });
  it('chữ độc ở mọi trường hiện thành chữ, không sinh thẻ hay thuộc tính', async () => {
    const evil = `"'><img src=x onerror=alert(1)></script></title></style><script>alert(2)</script>`;
    state.folders.push({ id: 'f-evil', name: evil, color: 'red' });
    const n = note({
      title: evil, raw: `${evil}\n![${evil.replace(/\]/g, '')}](media:m-1)`, folder: 'f-evil', tags: [evil], attendees: ['me', evil], speakers: { spk2: evil }, transcript: [['spk2', evil, 1], [evil, evil, 2]],
      enhanced: { summary: evil, points: [evil], decisions: [evil], actions: [{ text: evil, owner: evil, done: false }], questions: [evil] },
    });
    const clean = await build(note()); const shape = (d: Document) => [...d.querySelectorAll('*')].filter(e => ['SCRIPT', 'STYLE', 'TITLE', 'IMG'].includes(e.tagName)).map(e => e.tagName);
    for (const redact of [false, true]) {
      const { doc } = await build(n, { redact });
      expect(shape(doc)).toEqual(shape(clean.doc));
      expect([...doc.querySelectorAll('*')].flatMap(e => [...e.attributes]).filter(a => /^on/i.test(a.name))).toEqual([]);
      // Ẩn tên: chuỗi này cũng là tên của một người dự nên được thay (#357)
      expect(doc.querySelector('#lines > li')!.textContent).toContain(redact ? 'Person 1: Person 1' : evil);
    }
    const { doc } = await build(n);
    expect(doc.title).toBe(evil);
    expect(doc.querySelector('h1')!.textContent).toBe(evil);
    expect(doc.querySelector('.notes img')!.getAttribute('alt')).toBe(evil);
  });
});

describe('ẩn tên', () => {
  it('tên người nói, người dự, người làm không còn ở đâu: tiêu đề, title, thư mục, nhãn, chú thích ảnh, tên file', async () => {
    state.folders.push({ id: 'f-ha', name: 'Khách CHỊ HÀ', color: 'red' });
    const n = note({ folder: 'f-ha', tags: ['lan phạm'], raw: 'x\n![Ảnh Chị Hà](media:m-1)' });
    const { html, doc } = await build(n, { redact: true });
    for (const name of ['Chị Hà', 'Quang Phùng', 'Ben Carter', 'Lan Phạm']) expect(html.toLowerCase(), name).not.toContain(name.toLowerCase());
    expect(doc.title).toBe('Họp với Person 2');
    expect(doc.querySelector('header')!.textContent).toContain('Attendees: Person 1, Person 3, Person 4');
    expect(doc.body.textContent).toContain('☐ Viết helper (Person 3)');
    expect(doc.body.textContent).toContain('☑ Gửi biên bản (Person 2)');
    expect([...doc.querySelectorAll('#lines b')].map(b => b.textContent)).toEqual(['Person 1:', 'Person 2:']);
    expect(shareFileName(n, true, 'html')).toBe(`meeting-${n.date}.html`);
    expect(shareFileName(n, false, 'pdf')).toBe('hop-voi-chi-ha.pdf');
  });
  it('tên gốc của người đã đổi tên trong ghi chú cũng bị thay; hai id cùng tên là một người', async () => {
    const { html, doc } = await build(note({ title: 'Ben Carter và Minh Béo', speakers: { minh: 'Minh Béo', spk2: 'Minh Béo' } }), { redact: true });
    expect(html).not.toContain('Ben Carter'); expect(html).not.toContain('Minh Béo');
    expect(doc.title).toBe('Person 2 và Person 2');
  });
  it('chỉ thay cả từ; chữ "Me" mặc định không phải tên', async () => {
    state.settings.name = '';
    const { doc } = await build(note({ title: 'Anna, An và me', speakers: { spk2: 'An' } }), { redact: true });
    expect(doc.title).toBe('Anna, Person 2 và me');
  });
  it('tên gọi trong tiêu đề và nhãn: đúng ghi chú mẫu "1:1 với Minh", "1:1 with Ben"', async () => {
    const other = (title: string, name: string, tags: string[]) => note({ title, tags, folder: '', raw: '', attendees: ['me', 'spk2'], speakers: { spk2: name }, enhanced: null });
    for (const [title, name, tags, want] of [
      ['1:1 với Minh', 'Văn Minh', ['minh', 'doanh thu'], '1:1 với Person 2'], ['1:1 with Ben', 'Ben Carter', ['1:1'], '1:1 with Person 2'],
      ['Doanh thu của THU', 'Minh Thu', ['thu'], 'Doanh thu của Person 2'],
    ] as const) {
      const n = other(title, name, [...tags]); const { doc } = await build(n, { redact: true });
      expect(doc.title).toBe(want); expect(doc.querySelector('h1')!.textContent).toBe(want);
      expect(shareFileName(n, true, 'html')).toBe(`meeting-${n.date}.html`);
      expect(doc.querySelector('header')!.textContent).not.toContain('Tags');
    }
    setLocale('vi'); expect(shareFileName(note({ date: '2026-12-15' }), true, 'pdf')).toBe('cuoc-hop-2026-12-15.pdf');
  });
  it('nhãn và chú thích ảnh (chữ thường, tên file) bị bỏ: tên gọi không lọt qua', async () => {
    const n = note({ tags: ['họp hà'], raw: 'x\n![bảng hà](media:m-1)\n![bảng hà](media:m-none)' });
    const on = (await build(n, { redact: true })).html; const off = (await build(n)).html;
    for (const s of ['họp hà', 'bảng hà']) { expect(off).toContain(s); expect(on).not.toContain(s); }
  });
  it.each([
    ['Người dùng mới góp ý', 'Người bên kia'], ['Other topics', 'Other side'], ['Other side of the story', 'Other side'],
    ['Speaker notes for launch', 'Speaker 10'], ['Họp 10/12 Người', 'Người nói 10'], ['Kia và Bên', 'Người bên kia 2'], ['Speaker day', 'Speaker'],
  ])('tên app tự đặt không phải tên người: "%s" giữ nguyên khi người nói là "%s"', async (title, name) => {
    const { doc } = await build(note({ title, attendees: ['me', 'spk2'], speakers: { spk2: name } }), { redact: true });
    expect(doc.title).toBe(title);
    expect([...doc.querySelectorAll('#lines b')].map(b => b.textContent)).toEqual(['Person 1:', 'Person 2:']);
  });
  it.each([
    ['Chốt lịch sáng mai', 'Mai', 'Chốt lịch sáng mai'], ['Họp với Mai sáng mai', 'Mai', 'Họp với Person 2 sáng mai'], ['HỌP VỚI MAI', 'Mai', 'HỌP VỚI Person 2'],
    ['mai', 'Mai', 'Person 2'], ['Họp với mai', 'mai', 'Họp với Person 2'], ['1:1 với Minh', 'văn minh', '1:1 với Person 2'], ['Gặp Đức, đạo đức nghề', 'Đức', 'Gặp Person 2, đạo đức nghề'],
    ['What we will ship', 'Will', 'What we will ship'], ['Will: what we will ship', 'Will', 'Person 2: what we will ship'], ['Mark to mark the bill', 'Mark', 'Person 2 to mark the bill'],
    ['họp với trần mai', 'Trần Mai', 'họp với Person 2'],
  ])('tên một từ chỉ thay khi viết hoa chữ đầu: "%s", người dự "%s"', async (title, name, want) => {
    state.folders.push({ id: 'f-one', name: title, color: 'red' });
    const { doc } = await build(note({ title, folder: 'f-one', attendees: ['me', 'spk2'], speakers: { spk2: name } }), { redact: true });
    expect(doc.title).toBe(want); expect(doc.querySelector('h1')!.textContent).toBe(want);
    expect(doc.querySelector('header')!.textContent).toContain(`Folder: ${want}`);
  });
  it.each([['en', 'Monday, Oct 12, 2026 · 09:30'], ['vi', 'Thứ Hai, 12/10/2026 · 09:30']] as const)('ngày có năm (%s), cả HTML và PDF', async (loc, want) => {
    setLocale(loc);
    for (const kind of ['html', 'pdf'] as const) expect((await build(note(), {}, ASSETS, kind)).doc.querySelector('header .meta')!.textContent).toBe(want);
  });
  it('giao diện tiếng Việt: Người 1, Người 2', async () => {
    setLocale('vi');
    const { doc } = await build(note(), { redact: true });
    expect(doc.documentElement.lang).toBe('vi');
    expect([...doc.querySelectorAll('#lines b')].map(b => b.textContent)).toEqual(['Người 1:', 'Người 2:']);
  });
});

describe('cỡ file', () => {
  it('cỡ tính trước bằng đúng cỡ file ghi ra, kể cả chữ có dấu và file nhiều mẩu', async () => {
    const big = new Blob([new Uint8Array(4_000_001).fill(7)], { type: 'audio/mp4' });
    const assets = { ...ASSETS, [AUDIO]: big };
    const parts = sharePage(note(), ALL, assets);
    const { blob, doc } = await build(note(), {}, assets);
    expect(shareSize(parts, assets)).toBe(blob.size);
    const b64 = doc.querySelector('audio')!.getAttribute('src')!.split(',')[1];
    expect(Buffer.from(b64, 'base64').equals(Buffer.alloc(4_000_001, 7))).toBe(true);
  });
  it('đóng hộp giữa lúc ghép: dừng, không có file', async () => {
    expect(await writeShare(sharePage(note(), ALL, ASSETS), ASSETS, () => true)).toBeNull();
  });
  it('ảnh trong Ghi chú của tôi chỉ tính khi ghi chú được đưa vào', () => {
    expect(shareImageIds(note(), false)).toEqual(['m-2']);
    expect(shareImageIds(note(), true)).toEqual(['m-1', 'm-2']);
  });
});

describe('hộp chọn', () => {
  const box = (k: string) => document.querySelector<HTMLInputElement>(`.share-options [name="${k}"]`)!;
  const hint = (k: string) => box(k).closest('label')!.querySelector('[data-hint]')!.textContent;
  const toggle = (k: string) => { const b = box(k); b.checked = !b.checked; b.dispatchEvent(new Event('change', { bubbles: true })); };
  const stub = () => {
    vi.spyOn(AudioDB, 'get').mockImplementation(async id => (id === 'a-1' ? SOUND : undefined) as any);
    vi.spyOn(MediaDB, 'get').mockImplementation(async id => ({ id, blob: PNG, mime: 'image/png' }) as any);
  };
  const saved = () => { const got: { name: string; blob: Blob }[] = []; vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { got.push({ name: '', blob: b as Blob }); return 'blob:x'; }); vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { got[got.length - 1].name = this.download; }); return got; };

  it('mặc định ít lộ nhất: chỉ bản tóm tắt bật (#350)', async () => {
    stub(); state.notes.unshift(note()); await openShare('n-share', 'html');
    expect(modalTitle()).toBe('Share as a page');
    expect(Object.fromEntries(['summary', 'transcript', 'notes', 'images', 'audio', 'filed', 'redact'].map(k => [k, box(k).checked]))).toEqual({ summary: true, transcript: false, notes: false, images: false, audio: false, filed: false, redact: false });
    expect(document.querySelectorAll('.share-options input:disabled').length).toBe(0);
    expect(hint('redact')).toContain('Names of other people, nicknames and misspelled names can remain.');
  });
  it.each(['html', 'pdf'] as const)('%s, không đổi gì: file không có lời thoại, thư mục, nhãn; bật thì có (#350)', async kind => {
    if (!Blob.prototype.text) Blob.prototype.text = function () { return text(this); };
    const pages: string[] = []; if (kind === 'pdf') (window as any).tawny = { sharePdf: async (h: string) => { pages.push(h); return new Uint8Array([1]); } };
    stub(); const got = saved(); const folder = state.folders[0]!; state.notes.unshift(note({ folder: folder.id, tags: ['mật'], transcript: [['me', 'Câu riêng tư', 1]] }));
    const save = async () => { const k = got.length; document.querySelector<HTMLElement>('#share-save')!.click(); await vi.waitFor(() => expect(got.length).toBe(k + 1)); return kind === 'pdf' ? pages.at(-1)! : text(got[k].blob); };
    await openShare('n-share', kind); const html = await save();
    for (const s of ['Câu riêng tư', folder.name, 'mật']) expect(html).not.toContain(s);
    await openShare('n-share', kind); toggle('transcript'); toggle('filed'); const full = await save();
    for (const s of ['Câu riêng tư', folder.name, 'mật']) expect(full).toContain(s);
  });
  it('ghi chú không có thư mục hay nhãn: mục đó khoá kèm lý do', async () => {
    stub(); state.notes.unshift(note({ folder: '', tags: [] })); await openShare('n-share', 'html');
    expect([box('filed').disabled, box('filed').checked, hint('filed')]).toEqual([true, false, 'This note has no folder or tags']);
  });
  it('không có dữ liệu: mục khoá kèm lý do', async () => {
    stub(); state.notes.unshift(note({ enhanced: null, transcript: [], raw: '', audio: undefined, shots: [] })); await openShare('n-share', 'html');
    expect(['summary', 'transcript', 'notes', 'images', 'audio'].map(k => [box(k).disabled, box(k).checked, hint(k)])).toEqual([
      [true, false, 'Not summarized yet'], [true, false, 'No transcript yet'], [true, false, 'No notes yet'], [true, false, 'No images in this note'], [true, false, 'No recording yet']]);
  });
  it('file ghi âm không còn trong kho: khoá và nói rõ', async () => {
    stub(); state.notes.unshift(note({ audio: { id: 'gone', mime: 'audio/webm', size: 1, duration: 1, createdAt: 1 } })); await openShare('n-share', 'html');
    expect(box('audio').disabled).toBe(true); expect(hint('audio')).not.toBe('');
  });
  it('ảnh chỉ có trong ghi chú riêng: khoá tới khi bật Ghi chú của tôi; tắt lại thì ảnh tắt theo', async () => {
    stub(); state.notes.unshift(note({ shots: [] })); await openShare('n-share', 'html');
    expect(box('images').disabled).toBe(true); expect(hint('images')).toContain('Turn on My notes first');
    toggle('notes'); expect(box('images').disabled).toBe(false); expect(hint('images')).toBe('1 image');
    toggle('images'); toggle('notes');
    expect([box('images').disabled, box('images').checked]).toEqual([true, false]);
  });
  it('Lưu: file đúng lựa chọn, tên theo tiêu đề, hộp đóng, có thông báo', async () => {
    stub(); const got = saved(); state.notes.unshift(note()); await openShare('n-share', 'html');
    toggle('audio'); toggle('redact');
    document.querySelector<HTMLElement>('#share-save')!.click();
    await vi.waitFor(() => expect(got.length).toBe(1));
    expect(got[0].name).toMatch(/^meeting-\d{4}-\d\d-\d\d\.html$/);
    const html = await text(got[0].blob);
    expect(html).toContain('data:audio/webm;base64,AQIDBAU='); expect(html).not.toContain('Ghi tay'); expect(html).not.toContain('Chị Hà');
    expect(toasts().join()).toContain('Downloading the page.');
  });
  it('PDF: không có mục ghi âm và cỡ file; lỗi thì báo, hộp còn mở để thử lại', async () => {
    const sharePdf = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(new Uint8Array([37, 80, 68, 70]));
    (window as any).tawny = { sharePdf }; vi.spyOn(console, 'error').mockImplementation(() => {});
    if (!Blob.prototype.text) Blob.prototype.text = function () { return text(this); };
    stub(); const got = saved(); state.notes.unshift(note({ raw: '' })); await openShare('n-share', 'pdf');
    expect(modalTitle()).toBe('Export PDF'); expect(box('audio')).toBeNull(); expect(document.querySelector('#share-size')).toBeNull();
    const go = document.querySelector<HTMLElement>('#share-save')!;
    go.click(); await vi.waitFor(() => expect(toasts().join()).toContain('Could not create the file'));
    expect(go.getAttribute('aria-disabled')).toBe('false'); expect(box('notes').disabled).toBe(true); expect(box('summary').disabled).toBe(false);
    go.click(); await vi.waitFor(() => expect(got.length).toBe(1));
    expect(got[0].name).toBe('hop-voi-chi-ha.pdf'); expect(got[0].blob.type).toBe('application/pdf');
    expect(sharePdf.mock.calls[1][0]).toMatch(/^<!DOCTYPE html>/);
  });
  it('đóng hộp trong lúc tạo PDF: không tải file về', async () => {
    let done!: (b: Uint8Array) => void; (window as any).tawny = { sharePdf: () => new Promise(r => { done = r; }) };
    if (!Blob.prototype.text) Blob.prototype.text = function () { return text(this); };
    stub(); const got = saved(); state.notes.unshift(note()); await openShare('n-share', 'pdf');
    document.querySelector<HTMLElement>('#share-save')!.click();
    await vi.waitFor(() => expect(done).toBeTypeOf('function'));
    closeModal(true); done(new Uint8Array([1])); await new Promise(r => setTimeout(r, 20));
    expect(got.length).toBe(0); expect(toasts()).toEqual([]);
  });
});

describe('menu Xuất file', () => {
  const labels = () => { state.notes.unshift(note()); const b = document.createElement('button'); document.body.append(b); exportMenu('n-share', b); return [...document.querySelectorAll('.menu .menu-item-text')].map(x => x.textContent); };
  it('bản web không có mục PDF', () => { const l = labels(); expect(l).toContain('Share as a page (.html)…'); expect(l).not.toContain('PDF (.pdf)…'); });
  it('bản desktop có mục PDF', () => { (window as any).tawny = { sharePdf: async () => new Uint8Array() }; expect(labels()).toContain('PDF (.pdf)…'); });
});
