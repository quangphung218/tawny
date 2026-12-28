import { mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { copyRich } from '../../src/core/files';
import { fresh } from '../../src/data/store';
import { noteMarkdown, summaryHtml, summaryMarkdown } from '../../src/export';
import { closeMenu } from '../../src/overlays/menu';
import { exportMenu } from '../../src/export/share-dialog';
import { setLocale } from '../../src/i18n';
import { render } from '../../src/router';

/* Định dạng xuất ghi chú (src/export) và menu Xuất file */
const enhanced = () => ({
  summary: 'Chốt phạm vi bản 0.2.',
  points: ['Âm thanh hệ thống làm trước'],
  decisions: ['Chia hai giai đoạn'],
  actions: [{ text: 'Viết helper', owner: 'minh', done: false }, { text: 'Gửi biên bản', owner: 'spk2', done: true }],
  questions: ['Khi nào thử máy thật?'],
});
const note = (over: Record<string, unknown> = {}): any => ({
  id: 'n-x', title: 'Họp P10', date: '2026-10-12', start: '09:30', attendees: ['me', 'minh'], raw: 'Ghi tay', speakers: { spk2: 'Chị Hà' },
  transcript: [['me', 'Bắt đầu nhé'], ['spk2', 'Ok anh']], enhanced: enhanced(), ...over,
});

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); Object.assign(state.settings, { onboarded: true, name: 'Quang Phùng' }); });
afterEach(() => { closeMenu(false); setLocale('en'); vi.unstubAllGlobals(); });

describe('summaryMarkdown', () => {
  it('có tiêu đề, ngày giờ, người dự và các mục tóm tắt, không kèm lời thoại', () => {
    const md = summaryMarkdown(note());
    // Ngày và người dự trên một dòng: cách nhau một lần xuống dòng thì trình xem Markdown gộp thành một đoạn
    expect(md).toMatch(/^# Họp P10\n\n[^\n]*Oct 12 · 09:30 · Attendees: Quang Phùng, Ben Carter\n/);
    for (const h of ['## Overview', '## Key points', '## Decisions', '## Tasks', '## Open questions']) expect(md).toContain(h);
    expect(md).toContain('- [ ] Viết helper (Ben Carter)');
    expect(md).toContain('- [x] Gửi biên bản (Chị Hà)');
    expect(md).not.toContain('Transcript');
    expect(md).not.toContain('Bắt đầu nhé');
    expect(md).not.toContain('Ghi tay');
  });
  it('chưa tóm tắt: chỉ phần đầu và dòng Chưa tóm tắt', () => {
    const md = summaryMarkdown(note({ enhanced: null }));
    expect(md).toContain('_Not summarized yet._');
    expect(md).not.toContain('## ');
  });
  it('mục rỗng thì bỏ', () => {
    const md = summaryMarkdown(note({ enhanced: { ...enhanced(), decisions: [], questions: [] } }));
    expect(md).not.toContain('## Decisions');
    expect(md).not.toContain('## Open questions');
  });
});

describe('noteMarkdown', () => {
  it('đủ tóm tắt, ghi chú tay, lời thoại; người nói dùng tên đã đổi', () => {
    const md = noteMarkdown(note());
    expect(md).toContain('## Tasks\n- [ ] Viết helper (Ben Carter)\n- [x] Gửi biên bản (Chị Hà)');
    expect(md).toContain('[00:06] **Quang Phùng:** Bắt đầu nhé');
    expect(md).toContain('## My notes\nGhi tay');
    expect(md).toContain('**Quang Phùng:** Bắt đầu nhé');
    expect(md).toContain('**Chị Hà:** Ok anh');
    expect(md).not.toContain('**spk2:**');
  });
  it('dòng đầu "<ngày> · Người dự: …" như bản tóm tắt; không có người dự thì chỉ ngày', () => {
    expect(noteMarkdown(note()).split('\n')[2]).toMatch(/Oct 12 · 09:30 · Attendees: Quang Phùng, Ben Carter$/);
    expect(noteMarkdown(note({ attendees: [], start: '' })).split('\n')[2]).toMatch(/Oct 12$/);
  });
  it('ghi chú tay giữ xuống dòng: dòng chữ liền nhau có ngắt dòng cứng, danh sách và dòng trống giữ nguyên', () => {
    const md = noteMarkdown(note({ raw: 'Dòng một\nDòng hai\n- mục a\n- mục b\n\nĐoạn mới' }));
    expect(md).toContain('## My notes\nDòng một  \nDòng hai\n- mục a\n- mục b\n\nĐoạn mới\n');
  });
});

describe('summaryHtml', () => {
  it('escape ký tự đặc biệt ở tiêu đề, nội dung và tên người nói', () => {
    const evil = '<img src=x onerror="a()"> & \'x\'';
    const n = note({ title: evil, speakers: { spk2: '<b>Hà</b>' }, enhanced: { ...enhanced(), summary: evil, points: [evil] } });
    const html = summaryHtml(n);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>Hà</b>');
    expect(html).toContain('&lt;img src=x onerror=&quot;a()&quot;&gt; &amp; &#39;x&#39;');
    const d = document.createElement('div'); d.innerHTML = html;
    expect(d.querySelector('h3')!.textContent).toBe(evil);
    expect(d.querySelectorAll('img').length).toBe(0);
    expect([...d.querySelectorAll('li')].map(li => li.textContent)).toContain('☑ Gửi biên bản (<b>Hà</b>)');
  });
  it('chỉ dùng thẻ đơn giản', () => {
    const tags = new Set([...summaryHtml(note()).matchAll(/<(\w+)/g)].map(m => m[1]));
    expect([...tags].every(t => ['h3', 'p', 'ul', 'li', 'b', 'br', 'i'].includes(t))).toBe(true);
  });
  it('chưa tóm tắt', () => { expect(summaryHtml(note({ enhanced: null }))).toContain('Not summarized yet.'); });
});

describe('copyRich', () => {
  it('chép cả text/html và text/plain', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', class { constructor(public items: Record<string, Blob>) {} });
    Object.defineProperty(navigator, 'clipboard', { value: { write, writeText: vi.fn() }, configurable: true });
    await copyRich('<b>x</b>', '*x*', 'Copied. Paste it into Slack.');
    const item = write.mock.calls[0][0][0];
    expect(Object.keys(item.items).sort()).toEqual(['text/html', 'text/plain']);
    expect(item.items['text/html'].type).toBe('text/html');
    expect(item.items['text/plain'].size).toBe(3);
    expect(toasts().join()).toContain('Copied. Paste it into Slack.');
  });
  it('clipboard không nhận HTML thì chép chữ thường', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', class {});
    Object.defineProperty(navigator, 'clipboard', { value: { write: vi.fn().mockRejectedValue(new Error('no')), writeText }, configurable: true });
    await copyRich('<b>x</b>', '*x*', 'ok');
    expect(writeText).toHaveBeenCalledWith('*x*');
  });
});

describe('menu Gửi biên bản và Xuất file (#350)', () => {
  const open = (n: any) => { if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (x: string) => x }); vi.stubGlobal('scrollTo', () => {}); state.notes.unshift(n); location.hash = '#/note/' + n.id; render(); const b = document.querySelector<HTMLElement>('.toolbar [data-action="open-share"]')!; exportMenu(n.id, b); return b; };
  const items = (level = 0) => [...document.querySelectorAll<HTMLElement>(`.menu[data-level="${level}"]:not(.is-leaving) > [role="menuitem"]`)];
  const labels = (level = 0) => items(level).map(b => b.querySelector('.menu-item-text')!.textContent);
  const hint = (b: HTMLElement) => b.querySelector('.menu-item-hint')?.textContent;
  const FILES = ['Download summary (.md)', 'Full note (.md)', 'Markdown with images (.zip)', 'Transcript (.txt)', 'Subtitles (.srt)', 'Recording'];
  const files = () => { items().find(b => b.textContent === 'Other files')!.click(); return items(1); };
  it('đã tóm tắt: nút chính Gửi biên bản, menu ngắn, sáu kiểu file còn lại ở File khác, không mở hộp thoại', () => {
    const b = open(note({ audio: { id: 'a', mime: 'audio/webm', duration: 60, size: 1000 }, raw: 'Bảng\n![bảng](media:m-1)' }));
    expect(b.textContent).toBe('Send minutes'); expect(b.classList.contains('btn-primary')).toBe(true);
    expect(document.querySelector('.menu-title')!.textContent).toBe('Send the bright part');
    expect(labels()).toEqual(['Web page', 'Copy to paste', 'Choose the parts…', 'Other files']);
    expect(files().every(x => x.getAttribute('aria-disabled') !== 'true')).toBe(true); expect(labels(1)).toEqual(FILES);
    expect(document.querySelector('#modal-root')!.innerHTML).toBe('');
  });
  it('bản desktop có PDF, là mục đầu', () => { (window as any).tawny = { sharePdf: async () => new Uint8Array() }; open(note()); expect(labels()[0]).toBe('PDF'); delete (window as any).tawny; });
  it('File khác: mục chưa dùng được thì khoá kèm lý do', () => {
    open(note({ transcript: [] })); const f = files();
    expect(f.map(hint)).toEqual([undefined, undefined, 'No images in this note', 'No transcript yet', 'No transcript yet', 'No recording yet']);
    expect(f.map(b => b.getAttribute('aria-disabled'))).toEqual([null, null, 'true', 'true', 'true', 'true']);
  });
  it('chưa tóm tắt: nút Xuất file, đủ các file, mục cần bản tóm tắt thì khoá kèm lý do; không có vùng sáng', () => {
    const b = open(note({ enhanced: null, transcript: [] }));
    expect(b.textContent).toBe('Export'); expect(b.classList.contains('btn-primary')).toBe(false);
    expect(labels()).toEqual(['Copy to paste', 'Web page…', ...FILES]);
    expect(items().map(hint)).toEqual(['Not summarized yet', undefined, 'Not summarized yet', undefined, 'No images in this note', 'No transcript yet', 'No transcript yet', 'No recording yet']);
    expect(document.documentElement.dataset.send).toBeUndefined();
  });
  it('tên menu cho VoiceOver kê các mục có nội dung, đúng thứ tự', () => {
    setLocale('vi'); const e = { ...enhanced(), summary: 'S', points: ['P'], decisions: ['D'], questions: ['Q'] };
    open(note({ enhanced: e })); expect(document.querySelector('.menu')!.getAttribute('aria-label')).toBe('Gửi biên bản, gồm: đã chốt, ai làm gì, tóm tắt, chi tiết, còn để ngỏ');
    closeMenu(false); state.notes.shift();
    open(note({ enhanced: { ...e, decisions: [], questions: [' '] } })); expect(document.querySelector('.menu:not(.is-leaving)')!.getAttribute('aria-label')).toBe('Gửi biên bản, gồm: ai làm gì, tóm tắt, chi tiết');
  });
});
