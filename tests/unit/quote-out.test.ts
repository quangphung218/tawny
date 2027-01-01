import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSendDoc } from '../../electron/send-doc';
import { notionBlocks } from '../../electron/send-notion';
import { slackMessages } from '../../electron/send-slack';
import { replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { sendDoc } from '../../src/export/send-doc';
import { sends, sendToHtml } from '../../src/export/send-to';
import { exportMenu, openParts } from '../../src/export/share-dialog';
import { type ShareOptions, sharePage } from '../../src/export/share-page';
import { shareDefaults, shareParts } from '../../src/export/share-parts';
import { setLocale } from '../../src/i18n';
import { closeMenu } from '../../src/overlays/menu';
import { render } from '../../src/router';

/* #394: câu gốc của quyết định khi biên bản ra ngoài (PDF, trang web, Slack, Notion), và tiêu đề của tóm tắt nhanh. Dữ liệu giả. */
const SAID = 'Vậy mình chốt với Lan Phạm ra mắt ngày 20-14 tháng 2, không ra mắt trước Tết nữa.';
const note = (over: Record<string, unknown> = {}, e: Record<string, unknown> = {}): any => ({
  id: 'n-out', title: 'Họp đặt bàn', date: '2026-12-30', start: '09:17', end: '09:24', attendees: ['me', 'Lan Phạm'], folder: '', tags: [], raw: '', speakers: { spk2: 'Chị Hà' },
  transcript: [['me', 'Chào mọi người.', 2, 5], ['spk2', SAID, 174.7, 183], ['me', 'Mình thuê thêm một người kiểm thử nhé.', 200, 205]],
  enhanced: { summary: 'Dời ngày ra mắt.', points: [], decisions: ['', 'Ra mắt ngày 24/02, không ra mắt trước Tết', 'Mua máy chủ mới'], times: { decisions: [null, 174, null] }, actions: [], questions: [], ...e }, ...over,
});
const quick = () => note({}, { decisions: [SAID], times: { decisions: [174.7] }, by: { provider: 'local', model: '', at: 1 } });
type Out = (n: any, o?: Partial<ShareOptions>) => string;
const web = (kind: 'html' | 'pdf'): Out => (n, o = {}) => sharePage(n, { ...shareDefaults(n), ...o }, {}, kind).join('').split('</style>')[1]!;
const doc = (n: any, o: Partial<ShareOptions> = {}) => parseSendDoc(JSON.parse(JSON.stringify(sendDoc(n, { ...shareDefaults(n), ...o }))))!;
const OUT: [string, Out][] = [['PDF', web('pdf')], ['trang web', web('html')], ['Slack', (n, o) => JSON.stringify(slackMessages(doc(n, o)))], ['Notion', (n, o) => JSON.stringify(notionBlocks(doc(n, o)))]];

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); Object.assign(state.settings, { onboarded: true, name: 'Minh Quân' }); setLocale('vi'); sends.state = null; });
afterEach(() => { delete (window as any).tawny; document.querySelector('#send-panel')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); closeMenu(false); setLocale('en'); ui.noteTab = 'mine'; vi.restoreAllMocks(); });

describe.each(OUT)('%s', (_name, out) => {
  it('mặc định không có câu gốc nào', () => { const s = out(note()); expect(s).toContain('24/02'); for (const x of ['20-14', 'Chị Hà', '02:54']) expect(s).not.toContain(x); });
  it('bật thì có câu, tên và giờ dưới quyết định của nó; quyết định không có câu gốc thì không ghi gì thêm', () => {
    const s = out(note(), { quotes: true }); expect(s).toContain(SAID); const at = ['24/02', 'Chị Hà', '02:54', '20-14', 'Mua máy chủ mới'].map(x => s.indexOf(x)); expect(at).not.toContain(-1); expect([...at].sort((a, b) => a - b)).toEqual(at); expect(s).not.toContain('Chưa tìm thấy');
  });
  it('tắt Bản tóm tắt thì câu gốc cũng không ra', () => expect(out(note(), { quotes: true, summary: false })).not.toContain('20-14'));
  it('ẩn tên: có câu, không còn tên, kể cả tên bị cắt giữa câu dài', () => {
    const s = out(note(), { quotes: true, redact: true }); expect(s).toContain('20-14'); for (const x of ['Chị Hà', 'Lan', 'Phạm', 'Minh Quân']) expect(s).not.toContain(x);
    const long = `${'Cửa hàng nào cũng bận dịp này. '.repeat(3)}Lan Phạm ${'và nhóm của mình đồng ý '.repeat(5)}ra mắt ngày 20-14 tháng 2, không ra mắt trước Tết nhé`;
    const l = out(note({ transcript: [['me', 'Chào.', 2, 5], ['spk2', long, 174.7, 199]] }), { quotes: true, redact: true }); expect(l).toContain('20-14'); for (const x of ['Lan', 'Phạm']) expect(l).not.toContain(x);
  });
  it('đã sửa ngày trong quyết định: file có ngày mới, câu gốc giữ nguyên', () => {
    const n = note(); n.enhanced.sources = [{ q: null }, { q: { t: 174.7, to: 174.7, end: 183, who: 'spk2', c: 0 }, edited: true }, { q: null }]; n.enhanced.decisions[1] = 'Ra mắt ngày 25/02, không ra mắt trước Tết';
    const s = out(n, { quotes: true }); expect(s).toContain('25/02'); expect(s).not.toContain('24/02'); expect(s).toContain(SAID);
  });
  it('tóm tắt nhanh: không ghi là đã chốt, câu chép nguyên không lặp lại', () => {
    const s = out(quick(), { quotes: true }); expect(s).not.toContain('Đã chốt'); expect(s).toContain('Các câu có thể là quyết định'); expect(s.split('20-14').length).toBe(2); expect(out(note())).toContain('Đã chốt');
    const ja = note({ title: '会議' }, { summary: '発売日を変更することになりました。', decisions: ['発売日は二月にしましょう'], by: { provider: 'local' } }); const j = out(ja); expect(j).toContain('決定の可能性がある発言'); expect(j).not.toContain('決定事項');
  });
  it('chữ trong câu gốc không thành mã của nơi nhận', () => { const s = out(note({ transcript: [['spk2', 'Ra mắt ngày 20-14 tháng 2, không ra mắt trước Tết <!channel> <img src=x>', 174.7, 183]] }), { quotes: true }); expect(s).toContain('20-14'); if (_name !== 'Notion') expect(s).not.toMatch(/<!channel>|<img src=x>/); });
});

it('lời thoại không có giờ thì không ghi giờ', () => { const n = note({ transcript: [['me', 'Chào.'], ['spk2', SAID]] }); for (const [name, out] of OUT) { const s = out(n, { quotes: true }); expect(s, name).toContain('20-14'); expect(s, name).not.toMatch(/0\d:\d\d.{0,12}Vậy mình/); } });
it('Slack: câu gốc là dòng trích; Notion: khối trích dẫn ngay dưới quyết định, người nói in đậm', () => {
  expect(JSON.stringify(slackMessages(doc(note(), { quotes: true })))).toContain('\\n> *Chị Hà* 02:54 Vậy mình chốt');
  const b = notionBlocks(doc(note(), { quotes: true })) as any[]; const i = b.findIndex(x => x.type === 'quote'); expect(b[i - 1].type).toBe('bulleted_list_item'); expect(b[i].quote.rich_text[0]).toMatchObject({ text: { content: 'Chị Hà' }, annotations: { bold: true } }); expect(b.filter(x => x.type === 'quote')).toHaveLength(1);
});
it('tiến trình chính: câu gốc lệch số dòng hay sai dạng thì từ chối, không ghép nhầm quyết định', () => {
  const raw = (quotes: unknown, items = ['a', ' ', 'b']) => parseSendDoc({ title: 't', meta: [], people: [], when: null, sections: [{ kind: 'bullets', title: 'x', items, quotes }] }); const q = { time: '', who: 'A', text: 'câu' };
  expect(raw([q])).toBeNull(); expect(raw([q, null, { who: 'A' }])).toBeNull(); expect((raw([null, null, q])!.sections[0] as any)).toMatchObject({ items: ['a', 'b'], quotes: [null, q] });
});

describe('bảng Chọn phần đưa vào', () => {
  const box = (k: string) => document.querySelector<HTMLInputElement>(`#send-panel:not(.is-leaving) [name="${k}"]`)!; const hint = () => box('quotes').closest('label')!.querySelector('[data-hint]')!.textContent;
  const flip = (k: string) => { const b = box(k); b.checked = !b.checked; b.dispatchEvent(new Event('change', { bubbles: true })); };
  const open = async (n: any) => { state.notes.unshift(n); location.hash = '#/note/n-out'; render(); await openParts('n-out'); };
  it('tắt sẵn mỗi lần mở; bật thì câu sẽ gửi sáng lên; tắt Bản tóm tắt thì công tắc khoá kèm lý do', async () => {
    await open(note()); expect(box('quotes').checked).toBe(false); expect(box('quotes').disabled).toBe(false); expect(box('quotes').closest('label')!.textContent).toContain('Câu gốc của quyết định'); expect(document.documentElement.dataset.send!.split(' ')).not.toContain('quotes');
    flip('quotes'); expect(document.documentElement.dataset.send!.split(' ')).toContain('quotes'); expect([...document.querySelectorAll('#view [data-part="quotes"]')].map(x => x.textContent)).toEqual([expect.stringContaining('20-14')]);
    flip('summary'); expect(box('quotes').checked).toBe(false); expect(box('quotes').disabled).toBe(true); expect(hint()).toContain('Bật Bản tóm tắt trước'); flip('summary'); expect(box('quotes').checked).toBe(false); expect(box('quotes').disabled).toBe(false); expect(hint()).toBe('');
  });
  it.each([['tóm tắt nhanh', quick(), 'Chưa có AI viết biên bản'], ['không câu nào tìm thấy', note({}, { decisions: ['Mua máy chủ mới'] }), 'Chưa tìm thấy câu gốc'], ['không có lời thoại', note({ transcript: [] }), 'Chưa có lời thoại']] as const)('%s: công tắc khoá, nói lý do', async (_w, n, why) => { await open(n); expect(box('quotes').disabled).toBe(true); expect(hint()).toContain(why); expect(shareParts(n, { ...shareDefaults(n), quotes: true })).not.toContain('quotes'); });
  it('hỏi trước lần gửi đầu: kê cả câu gốc khi bật, không kê khi tắt', () => {
    (window as any).tawny = { platform: 'darwin', send: { onLink: () => {} } }; sends.state = { available: true, places: [{ id: 'send:slack:1', kind: 'slack', name: '#chung', confirmed: false }] }; const n = note(); const ask = (o = {}) => sendToHtml(n, { ...shareDefaults(n), ...o }, 'send:slack:1', '', '');
    expect(ask({ quotes: true })).toContain('câu gốc của quyết định'); expect(ask()).not.toContain('câu gốc'); expect(ask({ quotes: true, summary: false })).not.toContain('câu gốc');
  });
  it('tên của menu cho trình đọc màn hình: tóm tắt nhanh không đọc là đã chốt', () => { const n = quick(); state.notes.unshift(n); location.hash = '#/note/n-out'; render(); exportMenu('n-out', document.querySelector<HTMLElement>('.toolbar [data-action="open-share"]')!); const name = document.querySelector('.menu')!.getAttribute('aria-label')!; expect(name).toContain('các câu có thể là quyết định'); expect(name).not.toMatch(/đã chốt/i); });
});
