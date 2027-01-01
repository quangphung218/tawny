import { mem, mountApp, modalTitle, toasts } from './helpers/env';
import { pageTasks } from './helpers/share';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state, ui } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { MediaDB } from '../../src/data/media-db';
import { fresh } from '../../src/data/store';
import { exportMenu, openParts, shareNow, writeShare } from '../../src/export/share-dialog';
import { pushVersion } from '../../src/ai/versions';
import { shareParts } from '../../src/export/share-parts';
import { AUDIO, imageKey, shareFileName, shareImageIds, sharePage, shareSize, type ShareOptions } from '../../src/export/share-page';
import { setLocale } from '../../src/i18n';
import { closeMenu } from '../../src/overlays/menu';
import { closeModal } from '../../src/overlays/modal';
import { render } from '../../src/router';

/* Trang chia sẻ (#158): nội dung, CSP, chữ độc, ẩn tên, cỡ file; hộp chọn và mặc định của nó */
const ALL: ShareOptions = { summary: true, quotes: true, transcript: true, notes: true, images: true, audio: true, filed: true, redact: false };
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

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); Object.assign(state.settings, { onboarded: true, name: 'Quang Phùng' }); });
afterEach(() => { closeMenu(false); closeModal(true); setLocale('en'); delete (window as any).tawny; vi.restoreAllMocks(); });

describe('nội dung trang', () => {
  it('tiêu đề, ngày, người dự, nhãn, mục tóm tắt, việc kèm người làm, ghi chú, ảnh, lời thoại có mốc', async () => {
    const { doc, html } = await build(note());
    expect(doc.title).toBe('Họp với Chị Hà');
    expect(doc.querySelector('header')!.textContent).toMatch(/Monday, 12 October 2026, 09:30.*Quang Phùng, Ben Carter, Lan Phạm.*Tags: kế hoạch/s);
    expect([...doc.querySelectorAll('h2')].map(h => h.textContent)).toEqual(['Summary', 'Who does what', 'Details', 'My notes', 'Screenshots', 'Transcript']);
    expect(pageTasks(html)).toEqual(['☐ Viết helper (Ben Carter)', '☑ Gửi biên bản (Chị Hà)']);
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
    expect(doc.querySelectorAll('section, h2').length).toBe(0);
  });
  it('ảnh không có trong kho hay không phải PNG, JPEG: giữ chú thích, không nhúng', async () => {
    const { doc, html } = await build(note(), {}, { [imageKey('m-1')]: new Blob(['<svg onload=alert(1)>'], { type: 'image/svg+xml' }) });
    expect(doc.querySelectorAll('img').length).toBe(0);
    expect(html).not.toContain('image/svg');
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
    expect(doc.querySelector('header')!.textContent).toContain('Person 1, Person 3, Person 4');
    expect(pageTasks(html)).toEqual(['☐ Viết helper (Person 3)', '☑ Gửi biên bản (Person 2)']);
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

/* #350: vùng sáng (shareParts) và file (sharePage) nói cùng một điều ở mọi tổ hợp công tắc */
describe('vùng sáng khớp với file', () => {
  // Trang theo ngôn ngữ biên bản: chưa có bản tóm tắt thì đoán từ lời thoại, nên nhãn có thể là tiếng Việt
  const MARK: Record<string, string | RegExp> = { people: 'Lan Phạm', folder: /Folder: |Thư mục: /, tags: 'kế hoạch', summary: 'Chốt phạm vi', quotes: 'class="said"', notes: 'Ghi tay', pics: 'alt="bảng"', shots: /(Screenshot|Ảnh chụp) 00:12/, audio: '<audio', transcript: 'id="lines"' };
  it.each([['đủ dữ liệu', {}], ['không người dự, nhãn, ảnh chụp', { attendees: [], tags: [], shots: [] }], ['không ghi chú tay, lời thoại', { raw: '', transcript: [] }], ['chưa tóm tắt', { enhanced: null }], ['quyết định có câu gốc', { transcript: [['me', 'Mình chốt phát hành bản mới vào thứ Sáu.', 1.5], ['spk2', 'Ok anh', 65]], enhanced: { ...note().enhanced, decisions: ['Phát hành bản mới vào thứ Sáu'] } }]] as const)('%s', (_what, over) => {
    const keys = ['summary', 'transcript', 'notes', 'images', 'audio', 'filed', 'quotes'] as const; const n = note({ folder: state.folders[0]!.id, ...over });
    expect(shareParts(n, ALL).includes('quotes')).toBe(_what === 'quyết định có câu gốc');
    for (let bits = 0; bits < 128; bits++) {
      const o = { ...ALL, ...Object.fromEntries(keys.map((k, i) => [k, !!(bits & (1 << i))])) } as ShareOptions;
      const html = sharePage(n, o, ASSETS).filter(p => typeof p === 'string').join(''); const parts = shareParts(n, o);
      for (const [part, mark] of Object.entries(MARK)) expect(parts.includes(part as never), `${part} ${JSON.stringify(o)}`).toBe(new RegExp(mark).test(html.split('</style>')[1]));
    }
  });
  it('ẩn tên thì nhãn không ra file nên không sáng', () => { const o = { ...ALL, redact: true }; expect(shareParts(note(), o)).not.toContain('tags'); expect(sharePage(note(), o, ASSETS).join('')).not.toContain('kế hoạch'); });
});

describe('Gửi biên bản (#350)', () => {
  const panel = () => document.querySelector<HTMLElement>('#send-panel:not(.is-leaving)');
  const box = (k: string) => panel()!.querySelector<HTMLInputElement>(`[name="${k}"]`)!;
  const hint = (k: string) => box(k).closest('label')!.querySelector('[data-hint]')!.textContent;
  const toggle = (k: string) => { const b = box(k); b.checked = !b.checked; b.dispatchEvent(new Event('change', { bubbles: true })); };
  const go = (kind: 'html' | 'pdf') => panel()!.querySelector<HTMLElement>(`[data-save="${kind}"]`)!;
  const lit = () => document.documentElement.dataset.send?.split(' ');
  const stub = () => {
    vi.spyOn(AudioDB, 'get').mockImplementation(async id => (id === 'a-1' ? SOUND : undefined) as any);
    vi.spyOn(MediaDB, 'get').mockImplementation(async id => ({ id, blob: PNG, mime: 'image/png' }) as any);
    if (!Blob.prototype.text) Blob.prototype.text = function () { return text(this); };
  };
  const saved = () => { const got: { name: string; blob: Blob }[] = []; vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { got.push({ name: '', blob: b as Blob }); return 'blob:x'; }); vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { got[got.length - 1].name = this.download; }); return got; };
  const show = (over: Record<string, unknown> = {}) => { stub(); state.notes.unshift(note(over)); location.hash = '#/note/n-share'; render(); };
  const open = async (over: Record<string, unknown> = {}) => { show(over); await openParts('n-share'); };
  const send = () => document.querySelector<HTMLElement>('.toolbar [data-action="open-share"]')!;
  const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  afterEach(() => { if (panel()) key(panel()!, 'Escape'); ui.noteTab = 'mine'; ui.chatOpen = false; ui.viewVer = {}; });

  it('mặc định ít lộ nhất: chỉ bản tóm tắt bật; mở lại thì về mặc định', async () => {
    await open(); const now = () => Object.fromEntries(['summary', 'quotes', 'transcript', 'notes', 'images', 'audio', 'filed', 'redact'].map(k => [k, box(k).checked]));
    const first = { summary: true, quotes: false, transcript: false, notes: false, images: false, audio: false, filed: false, redact: false };
    expect(now()).toEqual(first); expect([...document.querySelectorAll<HTMLInputElement>('#send-panel input:disabled')].map(i => i.name)).toEqual(['quotes']); expect(document.querySelector('#modal-root')!.innerHTML).toBe('');
    toggle('transcript'); toggle('notes'); key(panel()!, 'Escape'); expect(panel()).toBeNull();
    await openParts('n-share'); expect(now()).toEqual(first);
  });
  it('công tắc đổi vùng sáng ngay; đóng thì hết mờ và về tab cũ', async () => {
    await open(); expect(ui.noteTab).toBe('enhanced'); expect(lit()).toEqual(['head', 'people', 'summary', 'sheet']);
    toggle('notes'); expect(lit()).toContain('notes'); expect(document.querySelector('.send-extra [data-part="notes"]')!.textContent).toContain('Ghi tay\n[bảng]');
    toggle('summary'); toggle('notes'); expect(lit()).toEqual(['head', 'people']);
    key(panel()!, 'Escape'); expect(lit()).toBeUndefined(); expect(ui.noteTab).toBe('mine'); expect(document.querySelector('.send-extra')).toBeNull(); expect(document.activeElement).toBe(send());
  });
  it('vẽ lại màn khi bảng đang mở: vùng sáng và bảng còn nguyên', async () => { await open(); toggle('transcript'); render(); expect(lit()).toContain('transcript'); expect(box('transcript').checked).toBe(true); expect(send().getAttribute('aria-expanded')).toBe('true'); });
  it.each(['menu', 'bảng'])('đổi màn khi %s đang mở: đóng, hết mờ', async what => {
    if (what === 'menu') { show(); exportMenu('n-share', send()); } else await open();
    expect(lit()).toBeDefined(); location.hash = '#/home'; render(); expect(lit()).toBeUndefined(); expect(panel()).toBeNull(); expect(document.querySelector('.menu:not(.is-leaving)')).toBeNull();
  });
  it('đang xem bản tóm tắt cũ: chuyển sang bản đang dùng (bản sẽ gửi), đóng thì trở lại', () => {
    show({ versions: [{ id: 'v1', at: 1, provider: 'x', model: 'm', seconds: 1, edited: false, data: { summary: 'Bản cũ', points: [], decisions: [], actions: [], questions: [] } }, { id: 'v2', at: 2, provider: 'x', model: 'm', seconds: 1, edited: false, data: null }], vActive: 'v2' });
    ui.noteTab = 'enhanced'; ui.viewVer = { 'n-share': 'v1' }; render(); expect(document.querySelector('.enhanced')!.textContent).toContain('Bản cũ');
    exportMenu('n-share', send()); expect(document.querySelector('.enhanced')!.textContent).toContain('Chốt phạm vi.');
    closeMenu(true); expect(document.querySelector('.enhanced')!.textContent).toContain('Bản cũ');
  });
  it.each(['menu', 'bảng'])('bản tóm tắt mới xong trong lúc %s mở: đóng thì ở lại với bản mới', async what => {
    show(); ui.noteTab = 'mine'; render(); if (what === 'menu') exportMenu('n-share', send()); else await openParts('n-share');
    const n = state.notes[0]; pushVersion(n, { summary: 'Bản mới', points: [], decisions: [], actions: [], questions: [] }, { provider: 'x', model: 'm' }); render();
    if (what === 'menu') closeMenu(true); else key(panel()!, 'Escape');
    expect(ui.noteTab).toBe('enhanced'); expect(document.querySelector('.enhanced')!.textContent).toContain('Bản mới');
  });
  it('mở từ Ghi chú của tôi: ô ghi chú vẫn là node cũ, chỉ ẩn', async () => {
    show(); const area = document.querySelector<HTMLTextAreaElement>('#notes-area')!; expect(area).not.toBeNull();
    exportMenu('n-share', send()); expect(area.isConnected && area.hidden).toBe(true); await openParts('n-share'); expect(area.isConnected && area.hidden).toBe(true);
    key(panel()!, 'Escape'); expect(document.querySelector('#notes-area')).toBe(area); expect(area.hidden).toBe(false);
  });
  it('clip màn hình cũng ra file nên cũng sáng', async () => {
    await open({ shots: [{ id: 'm-2', t: 12 }, { id: 'c-1', t: 20, kind: 'video' }] }); toggle('images');
    expect([...document.querySelectorAll('.send-extra .media-shot')].map(f => f.getAttribute('data-part'))).toEqual(['shots', 'shots']);
  });
  it('bấm mục thứ hai khi PDF đang tạo: nói đang tạo, không có hai file', async () => {
    let done!: (b: Uint8Array) => void; (window as any).tawny = { sharePdf: () => new Promise(r => { done = r; }) }; const got = saved(); show();
    const first = shareNow('n-share', 'pdf'); await vi.waitFor(() => expect(done).toBeTypeOf('function')); document.querySelector('#toast-root')!.innerHTML = '';
    await shareNow('n-share', 'html'); expect(toasts().length).toBe(1); expect(got.length).toBe(0); done(new Uint8Array([1])); await first; expect(got.length).toBe(1);
  });
  it('mục trống của bản tóm tắt không ra file nên không sáng', () => {
    show(); exportMenu('n-share', send());
    expect([...document.querySelectorAll('.enhanced .enh-section[data-part="summary"] h3')].map(h => h.textContent)).toEqual(['Summary', 'Who does what', 'Details']);
  });
  it.each(['html', 'pdf'] as const)('%s từ menu: không hộp thoại, file không có lời thoại, ghi chú tay, thư mục, nhãn', async kind => {
    const pages: string[] = []; (window as any).tawny = { sharePdf: async (h: string) => { pages.push(h); return new Uint8Array([1]); } };
    const got = saved(); const folder = state.folders[0]!; show({ folder: folder.id, tags: ['mật'], transcript: [['me', 'Câu riêng tư', 1]] });
    await shareNow('n-share', kind); const html = kind === 'pdf' ? pages[0] : await text(got[0].blob);
    expect(got.map(g => g.name)).toEqual([`hop-voi-chi-ha.${kind}`]); expect(html).toContain('Chốt phạm vi.');
    for (const s of ['Câu riêng tư', 'Ghi tay', folder.name, 'mật']) expect(html).not.toContain(s);
  });
  it('PDF từ menu lỗi: báo lỗi, không có file, gửi lại được', async () => {
    (window as any).tawny = { sharePdf: vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(new Uint8Array([1])) }; vi.spyOn(console, 'error').mockImplementation(() => {});
    const got = saved(); show(); await shareNow('n-share', 'pdf'); expect(got.length).toBe(0); expect(toasts().join()).toContain('Could not create the file');
    await shareNow('n-share', 'pdf'); expect(got.length).toBe(1);
  });
  it('ghi chú không có thư mục hay nhãn: mục đó khoá kèm lý do', async () => {
    await open({ folder: '', tags: [] }); expect([box('filed').disabled, box('filed').checked, hint('filed')]).toEqual([true, false, 'This note has no folder or tags']);
  });
  it('không có dữ liệu: mục khoá kèm lý do', async () => {
    await open({ enhanced: null, transcript: [], raw: '', audio: undefined, shots: [] });
    expect(['summary', 'transcript', 'notes', 'images', 'audio'].map(k => [box(k).disabled, box(k).checked, hint(k)])).toEqual([
      [true, false, 'Not summarized yet'], [true, false, 'No transcript yet'], [true, false, 'No notes yet'], [true, false, 'No images in this note'], [true, false, 'No recording yet']]);
  });
  it('chưa tóm tắt: công tắc Ghi chú của tôi làm sáng ô ghi chú', async () => { await open({ enhanced: null }); expect(lit()).toEqual(['head', 'people']); toggle('notes'); expect(lit()).toEqual(['head', 'people', 'notes', 'sheet']); expect(document.querySelector('#notes-area')!.getAttribute('data-part')).toBe('notes'); });
  it('file ghi âm không còn trong kho: khoá và nói rõ', async () => {
    await open({ audio: { id: 'gone', mime: 'audio/webm', size: 1, duration: 1, createdAt: 1 } }); expect(box('audio').disabled).toBe(true); expect(hint('audio')).not.toBe('');
  });
  it('ảnh chỉ có trong ghi chú riêng: khoá tới khi bật Ghi chú của tôi; tắt lại thì ảnh tắt theo', async () => {
    await open({ shots: [] }); expect(box('images').disabled).toBe(true); expect(hint('images')).toContain('Turn on My notes first');
    toggle('notes'); expect(box('images').disabled).toBe(false); expect(hint('images')).toBe('1 image');
    toggle('images'); expect(lit()).toContain('pics'); toggle('notes');
    expect([box('images').disabled, box('images').checked]).toEqual([true, false]); expect(lit()).not.toContain('pics');
  });
  it('Ẩn tên: lời dặn về tên còn sót chỉ hiện khi đã bật', async () => {
    await open(); const h = () => box('redact').closest('label')!.querySelector<HTMLElement>('[data-hint]')!; expect(h().hidden).toBe(true);
    toggle('redact'); expect(h().hidden).toBe(false); expect(h().textContent).toContain('Names of other people, nicknames, misspelled names, and account names that are short (“cvega”) or have more letters after the name (“trandungit”) can remain.');
  });
  it('Lưu trang: file đúng lựa chọn, tên theo tiêu đề, bảng đóng, có thông báo', async () => {
    const got = saved(); await open(); toggle('audio'); toggle('redact'); go('html').click();
    await vi.waitFor(() => expect(got.length).toBe(1)); expect(panel()).toBeNull(); expect(lit()).toBeUndefined();
    expect(got[0].name).toMatch(/^meeting-\d{4}-\d\d-\d\d\.html$/);
    const html = await text(got[0].blob);
    expect(html).toContain('data:audio/webm;base64,AQIDBAU='); expect(html).not.toContain('Ghi tay'); expect(html).not.toContain('Chị Hà');
    expect(toasts().join()).toContain('Downloading the page.');
  });
  it('bản web chỉ có Lưu trang; bản desktop có thêm Lưu PDF, và ghi rõ file ghi âm chỉ vào trang web', async () => {
    await open(); expect(go('pdf')).toBeNull(); expect(hint('audio')).toBe('01:10 · 1 KB'); key(panel()!, 'Escape');
    (window as any).tawny = { sharePdf: async () => new Uint8Array() }; await openParts('n-share'); expect(go('pdf').classList.contains('btn-primary')).toBe(true); expect(hint('audio')).toBe('01:10 · 1 KB, web page only');
  });
  it('PDF lỗi: báo, bảng còn mở để thử lại', async () => {
    const sharePdf = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(new Uint8Array([37, 80, 68, 70]));
    (window as any).tawny = { sharePdf }; vi.spyOn(console, 'error').mockImplementation(() => {});
    const got = saved(); await open({ raw: '' }); const b = go('pdf');
    b.click(); await vi.waitFor(() => expect(toasts().join()).toContain('Could not create the file'));
    expect(b.getAttribute('aria-disabled')).toBe('false'); expect(box('notes').disabled).toBe(true); expect(box('summary').disabled).toBe(false);
    b.click(); await vi.waitFor(() => expect(got.length).toBe(1));
    expect(got[0].name).toBe('hop-voi-chi-ha.pdf'); expect(got[0].blob.type).toBe('application/pdf'); expect(sharePdf.mock.calls[1][0]).toMatch(/^<!DOCTYPE html>/);
  });
  it('đóng bảng trong lúc tạo PDF: không tải file về', async () => {
    let done!: (b: Uint8Array) => void; (window as any).tawny = { sharePdf: () => new Promise(r => { done = r; }) };
    const got = saved(); await open(); go('pdf').click(); await vi.waitFor(() => expect(done).toBeTypeOf('function'));
    key(panel()!, 'Escape'); done(new Uint8Array([1])); await new Promise(r => setTimeout(r, 20));
    expect(got.length).toBe(0); expect(toasts()).toEqual([]);
  });
  it('bấm ra ngoài khi còn đang đọc file ghi âm: bảng không hiện ra sau đó', async () => {
    show(); let got!: (b: Blob) => void; vi.spyOn(AudioDB, 'get').mockImplementation(() => new Promise(r => { got = r as never; }) as never);
    const opening = openParts('n-share'); await vi.waitFor(() => expect(got).toBeTypeOf('function'));
    document.querySelector('#sidebar')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); got(SOUND); await opening; expect(panel()).toBeNull(); expect(lit()).toBeUndefined();
  });
  it('Esc khi còn đang đọc file ghi âm: đóng, bảng không hiện ra sau đó', async () => {
    show(); let got!: (b: Blob) => void; vi.spyOn(AudioDB, 'get').mockImplementation(() => new Promise(r => { got = r as never; }) as never);
    const opening = openParts('n-share'); await vi.waitFor(() => expect(got).toBeTypeOf('function')); expect(lit()).toBeDefined();
    key(document.body, 'Escape'); expect(lit()).toBeUndefined(); got(SOUND); await opening; expect(panel()).toBeNull();
  });
  it('phím một chữ trong bảng không chạy phím tắt của app; bấm ra ngoài thì đóng', async () => {
    await open(); const heard = vi.fn(); document.addEventListener('keydown', heard);
    key(go('html'), 'r'); expect(heard).not.toHaveBeenCalled(); document.removeEventListener('keydown', heard);
    document.querySelector('#sidebar')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); expect(panel()).toBeNull(); expect(lit()).toBeUndefined();
  });
});
