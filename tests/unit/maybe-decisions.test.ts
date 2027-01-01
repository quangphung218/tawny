import { freezeTime, mem, mountApp } from './helpers/env';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packContext, rankNotes } from '../../src/ai/ask';
import { localSummary, maybeDecision } from '../../src/ai/local-summary';
import { compareBody, pushVersion, useVersion } from '../../src/ai/versions';
import { $, $$ } from '../../src/core/dom';
import { replaceState, state, ui } from '../../src/core/state';
import { personKey, personPage, personPath } from '../../src/data/people';
import { fresh } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { noteMarkdown, summaryHtml, summaryMarkdown } from '../../src/export';
import { setLocale } from '../../src/i18n';
import { render } from '../../src/router';
import { dropDecision, keepDecision } from '../../src/screens/editor';
import { outcome } from '../../src/screens/home';

/* Tóm tắt nhanh (by.provider 'local') chỉ chép các câu có thể là quyết định (#394, #412). Ngoài màn ghi chú, không chỗ nào được
   đếm, hiện hay gọi tên chúng như quyết định đã chốt. Giờ cố định 2026-10-02 13:45 (helpers/env). */
const MAYBE = 'Mình chốt phương án hai nhé.'; const PLAIN = 'Cả nhóm xem màn đặt bàn.'; const DECIDED = 'Ra mắt ngày 24/02';
const LOCAL = { provider: 'local', model: '', at: 1 }; const AI = { provider: 'ollama', model: 'qwen3:8b', at: 1 };
const sum = (over: Record<string, any> = {}): any => ({ summary: `${MAYBE} ${PLAIN}`, points: [], decisions: [MAYBE], actions: [], questions: [], by: LOCAL, ...over });
const mk = (id: string, enhanced: any, over: Partial<Note> = {}) => ({ id, title: 'Họp ' + id, date: '2026-10-01', start: '09:00', end: '10:00', calendar: false, attendees: ['me', 'Lan'], folder: '', tags: [], template: 'general',
  duration: 0, raw: '', transcript: [], enhanced, ...over }) as Note;
const open = (hash: string) => { location.hash = hash; render(); return $('#view'); };
const openLan = () => open('#/' + personPath(personKey('Lan')));
const lan = () => personPage(personKey('Lan'))!;

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh());
  Object.assign(state.settings, { onboarded: true, uiLang: 'vi', name: 'Quang' }); state.notes = []; ui.personPage = null; setLocale('vi');
});
afterEach(() => { setLocale('en'); vi.clearAllTimers(); vi.useRealTimers(); });

describe('Trang chủ, Vừa họp xong', () => {
  it('câu có thể là quyết định không hiện, kể cả khi nó cũng đứng đầu tóm tắt hay là một việc', () => {
    expect(outcome(mk('a', sum()))).toBe(PLAIN);
    expect(outcome(mk('a', sum({ summary: MAYBE, points: ['[00:10] ' + MAYBE, 'Điểm khác'] })))).toBe('Điểm khác');
    expect(outcome(mk('a', sum({ summary: MAYBE, actions: [{ text: MAYBE, owner: 'me', done: false }] })))).toBe('');
    state.notes = [mk('a', sum()), mk('b', sum({ summary: '' }), { start: '08:00' })]; const v = open('#/home');
    expect($$('.result-text', v).map(x => x.textContent)).toEqual([PLAIN, 'Chưa có biên bản']); expect(v.textContent).not.toContain(MAYBE);
  });
  describe('tóm tắt nhanh thật (localSummary)', () => {
    const quick = (raw: string) => { const n = mk('a', null, { raw }); n.enhanced = localSummary(n, 1); return n; };
    const TWO = 'Chốt phát hành bản mới vào thứ Sáu.\nBản mới phát hành có màn đặt bàn.\nKhách hỏi về màn đặt bàn mới.';
    it('ghi chú tay không có dấu câu: tóm tắt nối hai câu thì bỏ cả đoạn', () => {
      const n = quick(TWO.replace(/\./g, '')); expect(n.enhanced!.summary).toContain('thứ Sáu Bản mới'); expect(outcome(n)).toBe('Bản mới phát hành có màn đặt bàn');
    });
    it('nhiều câu hơn số tối đa của mục quyết định: câu thừa ở tóm tắt và điểm chính cũng không hiện', () => {
      const n = quick(['một', 'hai', 'ba', 'bốn', 'năm', 'sáu'].map((x, i) => `Chốt phương án ${x} cho ${i === 5 ? 'phương án phương án sáu màn đặt bàn' : 'nhóm ' + x}.`).join('\n'));
      expect(n.enhanced!.decisions).toHaveLength(5); expect(n.enhanced!.points.join()).toContain('phương án sáu'); expect(outcome(n)).toBe('');
    });
    it('người dùng sửa hay xoá câu ở mục quyết định: câu gốc ở tóm tắt vẫn không hiện', () => {
      const n = quick(TWO); expect(n.enhanced!.summary).toContain('Chốt phát hành'); const want = 'Bản mới phát hành có màn đặt bàn.'; expect(outcome(n)).toBe(want);
      n.enhanced!.decisions[0] = 'Chốt phát hành bản mới vào thứ Hai.'; expect(outcome(n)).toBe(want); n.enhanced!.decisions[0] = 'Dời phát hành sang thứ Hai.'; expect(outcome(n)).toBe(want);
      n.enhanced!.decisions = []; expect(outcome(n)).toBe(want);
    });
  });
  it('quyết định của AI và của ghi chú cũ (không có by) hiện như trước, kể cả khi trùng chữ với tóm tắt', () => {
    for (const by of [AI, undefined]) expect(outcome(mk('a', sum({ by })))).toBe(MAYBE);
  });
});

describe('trang của một người', () => {
  it('chỉ đếm và hiện quyết định thật; cuộc họp và việc của ghi chú tóm tắt nhanh vẫn có', () => {
    state.notes = [mk('nhanh', sum({ actions: [{ text: 'Gửi báo giá', owner: 'me', otherOwner: 'Lan', done: false }] })), mk('ai', sum({ by: AI, decisions: [DECIDED] })),
      mk('cu', sum({ by: undefined, decisions: ['Thuê thêm người'] }), { date: '2026-09-01' })];
    expect(lan().decisions.map(d => d.text)).toEqual([DECIDED, 'Thuê thêm người']); expect(lan().meetings).toHaveLength(3); expect(lan().tasks).toHaveLength(1);
    const v = openLan();
    expect($('#person-decisions + .chip-count', v).textContent).toBe('2'); expect($$('.person-text', v).map(x => x.textContent)).toEqual([DECIDED, 'Thuê thêm người']);
  });
  it('chỉ có tóm tắt nhanh: phần Quyết định trống, không có số', () => {
    state.notes = [mk('nhanh', sum())]; const v = openLan();
    expect($('#person-decisions + .chip-count', v)).toBeNull(); expect(v.textContent).toContain('Chưa có quyết định nào.'); expect(v.textContent).not.toContain(MAYBE);
  });
  it('đổi giữa bản AI và bản tóm tắt nhanh của cùng ghi chú: theo bản đang dùng, dữ liệu không đổi', () => {
    const n = mk('a', sum()); state.notes = [n]; const quick = JSON.stringify(n.enhanced);
    pushVersion(n, sum({ by: AI, decisions: [DECIDED] }), { provider: 'ollama', model: 'qwen3:8b' }); expect(lan().decisions).toHaveLength(1); expect(outcome(n)).toBe(DECIDED);
    useVersion(n, (n as any).versions[0].id); expect(lan().decisions).toEqual([]); expect(outcome(n)).toBe(PLAIN); expect(JSON.stringify(n.enhanced)).toBe(quick);
  });
});

describe('chỗ vẫn giữ các câu thì gọi đúng tên', () => {
  const NAMES = { vi: ['Các câu có thể là quyết định', 'Quyết định'], en: ['Sentences that can be decisions', 'Decisions'] } as const;
  const trio = () => ({ quick: mk('a', sum({ summary: '' })), sure: [mk('b', sum({ summary: '', by: AI })), mk('c', sum({ summary: '', by: undefined }))] });
  describe.each(['vi', 'en'] as const)('%s', lang => {
    const [maybe, decided] = NAMES[lang];
    it('file .md và Sao chép để dán', () => {
      setLocale(lang); const { quick, sure } = trio();
      for (const md of [noteMarkdown, summaryMarkdown]) { expect(md(quick)).toContain(`\n## ${maybe}\n- ${MAYBE}\n`); for (const n of sure) expect(md(n)).toContain(`\n## ${decided}\n- ${MAYBE}\n`); }
      expect(summaryHtml(quick)).toContain(`<b>${maybe}</b>`); for (const n of sure) expect(summaryHtml(n)).toContain(`<b>${decided}</b>`);
    });
    it.each(['vi', 'en'] as const)('chữ gửi cho model khi hỏi nhiều cuộc họp: theo ngôn ngữ cuộc họp, giao diện %s', ui => {
      setLocale(ui);
      const ctx = (n: Note) => packContext(rankNotes([n], 'phương án', '2026-10-02'), 'phương án', 4000, lang).ctx; const { quick, sure } = trio();
      expect(ctx(quick)).toContain(`\n${maybe}:\n- ${MAYBE}`); for (const n of sure) expect(ctx(n)).toContain(`\n${decided}:\n- ${MAYBE}`);
    });
    it('So sánh: mỗi cột theo bản của cột đó', () => {
      setLocale(lang); const { quick } = trio(); pushVersion(quick, sum({ by: AI }), { provider: 'ollama', model: 'm' }); const [a, b] = (quick as any).versions;
      const box = document.createElement('div'); box.innerHTML = compareBody(quick, a.id, b.id);
      expect($$('h4', box).map(h => h.textContent).filter(x => x!.startsWith(maybe) || x!.startsWith(decided))).toEqual([maybe + ' 1', decided + ' 1']);
    });
  });
});

/* File trong src/ đọc mục quyết định của biên bản. Thêm chỗ mới: dùng realDecisions() (src/ai/local-summary.ts), hoặc gọi tên câu theo
   isLocalSummary(), rồi ghi lý do ở đây. */
const READERS: Record<string, string> = {
  'ai/ask.ts': 'tiêu đề theo isLocalSummary', 'ai/local-summary.ts': 'realDecisions', 'ai/summary.ts': 'biên bản AI vừa viết', 'ai/versions.ts': 'tiêu đề theo isLocalSummary',
  'data/people.ts': 'realDecisions', 'data/query.ts': 'chữ để tìm', 'data/search.ts': 'chữ để tìm, kết quả ghi là tóm tắt', 'events/forms.ts': 'lưu chữ vừa sửa', 'export/index.ts': 'tiêu đề theo isLocalSummary',
  'export/minutes-page.ts': 'tiêu đề theo decidedKey', 'export/page-text.ts': 'đoán ngôn ngữ', 'export/send-doc.ts': 'tiêu đề theo decidedKey', 'export/share-dialog.ts': 'tên phần theo isLocalSummary', 'export/share-parts.ts': 'bỏ qua tóm tắt nhanh',
  'screens/editor.ts': 'màn ghi chú', 'screens/home.ts': 'realDecisions, rồi maybeDecision', 'screens/note-strip.ts': 'bỏ qua tóm tắt nhanh', 'screens/person.ts': 'dữ liệu của data/people.ts, đã lọc', 'screens/quote.ts': 'màn ghi chú', 'transcript/quotes.ts': 'tìm câu gốc', 'transcript/times.ts': 'mốc giờ của câu',
};
/** Đọc decisions của biên bản: .decisions, chuỗi 'decisions' (e[key], danh sách khoá), tách biến, hay realDecisions(). Khoá i18n ('exporter.decisions') không tính */
const reads = (code: string) => /\.\s*decisions\b(?!['"`])|['"]decisions['"]|\{[^{}=;]*\bdecisions\b[^{}=;]*\}\s*=\s|\brealDecisions\(/.test(code);
describe('mọi chỗ đọc quyết định', () => {
  it('đều có trong danh sách kèm lý do', () => {
    const root = path.resolve(import.meta.dirname, '../../src');
    const files = readdirSync(root, { recursive: true }).map(f => String(f).split(path.sep).join('/')).filter(f => f.endsWith('.ts') && !f.startsWith('i18n/'));
    expect(files.filter(f => reads(readFileSync(path.join(root, f), 'utf8'))).sort()).toEqual(Object.keys(READERS).sort());
  });
  it.each([
    ['e.decisions', true], ['n.enhanced?.decisions || []', true], ['(n.enhanced as any)\n  .decisions', true], ['n.enhanced!.decisions', true], ["e['decisions']", true], ['const { points, decisions } = e;', true],
    ["for (const key of ['points', 'decisions'])", true], ['realDecisions(e)', true], ["t('exporter.decisions')", false], ['decisions: string[];', false],
  ])('bộ quét: %s', (code, hit) => { expect(reads(code)).toBe(hit); });
});

describe('màn ghi chú: xoá hết chữ của một câu', () => {
  it.each([['tóm tắt nhanh', LOCAL, 'Đã xoá câu “' + MAYBE], ['biên bản do AI viết', AI, 'Đã xoá quyết định “' + MAYBE]])('%s: thông báo gọi đúng tên', async (_, by, text) => {
    const n = mk('a', sum({ by })); state.notes = [n]; const e = n.enhanced as any;
    keepDecision(e, 0, MAYBE); e.decisions[0] = ''; dropDecision(document.createElement('p'), n, e, 0);
    await vi.advanceTimersByTimeAsync(1); expect($('#toast-root').textContent).toContain(text);
  });
});

it('chữ dạng NFD (chép từ macOS) vẫn được nhận là câu có thể là quyết định', () => {
  const nfd = MAYBE.normalize('NFD'); expect(nfd).not.toBe(MAYBE); expect(maybeDecision(nfd)).toBe(true); expect(maybeDecision(PLAIN.normalize('NFD'))).toBe(false);
});
