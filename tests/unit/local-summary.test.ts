import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { netError, stubChat } from './helpers/llm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canSummarizeLocally, isLocalSummary, JOIN_MAX, localSummary, sentences } from '../../src/ai/local-summary';
import { enhance, enhanceLocal, hasAiSummary } from '../../src/ai/summary';
import { versionsOf, verMeta } from '../../src/ai/versions';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { allActions } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { render } from '../../src/router';

/* #66 Tóm tắt nhanh trên máy: hàm thuần trên lời thoại tiếng Việt cố định, và các đường gọi enhance() khi chưa có model. */

const MEETING: any = {
  id: 'n-local', title: 'Họp kế hoạch quý 4', date: '2026-10-02', start: '09:00', end: '10:00', calendar: false,
  attendees: ['me', 'p-an', 'p-binh'], folder: '', tags: [], template: 'general', enhanced: null, audio: null, duration: 30,
  speakers: { 'p-an': 'Nguyễn An', 'p-binh': 'Trần Bình' },
  raw: '- Ngân sách marketing quý 4 tăng 10%\n- Ra mắt bản mobile trong tháng 11',
  transcript: [
    ['me', 'Xin chào mọi người, mình bắt đầu nhé.'],
    ['p-an', 'Ừ.'],
    ['p-binh', 'Ok, vâng ạ.'],
    ['me', 'Doanh thu quý 3 tăng nhờ kênh đối tác, kênh quảng cáo giảm mạnh.'],
    ['p-an', 'Mình thống nhất dồn ngân sách marketing quý 4 sang kênh đối tác.'],
    ['p-binh', 'Bình sẽ gửi báo giá kênh đối tác trước thứ sáu.'],
    ['me', 'An cần chốt danh sách đối tác ngày 15/10.'],
    ['p-an', 'Bản mobile có kịp ra mắt trong tháng 11 không?'],
    ['me', 'Kênh đối tác mang lại nhiều khách hàng mới hơn kênh quảng cáo.'],
    ['p-binh', 'Được rồi, thế nhé.'],
  ],
};
const meeting = (extra: Record<string, any> = {}) => JSON.parse(JSON.stringify({ ...MEETING, ...extra }));
const allText = (n: any) => [n.raw, ...n.transcript.map((l: any) => l[1])].join('\n');

describe('localSummary: hàm thuần trên lời thoại tiếng Việt cố định', () => {
  const e = localSummary(meeting(), 1234);

  it('có tổng quan, điểm chính; đánh dấu by.provider = local, không phải bản mẫu', () => {
    expect(e.summary.length).toBeGreaterThan(20);
    expect(e.points.length).toBeGreaterThan(0);
    expect(e.by).toEqual({ provider: 'local', model: '', at: 1234 });
    expect(isLocalSummary(e)).toBe(true);
    expect(isLocalSummary({ by: { provider: 'ollama' } } as any)).toBe(false);
  });

  it('câu quyết định ("thống nhất", "chốt") vào Quyết định', () => {
    expect(e.decisions).toContain('Mình thống nhất dồn ngân sách marketing quý 4 sang kênh đối tác.');
    expect(e.decisions).toContain('An cần chốt danh sách đối tác ngày 15/10.');
  });

  it('câu việc cần làm ("sẽ", "cần", thứ trong tuần, ngày) vào Việc cần làm, người được giao theo tên trong câu', () => {
    const acts = Object.fromEntries(e.actions.map(a => [a.text, a.owner]));
    expect(acts['Bình sẽ gửi báo giá kênh đối tác trước thứ sáu.']).toBe('p-binh');
    expect(acts['An cần chốt danh sách đối tác ngày 15/10.']).toBe('p-an');
    expect(e.actions.every(a => a.done === false)).toBe(true);
  });

  it('người nói không phải người dự: việc về "me" nhưng ghi tên người đó, để không tự gửi sang Lời nhắc (#156)', () => {
    const own = (speaker: string) => localSummary(meeting({ transcript: [...MEETING.transcript, [speaker, 'Mình sẽ gửi hợp đồng thuê văn phòng trước thứ năm.']] })).actions.find(a => a.text.includes('hợp đồng')) as any;
    expect(own('s9')).toMatchObject({ owner: 'me', otherOwner: expect.any(String) });
    expect(own('me')).not.toHaveProperty('otherOwner');
  });

  it('câu hỏi vào Câu hỏi, không vào Việc cần làm', () => {
    expect(e.questions).toEqual(['Bản mobile có kịp ra mắt trong tháng 11 không?']);
    expect(e.actions.map(a => a.text)).not.toContain('Bản mobile có kịp ra mắt trong tháng 11 không?');
  });

  it('bỏ câu đệm ("Ừ.", "Ok, vâng ạ.", "Được rồi, thế nhé.", lời chào)', () => {
    const out = [e.summary, ...e.points, ...e.decisions, ...e.actions.map(a => a.text), ...e.questions].join('\n');
    for (const f of ['Ừ.', 'Ok, vâng ạ.', 'Được rồi, thế nhé.', 'Xin chào mọi người']) expect(out).not.toContain(f);
  });

  it('mọi câu ở kết quả là câu có thật trong ghi chú tay hoặc lời thoại (không có chữ mẫu)', () => {
    const src = allText(meeting());
    expect(sentences(allText(meeting())).reduce((acc, x) => acc.replace(x, ' '), e.summary).trim()).toBe('');
    const out = [...e.points, ...e.decisions, ...e.actions.map(a => a.text), ...e.questions];
    expect(out.length).toBeGreaterThan(3);
    for (const s of out) expect(src).toContain(s);
  });

  it('ghi chú tay: bỏ gạch đầu dòng, giữ câu', () => {
    expect(sentences('- Một\n* Hai. Ba!\n1. Bốn\n[01:02] Năm')).toEqual(['Một', 'Hai.', 'Ba!', 'Bốn', 'Năm']);
  });

  it('chỉ toàn câu đệm thì không tóm tắt nhanh được', () => {
    expect(canSummarizeLocally({ raw: '', transcript: [['me', 'Ừ.'], ['p-an', 'Ok, vâng ạ.']] } as any)).toBe(false);
    expect(canSummarizeLocally(meeting())).toBe(true);
  });

  it('cùng đầu vào cho cùng kết quả', () => {
    expect(localSummary(meeting(), 1)).toEqual(localSummary(meeting(), 1));
  });
});

/* #234: whisper.cpp cắt một câu nói thành hai segment; câu chào kết thành việc cần làm; câu quyết định lặp ở việc cần làm. */
describe('#234 tóm tắt nhanh: nối segment bị cắt giữa câu, bỏ câu chào kết', () => {
  // Lời thoại của issue (whisper small-q5_1 trên bản `say` 39 giây), mốc giây giữ nguyên
  const ISSUE: any = {
    ...MEETING, id: 'n-en', title: 'Release sync', attendees: ['me'], speakers: {}, raw: '',
    transcript: [
      ['me', 'Good morning everyone.', 0.0],
      ['me', 'The mobile release is late by one week because the login', 5.92],
      ['me', 'screen still crashes on older phones.', 8.77],
      ['me', 'Marketing needs the new screenshots before Wednesday.', 12.4],
      ['me', 'We decided to move the release date to Friday the 20th.', 16.1],
      ['me', 'Linda will send the screenshots to marketing by Tuesday.', 20.3],
      ['me', 'Omar will fix the crash on older phones this week.', 25.2],
      ['me', 'We agreed to turn off the staging cluster at night to save', 30.6],
      ['me', 'money.', 33.6],
      ['me', 'See you next week.', 36.9],
    ],
  };
  const all = (e: any) => [e.summary, ...e.points, ...e.decisions, ...e.actions.map((a: any) => a.text), ...e.questions];
  const e = localSummary(JSON.parse(JSON.stringify(ISSUE)), 0);

  it('câu bị cắt ở ranh giới segment thành một câu nguyên, không còn nửa câu ở mục nào', () => {
    expect(all(e).join('\n')).not.toMatch(/the login\n|the login$|to save\n|to save$|^screen still|\nscreen still|^money\.|\nmoney\./m);
    expect(e.decisions).toContain('We agreed to turn off the staging cluster at night to save money.');
    expect([e.summary, ...e.points].join('\n')).not.toContain('the login Marketing');
    const whole = 'The mobile release is late by one week because the login screen still crashes on older phones.';
    for (const s of all(e)) if (s.includes('mobile release')) expect(s).toContain(whole);
  });

  it('"See you next week." không vào Việc cần làm (và không vào mục nào)', () => {
    expect(e.actions.map((a: any) => a.text)).not.toContain('See you next week.');
    expect(all(e).join('\n')).not.toContain('See you next week');
  });

  it('câu đã vào Quyết định không lặp ở Việc cần làm', () => {
    expect(e.decisions).toContain('We decided to move the release date to Friday the 20th.');
    const acts = e.actions.map((a: any) => a.text);
    for (const d of e.decisions) expect(acts).not.toContain(d);
    expect(acts).toContain('Linda will send the screenshots to marketing by Tuesday.');
  });

  it('tiếng Việt: câu chào kết không thành việc cần làm, câu dài có "tuần sau" vẫn là việc', () => {
    const n = { ...JSON.parse(JSON.stringify(MEETING)), transcript: [...MEETING.transcript,
      ['me', 'Hẹn gặp lại tuần sau.'], ['p-an', 'Cảm ơn mọi người đã tham gia.'], ['me', 'Thanks everyone, see you on Monday.'],
      ['p-binh', 'Tuần sau Bình sẽ gửi lại bảng giá cho cả nhóm xem.']] };
    const acts = localSummary(n, 0).actions.map(a => a.text);
    for (const s of ['Hẹn gặp lại tuần sau.', 'Cảm ơn mọi người đã tham gia.', 'Thanks everyone, see you on Monday.']) expect(acts).not.toContain(s);
    expect(acts).toContain('Tuần sau Bình sẽ gửi lại bảng giá cho cả nhóm xem.');
  });

  it('câu có cụm chào kết mà vẫn có việc thật thì giữ ở Việc cần làm', () => {
    const n = { ...JSON.parse(JSON.stringify(ISSUE)), transcript: [...ISSUE.transcript,
      ['me', 'Thanks everyone, Linda will send the slides Friday.'], ['me', 'Bye, Omar will fix login tomorrow.']] };
    const acts = localSummary(n, 0).actions.map(a => a.text);
    expect(acts).toContain('Thanks everyone, Linda will send the slides Friday.');
    expect(acts).toContain('Bye, Omar will fix login tomorrow.');
  });

  it('câu quyết định có động từ giao việc ("cần", "will") vẫn là việc; chỉ có mốc thời gian thì không', () => {
    const acts = localSummary(meeting(), 0).actions.map(a => a.text);
    expect(acts).toContain('An cần chốt danh sách đối tác ngày 15/10.');
    expect(e.actions.map((a: any) => a.text)).not.toContain('We decided to move the release date to Friday the 20th.');
  });

  it('câu nối từ 3 segment (≈ 240 ký tự): mốc giờ là mốc của dòng nơi câu bắt đầu', () => {
    const n = { ...JSON.parse(JSON.stringify(ISSUE)), transcript: [
      ['me', 'Good morning everyone and welcome to the weekly sync.', 1],
      ['me', 'Linda will send the screenshots', 40],
      ['me', 'together with updated onboarding copy pricing tables partner logos regional sales numbers', 44],
      ['me', 'before reviewers check designers prepare spring landing pages campaign assets launch dates.', 48]] };
    const out = localSummary(n, 0);
    const i = out.actions.findIndex(a => a.text.startsWith('Linda will send'));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(out.actions[i].text.length).toBeGreaterThan(200);
    // Đoán theo từ khớp sẽ chọn dòng 44 hoặc 48 (mỗi dòng chứa nhiều từ của câu hơn dòng đầu)
    expect(out.actions[i].text.length).toBeLessThanOrEqual(JOIN_MAX);
    expect(out.times!.actions[i]).toBe(40);
  });

  it('segment đã kết thúc bằng dấu câu: không nối với segment sau', () => {
    const n = { ...JSON.parse(JSON.stringify(ISSUE)), transcript: [
      ['me', 'Marketing needs the new screenshots before Wednesday.'], ['me', 'linda will send them on Tuesday morning.']] };
    const acts = localSummary(n, 0).actions.map(a => a.text);
    expect(acts).toEqual(['Marketing needs the new screenshots before Wednesday.', 'linda will send them on Tuesday morning.']);
  });

  it('dòng trước đã hết câu thì không tốn trần nối: phần tiếp theo vẫn nối được với dòng sau', () => {
    const longA = 'The quarterly review covered revenue, churn, hiring plans, the office move, the partner program, the support backlog and the security audit results for the board.';
    const n = { ...JSON.parse(JSON.stringify(ISSUE)), transcript: [['me', longA, 1], ['me', 'linda will send the', 5], ['me', 'updated slides and the pricing table to marketing on friday.', 8]] };
    expect(longA.length + 1 + 'linda will send the'.length + 1 + 'updated slides and the pricing table to marketing on friday.'.length).toBeGreaterThan(JOIN_MAX);
    expect(localSummary(n, 0).actions.map(a => a.text)).toContain('linda will send the updated slides and the pricing table to marketing on friday.');
  });

  it('dòng sau viết hoa (câu mới) thì không nối dù dòng trước không có dấu câu', () => {
    const n = { ...JSON.parse(JSON.stringify(ISSUE)), transcript: [['me', 'okay so let us look at the staging numbers first'], ['me', 'The staging cluster costs too much money every single month.']] };
    const out = localSummary(n, 0);
    expect([...out.points, ...out.decisions, ...out.actions.map(a => a.text)]).toContain('The staging cluster costs too much money every single month.');
  });

  it('khác người nói: không nối', () => {
    const n = { ...JSON.parse(JSON.stringify(ISSUE)), attendees: ['me', 'p-an'], transcript: [
      ['me', 'We need to check the budget for the staging cluster'], ['p-an', 'next quarter we will buy more servers.']] };
    const out = localSummary(n, 0);
    // Tổng quan nối các câu bằng dấu cách nên chỉ xét các mục còn lại
    expect([...out.points, ...out.decisions, ...out.actions.map(a => a.text)].join('\n')).not.toContain('cluster next quarter');
  });

  it('lời thoại không có dấu câu (whisper không chấm câu): không thành một câu khổng lồ, mỗi câu tối đa JOIN_MAX ký tự hoặc một segment', () => {
    const seg = (i: number) => `we talked about part ${i} of the release plan and the staging budget`;
    const n = { ...JSON.parse(JSON.stringify(ISSUE)), transcript: Array.from({ length: 40 }, (_, i) => ['me', seg(i), i * 3]) };
    const out = localSummary(n, 0);
    const texts = all(out).flatMap(s => s === out.summary ? [] : [s]);
    expect(texts.length).toBeGreaterThan(0);
    for (const s of texts) expect(s.length, s).toBeLessThanOrEqual(JOIN_MAX);
    expect(out.summary.length).toBeLessThanOrEqual(2 * JOIN_MAX + 1);
    // Một segment dài hơn trần vẫn giữ nguyên, không bị cắt giữa chừng
    const long = 'word '.repeat(80).trim();
    const one = localSummary({ ...JSON.parse(JSON.stringify(ISSUE)), transcript: [['me', long], ['me', long + ' again']] } as any, 0);
    expect(all(one).slice(1).filter(Boolean).every(s => s === long || s === long + ' again')).toBe(true);
  });

  it('câu nối vẫn là chữ thật của lời thoại (các segment nối bằng một dấu cách)', () => {
    const src = ISSUE.transcript.map((l: any) => l[1]).join(' ');
    for (const s of all(e).slice(1)) expect(src).toContain(s);
  });
});

/* Các đường gọi enhance() khi chưa có model:
   {tự tóm tắt nền (bg+auto), tự tóm tắt không nền (capture.ts, auto), bấm tay} × {chưa có bản nào, đã có bản nhanh, đã có bản AI} */
describe('enhance() khi chưa chọn model (#65, #66)', () => {
  let n: any;
  const click = (el: Element | null) => { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); };
  beforeEach(() => {
    freezeTime(); mem.clear(); mountApp();
    replaceState(fresh()); state.settings.onboarded = true; state.settings.firstRun = { dismissed: false, done: { record: true } };
    Object.assign(rec, { active: false, noteId: null });
    ui.noteTab = 'mine'; ui.viewVer = {};
    n = meeting(); state.notes.unshift(n);
    aiCfg().llm.model = '';
    // Dò Ollama/LM Studio trong hộp "Chưa có AI": không có gì chạy. jsdom thiếu CSS.escape (router giữ focus)
    stubChat(() => netError()); vi.stubGlobal('CSS', { escape: (s: string) => s });
    history.replaceState(null, '', '#/home'); render();
  });
  afterEach(() => { vi.useRealTimers(); document.querySelector('#modal-root')!.innerHTML = ''; });

  const aiVersion = () => { n.enhanced = { summary: 'Bản AI', points: [], decisions: [], actions: [], questions: [], by: { provider: 'ollama', model: 'qwen', at: 1 } }; delete n.versions; };
  const localVersion = () => { n.enhanced = localSummary(n, 1); delete n.versions; };

  it.each([
    ['bg+auto (processing/index.ts, whisper rồi tóm tắt)', { bg: true, auto: true }],
    ['auto không nền (capture.ts: lời thoại của trình duyệt)', { auto: true }],
  ])('%s, chưa có bản nào: tóm tắt nhanh, có nhãn, việc vào Việc cần làm, thẻ Bắt đầu xong bước 2', (_, opts) => {
    enhance(n.id, opts);
    expect(isLocalSummary(n.enhanced)).toBe(true);
    expect(modalTitle()).toBeNull();
    expect(versionsOf(n)).toHaveLength(1);
    expect(verMeta(versionsOf(n)[0]).who).toBe('Quick summary (no AI)');
    expect(allActions().filter(x => x.note.id === n.id).map(x => x.action.text)).toContain('Bình sẽ gửi báo giá kênh đối tác trước thứ sáu.');
    expect(state.settings.firstRun!.done.summary).toBe(true);
    expect(toasts().join(' ')).toContain('Quick summary ready');
    // Nhãn ở khung Bản tóm tắt
    history.replaceState(null, '', `#/note/${n.id}`); ui.noteTab = 'enhanced'; render();
    expect(document.querySelector('.enh-local')!.textContent).toContain('Quick summary, no AI used');
    expect(document.querySelector('.enh-local [data-action="sum-ai"]')!.textContent).toContain('Summarize again with AI');
  });

  it('tự tóm tắt khi đã có bản nhanh: thêm bản nhanh mới', () => {
    localVersion();
    enhance(n.id, { bg: true, auto: true });
    expect(versionsOf(n)).toHaveLength(2);
    expect(isLocalSummary(n.enhanced)).toBe(true);
  });

  it.each([
    ['bg+auto', { bg: true, auto: true }],
    ['auto', { auto: true }],
    ['bấm tay', {}],
  ])('%s khi đã có bản AI: không thay bằng bản nhanh, mở hộp Chưa có AI', (_, opts) => {
    aiVersion();
    enhance(n.id, opts);
    expect(n.enhanced.summary).toBe('Bản AI');
    expect(hasAiSummary(n)).toBe(true);
    expect(modalTitle()).toBe('No AI set up for summaries');
  });

  it.each([['chưa có bản nào', () => {}], ['đã có bản nhanh', localVersion]])('bấm tay, %s: không tự tóm tắt, hộp cho chọn Tóm tắt nhanh', (_, setup) => {
    setup(); const before = n.enhanced;
    enhance(n.id);
    expect(n.enhanced).toBe(before);
    expect(modalTitle()).toBe('No AI set up for summaries');
    click(document.querySelector('.modal-foot [data-action="sum-local"]'));
    expect(isLocalSummary(n.enhanced)).toBe(true);
    expect(n.enhanced).not.toBe(before);
  });

  it('bản AI đang mở mà bấm Tóm tắt lại bằng AI (sum-ai) khi chưa có model: hộp Chưa có AI, nút Tóm tắt bằng AI mờ', () => {
    localVersion(); history.replaceState(null, '', `#/note/${n.id}`); ui.noteTab = 'enhanced'; render();
    click(document.querySelector('[data-action="sum-ai"]'));
    expect(modalTitle()).toBe('No AI set up for summaries');
    expect(document.querySelector('[data-action="sum-after-pick"]')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('chỉ toàn câu đệm: tự tóm tắt báo không đủ chữ, không tạo bản nào', () => {
    n.raw = ''; n.transcript = [['me', 'Ừ.'], ['p-an', 'Ok.']];
    enhanceLocal(n, { bg: true });
    expect(n.enhanced).toBeNull();
    expect(toasts().join(' ')).toContain('Not enough text for a quick summary');
  });
});

describe('model đang chọn bị lỗi (#66 ý 3): không tự tóm tắt nhanh, hộp lỗi có nút Tóm tắt nhanh', () => {
  beforeEach(() => {
    freezeTime(); mem.clear(); mountApp();
    replaceState(fresh()); state.settings.onboarded = true;
    Object.assign(rec, { active: false, noteId: null });
  });
  afterEach(() => { vi.useRealTimers(); });

  it('tự tóm tắt nền với Ollama tắt: không có bản nhanh, hộp lỗi có Tóm tắt nhanh; bấm thì mới có', async () => {
    const n = meeting(); state.notes.unshift(n);
    aiCfg().llm.model = 'qwen2.5:7b';
    stubChat(() => netError());
    enhance(n.id, { bg: true, auto: true });
    await vi.waitFor(() => expect(modalTitle()).toBe("Couldn't summarize"));
    expect(n.enhanced).toBeNull();
    onClick({ target: document.querySelector('.modal-foot [data-action="sum-local"]'), preventDefault() {} });
    expect(isLocalSummary(n.enhanced)).toBe(true);
  });
});
