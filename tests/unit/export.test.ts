import { mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { copyRich } from '../../src/core/files';
import { fresh } from '../../src/data/store';
import { noteMarkdown, slackText, summaryHtml, summaryMarkdown } from '../../src/export';
import { closeMenu } from '../../src/overlays/menu';
import { exportMenu } from '../../src/screens/editor';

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

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.name = 'Quang Phùng'; });
afterEach(() => { closeMenu(false); vi.unstubAllGlobals(); });

describe('summaryMarkdown', () => {
  it('có tiêu đề, ngày giờ, người dự và các mục tóm tắt, không kèm lời thoại', () => {
    const md = summaryMarkdown(note());
    // Ngày và người dự trên một dòng: cách nhau một lần xuống dòng thì trình xem Markdown gộp thành một đoạn
    expect(md).toMatch(/^# Họp P10\n\n[^\n]*12\/10 · 09:30 · Người dự: Quang Phùng, Văn Minh\n/);
    for (const h of ['## Tổng quan', '## Điểm chính', '## Quyết định', '## Việc cần làm', '## Câu hỏi còn mở']) expect(md).toContain(h);
    expect(md).toContain('- [ ] Viết helper (Văn Minh)');
    expect(md).toContain('- [x] Gửi biên bản (Chị Hà)');
    expect(md).not.toContain('Lời thoại');
    expect(md).not.toContain('Bắt đầu nhé');
    expect(md).not.toContain('Ghi tay');
  });
  it('chưa tóm tắt: chỉ phần đầu và dòng Chưa tóm tắt', () => {
    const md = summaryMarkdown(note({ enhanced: null }));
    expect(md).toContain('_Chưa tóm tắt._');
    expect(md).not.toContain('## ');
  });
  it('mục rỗng thì bỏ', () => {
    const md = summaryMarkdown(note({ enhanced: { ...enhanced(), decisions: [], questions: [] } }));
    expect(md).not.toContain('## Quyết định');
    expect(md).not.toContain('## Câu hỏi còn mở');
  });
});

describe('noteMarkdown', () => {
  it('đủ tóm tắt, ghi chú tay, lời thoại; người nói dùng tên đã đổi', () => {
    const md = noteMarkdown(note());
    expect(md).toContain('## Việc cần làm\n- [ ] Viết helper (Văn Minh)\n- [x] Gửi biên bản (Chị Hà)');
    expect(md).toContain('[00:06] **Quang Phùng:** Bắt đầu nhé');
    expect(md).toContain('## Ghi chú của tôi\nGhi tay');
    expect(md).toContain('**Quang Phùng:** Bắt đầu nhé');
    expect(md).toContain('**Chị Hà:** Ok anh');
    expect(md).not.toContain('**spk2:**');
  });
  it('dòng đầu "<ngày> · Người dự: …" như bản tóm tắt; không có người dự thì chỉ ngày', () => {
    expect(noteMarkdown(note()).split('\n')[2]).toMatch(/12\/10 · 09:30 · Người dự: Quang Phùng, Văn Minh$/);
    expect(noteMarkdown(note({ attendees: [], start: '' })).split('\n')[2]).toMatch(/12\/10$/);
  });
  it('ghi chú tay giữ xuống dòng: dòng chữ liền nhau có ngắt dòng cứng, danh sách và dòng trống giữ nguyên', () => {
    const md = noteMarkdown(note({ raw: 'Dòng một\nDòng hai\n- mục a\n- mục b\n\nĐoạn mới' }));
    expect(md).toContain('## Ghi chú của tôi\nDòng một  \nDòng hai\n- mục a\n- mục b\n\nĐoạn mới\n');
  });
});

describe('slackText', () => {
  it('mrkdwn: *đậm*, • gạch đầu dòng, ☐/☑ cho việc', () => {
    const t = slackText(note());
    expect(t.split('\n')[0]).toBe('*Họp P10*');
    expect(t).toContain('Người dự: Quang Phùng, Văn Minh');
    expect(t).toContain('*Điểm chính*\n• Âm thanh hệ thống làm trước');
    expect(t).toContain('☐ Viết helper (Văn Minh)');
    expect(t).toContain('☑ Gửi biên bản (Chị Hà)');
    expect(t).not.toContain('Bắt đầu nhé');
  });
  it('chưa tóm tắt', () => { expect(slackText(note({ enhanced: null }))).toContain('_Chưa tóm tắt._'); });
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
  it('chưa tóm tắt', () => { expect(summaryHtml(note({ enhanced: null }))).toContain('Chưa tóm tắt.'); });
});

describe('copyRich', () => {
  it('chép cả text/html và text/plain', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', class { constructor(public items: Record<string, Blob>) {} });
    Object.defineProperty(navigator, 'clipboard', { value: { write, writeText: vi.fn() }, configurable: true });
    await copyRich('<b>x</b>', '*x*', 'Đã sao chép, dán vào Slack là xong.');
    const item = write.mock.calls[0][0][0];
    expect(Object.keys(item.items).sort()).toEqual(['text/html', 'text/plain']);
    expect(item.items['text/html'].type).toBe('text/html');
    expect(item.items['text/plain'].size).toBe(3);
    expect(toasts().join()).toContain('Đã sao chép, dán vào Slack là xong.');
  });
  it('clipboard không nhận HTML thì chép chữ thường', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', class {});
    Object.defineProperty(navigator, 'clipboard', { value: { write: vi.fn().mockRejectedValue(new Error('no')), writeText }, configurable: true });
    await copyRich('<b>x</b>', '*x*', 'ok');
    expect(writeText).toHaveBeenCalledWith('*x*');
  });
});

describe('menu Xuất file', () => {
  const open = (n: any) => { state.notes.unshift(n); const b = document.createElement('button'); document.body.append(b); exportMenu(n.id, b); return [...document.querySelectorAll<HTMLElement>('.menu [role="menuitem"]')]; };
  it('đủ 7 mục, không mở hộp thoại', () => {
    const items = open(note({ audio: { id: 'a', mime: 'audio/webm', duration: 60, size: 1000 } }));
    expect(items.map(b => b.querySelector('.menu-item-text')!.textContent)).toEqual(['Sao chép để dán Slack', 'Sao chép Markdown', 'Tải bản tóm tắt (.md)', 'Ghi chú đầy đủ (.md)', 'Lời thoại (.txt)', 'Phụ đề (.srt)', 'File ghi âm']);
    expect(items.every(b => b.getAttribute('aria-disabled') !== 'true')).toBe(true);
    expect(document.querySelector('#modal-root')!.innerHTML).toBe('');
  });
  it('mục chưa dùng được thì khoá kèm lý do', () => {
    const items = open(note({ enhanced: null, transcript: [] }));
    const hint = (i: number) => items[i].querySelector('.menu-item-hint')?.textContent;
    [0, 1, 2].forEach(i => { expect(items[i].getAttribute('aria-disabled')).toBe('true'); expect(hint(i)).toBe('Chưa tóm tắt'); });
    expect(items[3].getAttribute('aria-disabled')).toBeNull();
    [4, 5].forEach(i => expect(hint(i)).toBe('Chưa có lời thoại'));
    expect(hint(6)).toBe('Chưa có file ghi âm');
  });
});
