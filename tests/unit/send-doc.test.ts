import { mem, mountApp, modalTitle, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { makeBackup } from '../../src/data/backup';
import { fresh } from '../../src/data/store';
import { summaryMarkdown } from '../../src/export';
import { parseSendDoc } from '../../electron/send-doc';
import { sendDoc } from '../../src/export/send-doc';
import { failText, initSends, loadSends, pageUrl, sendMinutes, sends, sendToHtml } from '../../src/export/send-to';
import type { ShareOptions } from '../../src/export/share-page';
import { setLocale } from '../../src/i18n';
import { closeModal } from '../../src/overlays/modal';
import type { SendFailKind, SendPlace } from '../../src/platform/bridge';
import { policyItems, renderSettings } from '../../src/screens/settings';
import { onDestClick } from '../../src/screens/integrations';
import { onClick } from '../../src/events/click';
import { restoreBlocked } from '../../src/screens/restore';

/* Biên bản gửi tới Slack, Notion (#155) phía renderer: nội dung, câu lỗi, nút trong bảng */
const o = (x: Partial<ShareOptions> = {}): ShareOptions => ({ summary: true, quotes: false, transcript: false, notes: false, images: false, audio: false, filed: false, redact: false, ...x });
const note = (over = {}): any => ({
  id: 'n-1', title: 'Họp với Chị Hà', date: '2026-10-12', start: '09:30', end: '10:15', attendees: ['me', 'Lan Phạm'], folder: '', tags: ['kế hoạch'], raw: 'Ghi tay\n![ảnh của Hà](media:m-1)', speakers: { spk2: 'Chị Hà' },
  transcript: [['me', 'Bắt đầu nhé', 1.5], ['spk2', 'Lan Phạm gửi nhé', 65]],
  enhanced: { summary: 'Chốt phạm vi với Lan Phạm.', points: ['Ý một', ' '], decisions: ['Quyết một'], actions: [{ text: 'Gửi báo giá (hạn: thứ Sáu)', owner: 'Lan Phạm', done: false }, { same: expect.any(String), text: 'Đặt phòng', owner: 'me', noOwner: true, done: true, due: '2026-10-15' }, { same: expect.any(String), text: 'Gọi khách', owner: 'me', otherOwner: 'Carlos', done: false }], questions: ['Còn gì?'] }, ...over });
const slack: SendPlace = { id: 'send:slack:1', kind: 'slack', name: '#chung', confirmed: false };
const notion: SendPlace = { id: 'send:notion', kind: 'notion', name: 'Acme', target: { id: 'p', type: 'page', title: 'Team <b>' }, confirmed: true };
function bridgeWith(places: SendPlace[], run: any = async () => ({ ok: true })) {
  let link: any; const send = { state: vi.fn(async () => ({ available: true, places })), run: vi.fn(run), onLink: (cb: any) => { link = cb; }, reset: vi.fn(async () => true) };
  (window as any).tawny = { platform: 'darwin', send }; return { send, link: (...a: any[]) => link(...a) };
}
beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); Object.assign(state.settings, { onboarded: true, name: 'Quang Phùng' }); sends.state = null; });
afterEach(() => { closeModal(true); setLocale('en'); delete (window as any).tawny; vi.restoreAllMocks(); });

describe('sendDoc', () => {
  it('đủ các mục của summaryMarkdown; việc có người làm, hạn tách khỏi chữ, "Chưa giao" theo ngôn ngữ biên bản', () => {
    const n = note(); const d = sendDoc(n, o()); const all = JSON.stringify(d);
    expect(d.sections.map(s => s.title)).toEqual(['Tóm tắt', 'Đã chốt', 'Ai làm gì', 'Chi tiết', 'Còn để ngỏ']);
    const md = summaryMarkdown(n); for (const x of ['Chốt phạm vi với Lan Phạm.', 'Ý một', 'Quyết một', 'Còn gì?', 'Gửi báo giá', 'Đặt phòng', 'Gọi khách', 'Lan Phạm', 'Carlos']) { expect(md).toContain(x); expect(all).toContain(x); }
    expect(d.sections[2]).toEqual({ kind: 'tasks', title: 'Ai làm gì', tasks: [{ same: expect.any(String), text: 'Gửi báo giá', owner: 'Lan Phạm', due: 'thứ Sáu', done: false }, { same: expect.any(String), text: 'Đặt phòng', owner: 'Chưa giao', due: '15/10', done: true }, { same: expect.any(String), text: 'Gọi khách', owner: 'Carlos', due: '', done: false }] });
    expect(d.when).toMatchObject({ start: '2026-10-12T09:30:00', end: '2026-10-12T10:15:00' }); for (const x of ['Ghi tay', 'Bắt đầu nhé', 'kế hoạch']) expect(all).not.toContain(x);
  });
  it('bật phần nào thì có phần đó; ảnh còn lại chú thích', () => {
    const d = sendDoc(note(), o({ summary: false, transcript: true, notes: true, filed: true, images: true, audio: true }));
    expect(d.sections).toEqual([{ kind: 'text', title: 'Ghi chú của tôi', items: ['Ghi tay\n[ảnh của Hà]'] }, { kind: 'lines', title: 'Lời thoại', lines: [{ time: '00:01', who: 'Quang Phùng', text: 'Bắt đầu nhé' }, { time: '01:05', who: 'Chị Hà', text: 'Lan Phạm gửi nhé' }] }]); expect(d.meta.join()).toContain('kế hoạch');
  });
  it('ẩn tên: không còn tên nào ở mọi phần, bỏ nhãn và chú thích ảnh', () => {
    const all = JSON.stringify(sendDoc(note(), o({ transcript: true, notes: true, filed: true, redact: true }))); for (const x of ['Lan', 'Hà', 'Carlos', 'Quang', 'kế hoạch']) expect(all).not.toContain(x); expect(all).toContain('Người 1');
  });
  it('ẩn tên hay đổi hạn thì vẫn nhận ra đúng việc (same); việc khác thì khác', () => {
    const same = (n: ReturnType<typeof note>, p = {}) => (parseSendDoc(sendDoc(n, o(p)))!.sections.find(s => s.kind === 'tasks') as any).tasks.map((x: any) => x.same); const a = same(note()); expect(new Set(a).size).toBe(3); expect(same(note(), { redact: true })).toEqual(a);
    const n = note(); n.enhanced!.actions[1].due = '2026-11-01'; expect(same(n)).toEqual(a); n.enhanced!.actions[1].text = 'Huỷ phòng'; expect(same(n)[1]).not.toBe(a[1]);
  });
  it('ẩn tên: chú thích ảnh có tên mà app không biết cũng không được gửi', () => {
    const n = note({ raw: '![Bác Tư ký hợp đồng](media:m-1)' }); expect(JSON.stringify(sendDoc(n, o({ notes: true })))).toContain('Bác Tư'); expect(JSON.stringify(sendDoc(n, o({ notes: true, redact: true })))).not.toContain('Bác Tư');
  });
  it('họp qua nửa đêm mà không có ngày kết thúc: không gửi giờ kết thúc trước giờ bắt đầu', () => { expect(sendDoc(note({ start: '23:30', end: '00:30' }), o()).when).not.toHaveProperty('end'); expect(sendDoc(note({ start: '' }), o()).when!.start).toBe('2026-10-12'); });
});

describe('gửi', () => {
  it('mỗi loại lỗi một câu riêng ở cả hai ngôn ngữ, không câu nào báo đã gửi', () => {
    for (const lang of ['en', 'vi'] as const) for (const kind of ['slack', 'notion'] as const) { setLocale(lang); const list = (['auth', 'forbidden', 'missing', 'rate', 'net', 'unsure', 'server', 'bad', 'unsaved', 'running'] as SendFailKind[]).map(k => failText(kind, { ok: false, kind: k, status: 400 })); expect(new Set(list).size).toBe(list.length); expect(list.join()).not.toMatch(/Sent to|Đã gửi tới|undefined/); }
    expect(failText('slack', { ok: false, kind: 'server', partial: true, done: 2, total: 5 })).toBe('Slack ssth'.slice(0, 0) + 'Lỗi'.slice(0, 0) + failText('slack', { ok: false, kind: 'server' }) + ' Slack đã nhận 2/5 tin. Hãy gửi lại để gửi phần còn thiếu.');
  });
  it('"Đã gửi" chỉ sau kết quả ok; lỗi thì toast lỗi', async () => {
    const b = bridgeWith([slack], async () => ({ ok: false, kind: 'rate', status: 429 })); await loadSends(); expect(await sendMinutes(note(), o(), slack, { confirm: true })).toBe(false); expect(toasts().join()).toContain('too many requests'); expect(toasts().join()).not.toContain('Sent to');
    b.send.run.mockResolvedValue({ ok: true }); expect(await sendMinutes(note(), o(), slack, { confirm: true })).toBe(true); expect(toasts().join()).toContain('Sent to Slack · #chung');
  });
  it('trang Notion không còn: hỏi trước khi tạo trang mới', async () => {
    const b = bridgeWith([notion], async (j: any) => (j.fresh ? { ok: true, url: 'https://www.notion.so/x', updated: false, kept: 0 } : { ok: false, kind: 'page' })); await loadSends();
    await sendMinutes(note(), o(), notion, { confirm: false }); expect(modalTitle()).toBe('Create a new page?'); expect(b.send.run).toHaveBeenCalledTimes(1);
    (document.querySelector('[data-action="confirm-ok"]') as HTMLElement).click(); await vi.waitFor(() => { expect(b.send.run).toHaveBeenCalledTimes(2); }); expect(b.send.run.mock.calls[1][0]).toMatchObject({ fresh: true });
  });
  it('đang gửi thì chưa khôi phục được bản sao lưu', async () => { let done: (v: any) => void = () => {}; bridgeWith([slack], () => new Promise(r => { done = r; })); const p = sendMinutes(note(), o(), slack, { confirm: true }); expect(restoreBlocked()).toContain('Already sending'); done({ ok: true }); await p; expect(restoreBlocked()).toBe(''); });
  it('link trang ghi vào ghi chú, cả ghi chú trong thùng rác; sao lưu không có webhook hay token', async () => {
    const n = note(); state.notes.unshift(n); state.trash = [{ ...note({ id: 'n-2' }), deletedAt: 1 }] as any; const b = bridgeWith([slack, notion]); initSends(); const link = { page: 'p', url: 'https://www.notion.so/p', title: 'x', target: notion.target, blocks: [] };
    expect(await b.link('n-1', link)).toBe(true); expect(await b.link('n-2', link)).toBe(true); expect(await b.link('n-lạ', link)).toBe(false); expect(state.notes[0].links!.notion).toEqual(link); expect(state.trash![0].links!.notion).toEqual(link); expect(makeBackup()).not.toMatch(/hooks\.slack\.com|ntn_/);
    await b.link('n-1', null); expect(state.notes[0].links).toBeUndefined();
  });
  it('ghi chú bị xoá hẳn trong lúc gửi: nói đúng nguyên nhân, không nói tới ổ đĩa', async () => {
    const n = note(); state.notes.unshift(n); bridgeWith([notion], async () => { state.notes.shift(); return { ok: false, kind: 'unsaved' }; }); await sendMinutes(n, o(), notion, { confirm: false }); expect(toasts().join()).toContain('The note was deleted'); expect(toasts().join()).not.toContain('disk');
    state.notes.unshift(n); bridgeWith([notion], async () => ({ ok: false, kind: 'unsaved' })); await sendMinutes(n, o(), notion, { confirm: false }); expect(toasts().join()).toContain('disk space');
  });
  it('ẩn tên mà có phần được giữ lại: nhắc phần đó có thể còn tên', async () => {
    bridgeWith([notion], async () => ({ ok: true, updated: true, kept: 1 })); await sendMinutes(note(), o(), notion, { confirm: false }); expect(toasts().join()).not.toContain('can still show names'); await sendMinutes(note(), o({ redact: true }), notion, { confirm: false }); expect(toasts().join()).toContain('can still show names');
  });
  it('nhân đôi ghi chú: bản sao không có link trang Notion, bản gốc còn', () => {
    const link = { page: 'p', url: 'https://www.notion.so/p', title: 'x', target: notion.target!, blocks: [] }; state.notes = [note({ links: { notion: link } })]; const b = document.createElement('button'); Object.assign(b.dataset, { action: 'duplicate-note', note: 'n-1' }); document.body.append(b); onClick({ target: b, preventDefault() {} });
    expect(state.notes).toHaveLength(2); expect(state.notes.find(x => x.id !== 'n-1')!.links).toBeUndefined(); expect(state.notes.find(x => x.id === 'n-1')!.links!.notion).toEqual(link);
  });
  it('chỉ mở link của Notion', () => { expect(pageUrl('https://www.notion.so/a')).toBe('https://www.notion.so/a'); for (const x of ['javascript:alert(1)', 'https://evil.com/notion.so', 'https://notion.so.evil.com/', undefined]) expect(pageUrl(x)).toBe(''); });
});

describe('giao diện', () => {
  it('chưa nối gì: chỉ có link tới Tích hợp; đã nối: mỗi nơi một nút, tên được escape', async () => {
    bridgeWith([]); await loadSends(); expect(sendToHtml(note(), o(), '', '')).toContain('#/settings#integrations');
    bridgeWith([slack, notion]); await loadSends(); const d = document.createElement('div'); d.innerHTML = sendToHtml(note(), o({ images: true }), '', ''); expect([...d.querySelectorAll('button')].map(b => b.textContent)).toEqual(['Send to Slack · #chung', 'Send to Notion · Team <b>']); expect(d.textContent).toContain('Images and the recording can’t be sent');
    d.innerHTML = sendToHtml(note({ links: { notion: { page: 'p', url: 'https://evil.com', title: '', target: notion.target, blocks: [], pending: ['k'] } } }), o(), '', ''); expect(d.textContent).toContain('Update Notion · Team <b>'); expect(d.textContent).toContain('didn’t finish'); expect(d.querySelector('a')).toBeNull();
  });
  it('bước xác nhận nêu đúng các phần đang bật và nơi nhận', async () => { bridgeWith([slack]); await loadSends(); const d = document.createElement('div'); d.innerHTML = sendToHtml(note(), o({ transcript: true, redact: true }), slack.id, ''); expect(d.textContent).toContain('Send to Slack · #chung?'); expect(d.textContent).toContain('title, time and attendees, summary, transcript.'); expect(d.textContent).toContain('Names are hidden.'); });
  it('Cài đặt: có mục Tích hợp và điều về Slack, Notion ở bản desktop; bản web thì không', async () => {
    expect(renderSettings()).not.toContain('s-integrations'); expect(policyItems().map(x => x[0])).not.toContain('Slack and Notion');
    bridgeWith([slack, { id: 'send:notion', kind: 'notion', name: '', confirmed: false, unreadable: true }]); await loadSends(); const d = document.createElement('div'); d.innerHTML = renderSettings(); const s = d.querySelector('#s-integrations')!; expect(s.textContent).toContain('#chung'); expect(s.textContent).toContain('can’t read the saved token'); expect(policyItems().map(x => x[0])).toContain('Slack and Notion');
  });
  it.each([[true, 'Disconnected #chung.', 'info'], [false, 'couldn’t delete the secret for #chung', 'error']])('ngắt kết nối, remove trả %s: chỉ báo đã ngắt khi bí mật đã mất khỏi đĩa', async (gone, text) => {
    const b = bridgeWith([slack]); (b.send as any).remove = vi.fn(async () => gone); await loadSends(); const el = document.createElement('button'); Object.assign(el.dataset, { action: 'dest-remove', id: slack.id }); await onDestClick(el);
    (document.querySelector('[data-action="confirm-ok"]') as HTMLElement).click(); await vi.waitFor(() => { expect(toasts().join()).toContain(text); }); if (!gone) expect(toasts().join()).not.toContain('Disconnected');
  });
  it('mở app khi bí mật không đọc được: báo tên dịch vụ, link tới Tích hợp', async () => { bridgeWith([{ ...slack, unreadable: true }, { ...notion, unreadable: true }]); initSends(); await vi.waitFor(() => { expect(toasts().join()).toContain('connection to Slack, Notion'); }); });
});
