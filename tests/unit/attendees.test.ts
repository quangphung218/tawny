import { mem, mountApp } from './helpers/env';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { attendeesOf } from '../../src/data/attendees';
import { fresh } from '../../src/data/store';
import { docMarkdown, docPrintHtml } from '../../src/docs/export';
import { noteMarkdown, summaryHtml, summaryMarkdown } from '../../src/export';
import { frontMatter } from '../../src/export/md-folder';
import { sendDoc } from '../../src/export/send-doc';
import { sharePage } from '../../src/export/share-page';
import { shareDefaults } from '../../src/export/share-parts';
import { setLocale } from '../../src/i18n';
import { appendLine } from '../../src/recording/live';
import { render } from '../../src/router';
import { noteRow } from '../../src/shell/widgets';

/* #391: "Người bên kia" (spk2, cả kênh máy) không phải người dự khi lịch đã có danh sách; tooltip dùng cùng tên với lời thoại. */
const NAMES = ['Daniel Reed', 'Sarah Lin'];
const note = (over: Record<string, unknown> = {}): any => ({
  id: 'n-x', title: 'Weekly sync', date: '2026-10-12', start: '09:30', end: '10:00', calendar: true, folder: '', tags: [], template: 'general', duration: 30, raw: '',
  attendees: ['me', ...NAMES, 'spk2'], speakers: { spk2: 'Other side' }, transcript: [['me', 'Hello', 1], ['spk2', 'Hi there', 3]],
  enhanced: { summary: 'Done.', points: [], decisions: [], actions: [], questions: [] }, ...over,
});
const open = (n: any, at = 'note/') => { if (at === 'note/') state.notes = [n]; else { state.notes = []; state.trash = [{ ...n, trashedAt: Date.now() }] as any; } history.replaceState(null, '', `#/${at}${n.id}`); render(); };
const row = () => document.querySelector<HTMLElement>('.meta-people')!;
const spoken = () => [...new Set([...document.querySelectorAll('.t-line .t-spk strong')].map(x => x.textContent))];

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); Object.assign(state.settings, { onboarded: true, name: 'Minh Quân' }); Object.assign(rec, { active: false, noteId: null }); Object.assign(ui, { current: null, scroll: {}, noteTab: 'mine', editorPane: 'side', chatOpen: false }); });
afterEach(() => setLocale('en'));

describe('attendeesOf', () => {
  const ids = (attendees: string[], speakers: Record<string, string> = {}) => attendeesOf({ attendees, speakers });
  it.each([
    ['lịch có danh sách, tên chung', ['me', ...NAMES, 'spk2'], { spk2: 'Người bên kia' }, ['me', ...NAMES]],
    ['chưa có tên nào cho spk2', ['me', ...NAMES, 'spk2', 'spk3', 'spk9'], {}, ['me', ...NAMES]],
    ['nhãn đánh số của ngôn ngữ khác', ['me', 'Daniel Reed', 'spk3'], { spk3: 'Người bên kia 2' }, ['me', 'Daniel Reed']],
    ['đặt tên người đã có trong lịch', ['me', ...NAMES, 'spk2'], { spk2: 'sarah  lin' }, ['me', ...NAMES]],
    ['lịch viết không dấu', ['me', 'Pham Lan', 'spk2'], { spk2: 'Phạm Lan' }, ['me', 'Pham Lan']],
    ['khác dấu là hai người', ['me', 'Thúy', 'spk2'], { spk2: 'Thùy' }, ['me', 'Thúy', 'spk2']],
    ['đặt tên người chưa có trong lịch', ['me', ...NAMES, 'spk2'], { spk2: 'Helen' }, ['me', ...NAMES, 'spk2']],
    ['hai nhãn người nói cùng một tên', ['me', ...NAMES, 'spk2', 'spk3'], { spk2: 'Helen', spk3: 'helen' }, ['me', ...NAMES, 'spk2']],
    ['ghi nhanh, không có danh sách', ['me', 'spk2'], { spk2: 'Other side' }, ['me', 'spk2']],
    ['lịch chỉ có tên của chính người dùng', ['me', 'Minh Quan', 'spk2'], {}, ['me', 'Minh Quan', 'spk2']],
  ])('%s', (_n, attendees, speakers, want) => { expect(ids(attendees, speakers as any)).toEqual(want); });
});

describe('ghi chú có lịch, ghi cả hai nguồn', () => {
  it('ghi xong vẫn 3 người ở ghi chú, danh sách và thùng rác', () => {
    const n = note({ attendees: ['me', ...NAMES], transcript: [], enhanced: null }); state.notes = [n];
    appendLine(n, ['spk2', 'Hi there', 3]); open(n);
    expect(row().textContent).toMatch(/^3 people/); expect(noteRow(n)).toContain('3 people');
    open(n, 'trash/'); expect(row().textContent).toMatch(/^3 people/); expect(document.querySelectorAll('.avatar-stack .avatar')).toHaveLength(3);
  });
  it('ghi chú cũ đã lưu spk2: mọi bản xuất và gửi đi chỉ có người thật', () => {
    const n = note(); const line = 'Attendees: Minh Quân, Daniel Reed, Sarah Lin';
    for (const md of [summaryMarkdown(n), noteMarkdown(n)]) expect(md.split('\n')[2]).toMatch(new RegExp(`${line}$`));
    expect(summaryHtml(n)).toContain('Minh Quân, Daniel Reed, Sarah Lin</p>');
    expect(sendDoc(n, shareDefaults(n)).people).toHaveLength(3);
    const page = new DOMParser().parseFromString(sharePage(n, { ...shareDefaults(n), transcript: false }, {}).filter(p => typeof p === 'string').join(''), 'text/html');
    expect([...page.querySelectorAll('.name')].map(x => x.textContent!.replace(',', ''))).toEqual(['Minh Quân', ...NAMES]);
    expect(frontMatter(n)).toMatch(/attendees: \[[^\]]*Daniel Reed[^\]]*Sarah Lin"?\]/);
    const doc = { ...n, doc: { tpl: 'x', name: 'Biên bản', sections: [], at: 1 } }; for (const x of [docMarkdown(doc), docPrintHtml(doc)]) { expect(x).toContain('Sarah Lin'); expect(x).not.toContain('Other side'); }
    // Lời thoại vẫn ghi ai nói
    expect(noteMarkdown(n)).toContain('**Other side:** Hi there');
    expect(n.attendees).toContain('spk2');
  });
});

describe('tooltip người dự', () => {
  it.each([['Người bên kia', { spk2: 'Other side' }, 'You, Other side'], ['đã đặt tên', { spk2: 'Helen Ngo' }, 'You, Helen Ngo']])('cùng tên với lời thoại: %s', (_n, speakers, want) => {
    open(note({ attendees: ['me', 'spk2'], speakers })); expect(row().title).toBe(want); expect(row().querySelector('.sr-only')!.textContent).toBe(`: ${want}`);
    expect(spoken().join(', ')).toBe(want);
  });
  it('thùng rác: tên và chữ viết tắt theo ghi chú', () => {
    open(note({ attendees: ['me', 'spk2'], speakers: { spk2: 'Helen Ngo' } }), 'trash/');
    expect(row().title).toBe('Minh Quân, Helen Ngo'); const last = [...document.querySelectorAll<HTMLElement>('.avatar-stack .avatar')].at(-1)!;
    expect([last.title, last.textContent]).toEqual(['Helen Ngo', 'HN']);
  });
});

/* Guard: chỗ mới đọc thẳng n.attendees để đếm hay hiện thì đỏ. Các file dưới cần đủ id: */
const RAW: Record<string, string> = {
  'data/attendees.ts': 'chính hàm lọc', 'data/note-check.ts': 'kiểm dạng dữ liệu', 'calendar/sync.ts': 'tạo ghi chú từ lịch',
  'data/people.ts': 'trang của từng người, tự bỏ nhãn chung', 'data/speaker-names.ts': 'gợi ý tên, tự bỏ id người nói', 'data/terms.ts': 'từ vựng cho whisper, tự bỏ nhãn chung',
  'data/query.ts': 'chuỗi tìm: tìm được theo mọi người nói', 'data/search.ts': 'chuỗi tìm: tìm được theo mọi người nói',
  'ai/local-summary.ts': 'gán việc cho người nói', 'recording/live.ts': 'ghi người nói', 'recording/capture.ts': 'ghi người nói', 'transcript/whisper.ts': 'ghi người nói',
  'export/share-page.ts': 'ẩn tên: cần mọi tên có trong ghi chú',
};
it('không file nào khác đọc thẳng n.attendees để hiện, đếm hay xuất', () => {
  const root = path.resolve('src'); const files = (d: string): string[] => readdirSync(d).flatMap(f => { const p = path.join(d, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []; });
  const bad = files(root).filter(f => !f.includes(`${path.sep}i18n${path.sep}`)).flatMap(f => {
    const rel = path.relative(root, f).split(path.sep).join('/'); if (RAW[rel]) return [];
    // "có ai không" ở share-parts.ts và danh sách người nhận việc (gồm cả người nói) không đổi kết quả
    const src = readFileSync(f, 'utf8').replace(/!!\(n\.attendees \|\| \[\]\)\.length|\['me', \.\.\.n\.attendees, \.\.\.new Set\(n\.transcript/g, '');
    return /(?<!exporter)\.\s*attendees\b|\{[^{}]*\battendees\b[^{}:]*\}\s*=/.test(src) ? [rel] : [];
  });
  expect(bad).toEqual([]);
});
