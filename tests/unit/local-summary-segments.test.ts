import { describe, expect, it } from 'vitest';
import { localSummary } from '../../src/ai/local-summary';
import { noteMarkdown, slackText, summaryMarkdown } from '../../src/export/index';

/* #234 Tóm tắt nhanh: whisper.cpp cắt một câu làm hai đoạn; câu xã giao thành việc; câu quyết định cũng là việc. */

type Line = [string, string, number?, number?];
const note = (transcript: Line[], extra: Record<string, any> = {}): any => ({
  id: 'n-234', title: 'Weekly sync', date: '2026-12-01', start: '10:00', end: '10:30', calendar: false,
  attendees: ['me', 'p-linda', 'p-omar'], folder: '', tags: [], template: 'general', enhanced: null, audio: null, duration: 39,
  speakers: { 'p-linda': 'Linda', 'p-omar': 'Omar' }, raw: '', transcript, ...extra,
});
/** Mọi câu ở kết quả, Tổng quan tách theo câu */
const outOf = (e: any): string[] => [...e.summary.split(/(?<=[.!?…])\s+/).filter(Boolean), ...e.points, ...e.decisions, ...e.actions.map((a: any) => a.text), ...e.questions];
const ENDS = /[.!?…]["'”’)\]]*$/u;

// Lời thoại theo issue: 19 đoạn whisper.cpp (small-q5_1) của một người nói, đoạn 3–4 và 12–13 bị cắt giữa câu
const EN: Line[] = [
  ['s1', 'Good morning everyone, let us get started.', 0, 2.4],
  ['s1', 'First item is the mobile app release plan.', 2.4, 5.92],
  ['s1', 'The mobile release is late by one week because the login', 5.92, 8.77],
  ['s1', 'screen still crashes on older phones.', 8.77, 11.2],
  ['s1', 'We decided to move the release date to Friday the 20th.', 11.2, 14],
  ['s1', 'Marketing needs the new screenshots before Wednesday.', 14, 17.1],
  ['s1', 'Linda will send the updated designs to the team tomorrow.', 17.1, 19.5],
  ['s1', 'Omar will fix the login crash before the release.', 19.5, 22],
  ['s1', 'The crash only happens on Android version ten.', 22, 24.3],
  ['s1', 'Customer support has received twelve tickets about the crash.', 24.3, 27],
  ['s1', 'Next, the cloud costs went up again this month.', 27, 30.6],
  ['s1', 'We agreed to turn off the staging cluster at night to save', 30.6, 33.6],
  ['s1', 'money.', 33.6, 35],
  ['s1', 'Okay.', 35, 36],
  ['s1', 'Right.', 36, 36.8],
  ['s1', 'Any questions?', 36.8, 37.5],
  ['s1', 'No.', 37.5, 38.2],
  ['s1', 'Thank you everyone.', 38.2, 38.6],
  ['s1', 'See you next week.', 38.6, 39],
];
const RELEASE = 'The mobile release is late by one week because the login screen still crashes on older phones.';
const STAGING = 'We agreed to turn off the staging cluster at night to save money.';
const MOVED = 'We decided to move the release date to Friday the 20th.';

describe('#234 lời thoại tiếng Anh của issue (19 đoạn, 2 đoạn cắt giữa câu)', () => {
  const e = localSummary(note(EN), 1);
  const out = outOf(e);

  it('không câu nào ở kết quả kết thúc giữa câu; không có nửa câu', () => {
    expect(out.length).toBeGreaterThan(4);
    for (const s of out) expect(s, s).toMatch(ENDS);
    for (const half of ['because the login', 'to save']) expect(out.filter(s => s.endsWith(half))).toEqual([]);
    expect(out).not.toContain('screen still crashes on older phones.');
    expect(out).not.toContain('money.');
  });

  it('câu bị cắt được ghép lại đủ; Tổng quan không nối hai nửa câu không liên quan', () => {
    expect(e.decisions).toContain(STAGING);
    expect(e.summary).not.toMatch(/because the login(?! screen)/);
    expect([e.summary, ...e.points, ...e.decisions].join('\n')).toContain(RELEASE);
  });

  it('câu quyết định không vào Việc cần làm; câu có người + động từ hành động vẫn là việc', () => {
    const acts = e.actions.map(a => a.text);
    expect(e.decisions).toContain(MOVED);
    expect(acts).not.toContain(MOVED);
    for (const d of e.decisions) expect(acts).not.toContain(d);
    expect(acts).toContain('Linda will send the updated designs to the team tomorrow.');
    expect(acts).toContain('Omar will fix the login crash before the release.');
    expect(acts).toContain('Marketing needs the new screenshots before Wednesday.');
    expect(Object.fromEntries(e.actions.map(a => [a.text, a.owner]))['Linda will send the updated designs to the team tomorrow.']).toBe('p-linda');
  });

  it('câu xã giao không vào mục nào', () => {
    for (const s of ['See you next week.', 'Thank you everyone.', 'Good morning everyone, let us get started.']) expect(out.join('\n')).not.toContain(s);
  });

  it('mốc thời gian của câu ghép là mốc của đoạn đầu', () => {
    expect(e.times!.decisions[e.decisions.indexOf(STAGING)]).toBe(30.6);
    expect(e.times!.decisions[e.decisions.indexOf(MOVED)]).toBe(11.2);
    const where = ['points', 'decisions'].find(k => (e as any)[k].includes(RELEASE));
    if (where) expect(e.times![where][(e as any)[where].indexOf(RELEASE)]).toBe(5.92);
  });

  it('Copy Markdown, Full note .md và Copy for Slack dùng cùng kết quả mới', () => {
    const n = note(EN); n.enhanced = localSummary(n, 1);
    for (const text of [summaryMarkdown(n), noteMarkdown(n).split('\n## Transcript')[0], slackText(n)]) {
      expect(text).toContain(STAGING);
      expect(text).not.toMatch(/to save\n/);
      expect(text).not.toContain('See you next week.');
      expect(text.match(new RegExp(MOVED.replace(/[.]/g, '\\.'), 'g'))).toHaveLength(1);
    }
  });
});

describe('#234 lời thoại tiếng Việt tương tự', () => {
  const VI: Line[] = [
    ['s1', 'Chào cả nhà, mình bắt đầu nhé.', 0, 2],
    ['s1', 'Bản mobile ra mắt chậm một tuần vì màn hình đăng nhập', 2, 5],
    ['s1', 'vẫn lỗi trên điện thoại đời cũ.', 5, 7.5],
    ['s1', 'Nhóm đã chốt dời ngày ra mắt sang thứ sáu tuần sau.', 7.5, 10],
    ['s1', 'Linh sẽ gửi bản thiết kế mới cho cả nhóm ngày mai.', 10, 13],
    ['s1', 'Mình thống nhất tắt cụm máy chủ thử nghiệm ban đêm để tiết kiệm', 13, 16],
    ['s1', 'chi phí.', 16, 17],
    ['s1', 'Cảm ơn mọi người đã tham gia hôm nay.', 17, 19],
    ['s1', 'Hẹn gặp lại tuần sau nhé.', 19, 20],
  ];
  const e = localSummary(note(VI), 1);
  const out = outOf(e);

  it('ghép câu bị cắt, không có nửa câu, câu xã giao không thành việc', () => {
    for (const s of out) expect(s, s).toMatch(ENDS);
    expect(e.decisions).toContain('Mình thống nhất tắt cụm máy chủ thử nghiệm ban đêm để tiết kiệm chi phí.');
    expect(e.times!.decisions[e.decisions.indexOf('Mình thống nhất tắt cụm máy chủ thử nghiệm ban đêm để tiết kiệm chi phí.')]).toBe(13);
    expect(out.join('\n')).toContain('Bản mobile ra mắt chậm một tuần vì màn hình đăng nhập vẫn lỗi trên điện thoại đời cũ.');
    for (const s of ['Hẹn gặp lại tuần sau nhé.', 'Cảm ơn mọi người đã tham gia hôm nay.', 'Chào cả nhà']) expect(out.join('\n')).not.toContain(s);
    const acts = e.actions.map(a => a.text);
    expect(acts).toContain('Linh sẽ gửi bản thiết kế mới cho cả nhóm ngày mai.');
    expect(e.decisions).toContain('Nhóm đã chốt dời ngày ra mắt sang thứ sáu tuần sau.');
    expect(acts).not.toContain('Nhóm đã chốt dời ngày ra mắt sang thứ sáu tuần sau.');
  });
});

describe('#234 luật ghép đoạn: từng ô', () => {
  const A = 'The mobile release is late by one week because the login';
  const B = 'screen still crashes on older phones.';
  const JOINED = `${A} ${B}`;
  const run = (lines: Line[]) => outOf(localSummary(note(lines), 1));

  it.each<[string, Line[], boolean]>([
    ['cùng người nói, lặng 0 s', [['s1', A, 5, 8], ['s1', B, 8, 10]], true],
    ['lặng đúng 2.0 s', [['s1', A, 5, 8], ['s1', B, 10, 12]], true],
    ['lặng âm (đoạn chồng nhau)', [['s1', A, 5, 8], ['s1', B, 7.7, 10]], true],
    ['thiếu mốc kết thúc (dòng cũ 3 phần tử)', [['s1', A, 5], ['s1', B, 9]], true],
    ['người nói rỗng ở cả hai đoạn (whisper không tách người nói)', [['', A, 5, 8], ['', B, 8, 10]], true],
    ['khác người nói', [['s1', A, 5, 8], ['s2', B, 8, 10]], false],
    ['lặng 2.5 s', [['s1', A, 5, 8], ['s1', B, 10.5, 12]], false],
    ['đoạn sau thiếu mốc bắt đầu', [['s1', A, 5, 8], ['s1', B] as Line], false],
    ['đoạn trước thiếu mốc bắt đầu', [['s1', A] as Line, ['s1', B, 8, 10]], false],
  ])('%s → ghép: %s', (_, lines, joined) => {
    const out = run(lines);
    expect(out.includes(JOINED)).toBe(joined);
    // Không ghép thì nửa đầu (không có dấu kết) không vào tóm tắt, nửa sau vẫn là câu riêng
    expect(out).not.toContain(A);
    if (!joined) expect(out).toContain(B);
  });

  it('đoạn trước đã có dấu kết câu: không ghép', () => {
    const out = run([['s1', 'The login screen crashes on older phones.', 5, 8], ['s1', 'Support has twelve open tickets about it.', 8, 10]]);
    expect(out).toContain('The login screen crashes on older phones.');
    expect(out).toContain('Support has twelve open tickets about it.');
  });

  it('đoạn trước kết thúc bằng dấu câu rồi nháy đóng: không ghép', () => {
    const out = run([['s1', 'Omar said the fix is "ready for review."', 5, 8], ['s1', 'Support has twelve open tickets about it.', 8, 10]]);
    expect(out).toContain('Omar said the fix is "ready for review."');
    expect(out).toContain('Support has twelve open tickets about it.');
  });

  it('mốc của câu ghép là đoạn đầu kể cả khi đoạn sau giống câu hơn (không đoán theo từ)', () => {
    const e = localSummary(note([['s1', 'We agreed to turn off the', 30, 31], ['s1', 'staging cluster at night to save cloud money.', 31, 34]]), 1);
    expect(e.decisions).toEqual(['We agreed to turn off the staging cluster at night to save cloud money.']);
    expect(e.times!.decisions).toEqual([30]);
  });

  it('chuỗi 3 đoạn không mốc kết thúc: ghép cả ba; câu bắt đầu ở đoạn sau lấy mốc đoạn đó', () => {
    // Hai đoạn đầu đủ câu để lời thoại tính là có dấu câu (3/5 đoạn)
    const e = localSummary(note([
      ['s1', 'Cloud costs went up again this month.', 20],
      ['s1', 'Most of the increase comes from the staging cluster.', 25],
      ['s1', 'We agreed to turn off the staging', 30],
      ['s1', 'cluster at night to save', 32],
      ['s1', 'money. Linda will send the cost report by Friday.', 34],
    ]), 1);
    expect(e.decisions).toEqual([STAGING]);
    expect(e.times!.decisions).toEqual([30]);
    expect(e.actions.map(a => a.text)).toEqual(['Linda will send the cost report by Friday.']);
    expect(e.times!.actions).toEqual([34]);
  });

  it('lời thoại không có dấu câu (trình duyệt): không ghép, mỗi đoạn vẫn là một câu', () => {
    const out = run([['s1', 'the mobile release is late by one week', 5, 8], ['s1', 'the login screen still crashes on older phones', 8, 10], ['s1', 'marketing needs new screenshots for the store', 10, 12]]);
    expect(out).toContain('the mobile release is late by one week');
    expect(out).toContain('the login screen still crashes on older phones');
    expect(out.some(s => s.includes('one week the login'))).toBe(false);
  });

  it('đúng nửa số đoạn có dấu câu: coi là có dấu câu (ghép, bỏ nửa câu)', () => {
    const out = run([['s1', A, 5, 8], ['s1', B, 8, 10], ['s1', 'Support has twelve open tickets', 10, 12], ['s1', 'The fix ships with the Friday build.', 12, 14]]);
    expect(out).toContain(JOINED);
    expect(out).not.toContain('Support has twelve open tickets');
  });

  it('câu ghép trùng câu ghi chú tay: chỉ giữ một bản (bản ghi chú tay)', () => {
    const e = localSummary(note([['s1', 'We agreed to turn off the staging cluster at night to save', 30.6, 33.6], ['s1', 'money.', 33.6, 35]], { raw: `- ${STAGING}` }), 1);
    expect(e.decisions).toEqual([STAGING]);
  });
});

describe('#234 quyết định và việc cần làm tách rời', () => {
  it('quá MAX.decisions câu quyết định: câu thứ 6 không rơi vào Việc cần làm', () => {
    const lines: Line[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => ['s1', `We decided the vendor review happens on ${d} morning.`, i * 3, i * 3 + 2]);
    const e = localSummary(note(lines), 1);
    expect(e.decisions).toHaveLength(5);
    expect(e.actions).toEqual([]);
  });

  it('"will/sẽ" + từ quyết định vẫn là quyết định; "need to/cần" + từ quyết định là việc', () => {
    const e = localSummary(note([
      ['s1', 'We will go with vendor B for the backend.', 0, 2],
      ['s1', 'Mình sẽ đồng ý phương án hai cho bản mobile.', 2, 4],
      ['s1', 'We need to decide on the hosting vendor by Friday.', 4, 6],
      ['s1', 'An cần chốt danh sách đối tác ngày 15/10.', 6, 8],
    ]), 1);
    expect(e.decisions).toEqual(['We will go with vendor B for the backend.', 'Mình sẽ đồng ý phương án hai cho bản mobile.']);
    expect(e.actions.map(a => a.text)).toEqual(['We need to decide on the hosting vendor by Friday.', 'An cần chốt danh sách đối tác ngày 15/10.']);
  });
});

describe('#234 câu xã giao theo ngôn ngữ', () => {
  const SMALL = [
    'See you next week.', 'See you all on Monday.', 'Talk to you tomorrow.', 'Thanks everyone for joining today.', 'Thank you so much, have a great weekend.',
    'Hẹn gặp lại tuần sau nhé.', 'Hẹn gặp lại cả nhà thứ hai nhé.', 'Cảm ơn mọi người đã tham gia hôm nay.', 'Chúc mọi người cuối tuần vui vẻ.', 'Hôm nay đến đây thôi, cảm ơn cả nhà.',
  ];
  it.each(SMALL)('"%s" không vào mục nào', s => {
    const e = localSummary(note([['s1', 'The login screen crashes on older Android phones.', 0, 2], ['s1', s, 2, 4]]), 1);
    expect(outOf(e).join('\n')).not.toContain(s);
  });

  it.each([
    ['See you next week, Linda will send the deck.', 'p-linda'],
    ['Cảm ơn cả nhà, Omar sẽ gửi báo cáo chi phí ngày mai.', 'p-omar'],
  ])('câu xã giao kèm việc của một người: vẫn là việc ("%s")', (s, owner) => {
    const e = localSummary(note([['s1', s, 0, 2]]), 1);
    expect(e.actions.map(a => [a.text, a.owner])).toEqual([[s, owner]]);
  });
});
