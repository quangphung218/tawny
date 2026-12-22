import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Hỏi nhiều cuộc họp (#64): xếp hạng, gói ngữ cảnh vừa ngân sách, phạm vi theo màn, trích dẫn thành link.
   Ollama giả bằng fetch (helpers/llm.ts); llm.calls là body JSON của từng request /api/chat. */
const llm = { calls: [] as any[], answer: 'The launch moves to March [1].' };
import { askBudget, askKeywords, citedIndexes, packContext, rankNotes } from '../../src/ai/ask';
import { numCtxFor, PROMPT_CHARS_MAX } from '../../src/ai/llm';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import type { Note } from '../../src/data/types';
import { onClick } from '../../src/events/click';
import { render } from '../../src/router';
import { looksLikeQuestion, sendAsk } from '../../src/screens/ask';
import { closePalette, openPalette, pal, paletteItems, runPalette } from '../../src/overlays/palette';
import { ollamaStream } from './helpers/llm';

const $ = (s: string) => document.querySelector<HTMLElement>(s);
function open(hash: string) { history.replaceState(null, '', hash); render(); }
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
const TODAY = '2026-10-02';

function note(id: string, over: Partial<Note> = {}): Note {
  return { id, title: id, date: TODAY, start: '09:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...over } as Note;
}
/** Ghi chú dài: lời thoại n dòng, mỗi dòng ~80 ký tự */
const longNote = (id: string, date: string, lines = 400) => note(id, { date, transcript: Array.from({ length: lines }, (_, i) => ['me', `Line ${i} about budget planning and the quarterly roadmap for the team.`, i * 5]) as any });

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes = makeNotes();
  Object.assign(aiCfg().llm, { provider: 'ollama', model: 'qwen2.5:7b' });
  Object.assign(rec, { active: false, noteId: null });
  Object.assign(ui, { current: null, scroll: {}, searchQuery: '', notesFilter: 'all', notesFolder: 'all', notesTag: '' });
  llm.calls.length = 0; llm.answer = 'The launch moves to March [1].';
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u: any, init: any) => { llm.calls.push(JSON.parse(String(init?.body || '{}'))); return ollamaStream(llm.answer); });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });
// jsdom không có scrollIntoView (bảng ⌘K cuộn tới hàng đang chọn)
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || function () {};

describe('askKeywords', () => {
  it('bỏ dấu câu và từ phổ biến (en, vi), giữ chữ có dấu, không trùng', () => {
    expect(askKeywords('What did we decide about the launch date? Launch!')).toEqual(['decide', 'launch', 'date']);
    expect(askKeywords('Tuần này đã chốt gì về ngày ra mắt?')).toEqual(['tuần', 'chốt', 'ngày', 'mắt']);
  });
});

describe('rankNotes', () => {
  it('ghi chú khớp từ khoá đứng trước ghi chú mới hơn mà không khớp; tên cuộc họp nặng hơn lời thoại', () => {
    const notes = [
      note('new', { date: TODAY, raw: 'nothing relevant' }),
      note('body', { date: '2026-09-01', raw: 'we talked about pricing' }),
      note('title', { date: '2026-09-01', title: 'Pricing review' }),
    ];
    expect(rankNotes(notes, 'pricing', TODAY).map(r => r.note.id)).toEqual(['title', 'body', 'new']);
  });
  it('không có từ khoá nào: xếp theo ngày, mới trước', () => {
    const notes = [note('old', { date: '2026-08-01' }), note('mid', { date: '2026-09-20' }), note('new', { date: TODAY })];
    expect(rankNotes(notes, 'what did I miss?', TODAY).map(r => r.note.id)).toEqual(['new', 'mid', 'old']);
  });
});

/* #308: câu hỏi gõ không dấu tìm ra cùng cuộc họp như câu có dấu. Chữ đã gập trùng nhau nhiều ("giá", "gia đình", "già"), nên các
   ghi chú khác trong ca dưới có sẵn các chữ dễ nhầm. */
describe('câu hỏi không dấu (#308)', () => {
  const NOISE = 'Thời gian giao hàng, gia đình tham gia, bảo hành, bảo đảm tiến độ quốc gia. ';
  const recent = () => Array.from({ length: 40 }, (_, i) => note('r' + i, {
    title: `Họp giao ban ${i}`, date: `2026-09-${String((i % 18) + 12).padStart(2, '0')}`, raw: NOISE.repeat(6),
    transcript: Array.from({ length: 60 }, (_, k) => ['me', `${NOISE}(${k})`, k * 5]) as any,
  }));
  const quote = () => note('quote', { title: 'Báo giá Takara', date: '2026-09-10', raw: 'Khách chốt 500 triệu.' });

  it('từ khoá: bỏ cả từ phổ biến gõ không dấu; tên viết hoa giữa câu ("Minh") không bị coi là "mình"', () => {
    expect(askKeywords('tuan nay da chot gi ve ngay ra mat?')).toEqual(['tuan', 'chot', 'ngay', 'mat']);
    expect(askKeywords('minh da hop voi Minh')).toEqual(['hop', 'minh']);
    expect(askKeywords('BAO GIA CUA MINH')).toEqual(['bao', 'gia']);
    // Từ mơ hồ ("chi": chị/chi, "ban": bạn/bán) không tính một mình; "bao nhiêu" bị bỏ cả cụm, "bao" riêng thì không
    expect(askKeywords('chi phi ban hang la bao nhieu')).toEqual(['phi', 'hang']);
    expect(askKeywords('Bao giờ có báo giá, bao  nhiêu?')).toEqual(['bao', 'giờ', 'báo', 'giá']);
    // Câu có dấu: chỉ bỏ từ phổ biến đúng dấu ("bán" không phải "bạn")
    expect(askKeywords('Minh bán được gì')).toEqual(['minh', 'bán']);
    expect(askKeywords('What did we decide about the launch date?')).toEqual(['decide', 'launch', 'date']);
  });

  it.each(['báo giá là bao nhiêu?', 'bao gia la bao nhieu?', 'BAO GIA LA BAO NHIEU', 'bao gia cho anh Đức la bao nhieu?', 'bao gia đợt này la bao nhieu?', 'gia Takara la bao nhieu?', 'báo giá là bao nhiêu?'.normalize('NFD')])('"%s": Báo giá Takara đứng đầu và nằm trong ngữ cảnh', q => {
    const ranked = rankNotes([...recent(), quote()], q, TODAY);
    expect(ranked[0].note.id).toBe('quote');
    const packed = packContext(ranked, q, 16000, 'vi');
    expect(packed.searched).toBeLessThan(41);
    expect(packed.used[0].id).toBe('quote');
    expect(packed.ctx).toContain('Báo giá Takara');
  });

  it('câu hỏi có dấu: khớp đúng dấu trước, rồi khớp chỉ sau khi gập, rồi không khớp; ngày không đảo được thứ tự này', () => {
    const notes = [
      note('none', { date: TODAY, raw: 'Thời gian giao hàng' }),
      note('loose', { date: TODAY, title: 'bao gia bao gia', raw: 'bao gia '.repeat(200) }),
      note('exact', { date: '2025-01-01', raw: 'gửi báo giá cho khách' }),
    ];
    expect(rankNotes(notes, 'báo giá', TODAY).map(r => r.note.id)).toEqual(['exact', 'loose', 'none']);
    // Khớp sau khi gập tính theo nguyên từ: "gian", "giao" không phải "giá"
    expect(rankNotes([notes[0]], 'báo giá', TODAY)[0].hits).toBe(0);
  });

  it('câu có dấu một phần: "la" (là) không khớp chữ trong "plan", "launch" của 40 ghi chú mới', () => {
    const recent = Array.from({ length: 40 }, (_, i) => note('p' + i, { title: `Launch plan ${i}`, raw: 'plan launch '.repeat(30) }));
    for (const q of ['bao gia cho anh Đức la bao nhieu?', 'bao gia cho anh Duc la bao nhieu?', 'bao gia đợt này la bao nhieu?']) expect(rankNotes([...recent, quote()], q, TODAY)[0].note.id, q).toBe('quote');
  });

  it('"bao nhiêu" lặp trong mọi cuộc họp không đẩy ghi chú báo giá xuống', () => {
    const recent = Array.from({ length: 40 }, (_, i) => note('m' + i, { raw: 'Có bao nhiêu người tham dự? '.repeat(5) }));
    for (const q of ['báo giá là bao nhiêu?', 'bao gia la bao nhieu?']) expect(rankNotes([...recent, quote()], q, TODAY)[0].note.id, q).toBe('quote');
  });

  it('từ mơ hồ vẫn ghép cặp: "chi phi", "ban hang" tìm ra "chi phí", "bán hàng"; câu có dấu: tên không dấu "Minh" không khớp "mình"', () => {
    const notes = [note('noise', { raw: 'Hàng hoá phí phạm. '.repeat(30) }), note('cost', { date: '2026-08-01', raw: 'Chi phí vận hành' }), note('sales', { date: '2026-08-01', raw: 'Kế hoạch bán hàng' })];
    expect(rankNotes(notes, 'chi phi', TODAY)[0].note.id).toBe('cost');
    expect(rankNotes(notes, 'ban hang', TODAY)[0].note.id).toBe('sales');
    const who = [note('self', { raw: 'mình nghĩ, mình noi '.repeat(50) }), note('minh', { date: '2026-08-01', raw: 'Minh trình bày' })];
    expect(rankNotes(who, 'Minh nói gì về tiến độ?', TODAY)[0].note.id).toBe('minh');
  });

  it('nội dung dạng NFD vẫn khớp; đ/Đ gập thành d', () => {
    const notes = [note('new', { raw: 'x' }), note('nfd', { date: '2026-08-01', title: 'Đặt hàng đợt hai'.normalize('NFD') })];
    for (const q of ['dat hang', 'đặt hàng']) expect(rankNotes(notes, q, TODAY)[0].note.id, q).toBe('nfd');
  });

  it('đoạn trích là chữ gốc có dấu; dòng "báo giá" ở cuối cuộc họp vào trước các dòng chỉ khớp một từ', () => {
    const lines = [...Array.from({ length: 200 }, (_, k) => ['me', `Gia đình tham gia ${k}`, k]), ['me', 'Đổi chủ đề', 200], ['me', 'Báo giá đợt này là 500 triệu đồng', 201], ['me', 'Chốt vậy nhé', 202]];
    const n = note('q', { title: 'Takara', raw: 'có', transcript: lines as any });
    const q = 'bao gia dot nay?';
    const { ctx } = packContext(rankNotes([n], q, TODAY), q, 1500, 'vi');
    expect(ctx).toContain('Đổi chủ đề\n');
    expect(ctx).toContain('Báo giá đợt này là 500 triệu đồng\n');
    expect(ctx).toContain('Chốt vậy nhé');
    expect(ctx.length).toBeLessThanOrEqual(1500);
    // Phần còn lại vẫn được lấp, theo thứ tự thời gian
    expect(ctx.indexOf('tham gia 0')).toBeGreaterThan(0);
    expect(ctx.indexOf('tham gia 0')).toBeLessThan(ctx.indexOf('Báo giá đợt này'));
  });

  it('chữ trên ảnh: câu hỏi không dấu cũng lấy đúng ảnh', () => {
    const n = note('s', { title: 'Demo', raw: 'có', shots: [{ id: 'a', t: 5, text: 'Lịch nghỉ' }, { id: 'b', t: 9, text: 'Báo giá: 500 triệu' }] as any });
    const { ctx } = packContext(rankNotes([n], 'bao gia', TODAY), 'bao gia', 4000, 'vi');
    expect(ctx).toContain('| Báo giá: 500 triệu');
    expect(ctx).not.toContain('Lịch nghỉ');
  });
});

describe('packContext', () => {
  const many = () => Array.from({ length: 40 }, (_, i) => longNote('n' + i, `2026-09-${String((i % 28) + 1).padStart(2, '0')}`));
  it('không bao giờ vượt ngân sách, với mọi cỡ ngân sách', () => {
    const ranked = rankNotes(many(), 'budget roadmap', TODAY);
    for (const budget of [0, 200, 1000, 5000, 16000, PROMPT_CHARS_MAX]) {
      const p = packContext(ranked, 'budget roadmap', budget, 'en');
      expect(p.ctx.length).toBeLessThanOrEqual(budget);
      expect(p.total).toBe(40);
      expect(p.searched).toBe(p.used.length);
    }
  });
  it('ngân sách nhỏ: bỏ bớt cuộc họp và báo số đã tìm; khối đánh số [1]… theo thứ hạng', () => {
    const ranked = rankNotes(many(), 'budget', TODAY);
    const p = packContext(ranked, 'budget', 4000, 'en');
    expect(p.searched).toBeGreaterThan(0);
    expect(p.searched).toBeLessThan(p.total);
    expect(p.ctx.startsWith(`[1] ${ranked[0].note.title}`)).toBe(true);
    expect(p.used.map(n => n.id)).toEqual(ranked.slice(0, p.searched).map(r => r.note.id));
  });
  it('tóm tắt trước, lời thoại sau: lời thoại dài của cuộc họp đầu không chiếm chỗ tóm tắt của cuộc họp sau', () => {
    const sum = (s: string) => ({ summary: s, points: [], decisions: [], actions: [], questions: [] });
    const a = note('a', { title: 'Launch sync', enhanced: sum('Launch moves to March.'), transcript: Array.from({ length: 300 }, (_, i) => ['me', `the launch date talk ${i} with many words to fill space`, i]) as any });
    const b = note('b', { title: 'Launch retro', date: '2026-09-20', enhanced: sum('Retro said launch went well.') });
    const p = packContext(rankNotes([a, b], 'launch', TODAY), 'launch', 1500, 'en');
    expect(p.ctx).toContain('Launch moves to March.');
    expect(p.ctx).toContain('Retro said launch went well.');
    expect(p.ctx).toContain('Transcript excerpts:\n[00:00] ');
    expect(p.ctx.indexOf('Retro said')).toBeGreaterThan(p.ctx.indexOf('Transcript excerpts'));
    expect(p.ctx.length).toBeLessThanOrEqual(1500);
  });
  it('lượt 2 (lời thoại của ghi chú đã tóm tắt) cũng không vượt ngân sách, kể cả khi nhiều ghi chú cùng có đoạn khớp', () => {
    const sum = (s: string) => ({ summary: s, points: [], decisions: [], actions: [], questions: [] });
    const notes = Array.from({ length: 8 }, (_, k) => note('s' + k, {
      title: `Launch sync ${k}`, date: `2026-09-${String(k + 1).padStart(2, '0')}`, enhanced: sum(`Summary ${k}: launch plan.`),
      transcript: Array.from({ length: 200 }, (_, i) => ['me', `launch item ${i} of meeting ${k}, with words to fill the line`, i]) as any,
    }));
    const ranked = rankNotes(notes, 'launch', TODAY);
    for (const budget of [1500, 3000, 8000, 14000, 30000]) {
      const p = packContext(ranked, 'launch', budget, 'en');
      expect(p.ctx.length, `budget ${budget}`).toBeLessThanOrEqual(budget);
      // Lượt 2 thật sự chạy: có đoạn lời thoại; ngân sách hơn một cuộc họp (NOTE_MAX 6000) thì nhiều ghi chú cùng có
      const excerpts = p.ctx.split('Transcript excerpts:').length - 1;
      expect(excerpts, `budget ${budget}`).toBeGreaterThanOrEqual(budget > 6000 ? 2 : 1);
    }
  });
  it('gói với ngân sách askBudget thì Ollama nhận được (numCtxFor > 0), kể cả có lịch sử dài', () => {
    const sys = 'x'.repeat(400); const hist = Array.from({ length: 6 }, () => ({ role: 'user', content: 'y'.repeat(900) })); const q = 'budget roadmap?';
    const budget = askBudget(true, sys.length + hist.reduce((s, m) => s + m.content.length, 0) + q.length, hist.length + 2);
    const p = packContext(rankNotes(many(), q, TODAY), q, budget, 'en');
    expect(p.searched).toBeLessThan(40);
    expect(numCtxFor([{ role: 'system', content: `${sys}\n\n${p.ctx}` }, ...hist, { role: 'user', content: q }])).toBeGreaterThan(0);
    // API tương thích OpenAI trên máy: giữ 16 000 ký tự như Hỏi đáp trong ghi chú
    expect(askBudget(false, 0, 0)).toBeLessThanOrEqual(16000);
  });
});

describe('citedIndexes', () => {
  it('nhận [k] và [k, m], bỏ số ngoài khoảng, không trùng', () => {
    expect(citedIndexes('A [2]. B [1, 3]. C [2] [9]', 3)).toEqual([2, 1, 3]);
  });
});

describe('Khung hỏi ở màn', () => {
  it('màn Hỏi Tawny (#/ask) có khung hỏi trên mọi ghi chú, Trang chủ không còn khung; màn Ghi chú chỉ có khi lọc thư mục hay nhãn', () => {
    open('#/home');
    expect($('#ask-box')).toBeNull();
    open('#/ask');
    expect($('#ask-box')!.dataset.scope).toBe('home');
    // #236: tiêu đề màn ở .screen-head như các màn khác, không nằm trong khung hỏi
    expect($('.ask-screen > .screen-head h1#ask-title')!.textContent).toBe('Ask Tawny');
    expect($('#ask-box h1')).toBeNull();
    expect(document.title).toBe('Ask Tawny · Tawny');
    expect($('#ask-scope')!.textContent).toBe(`Searches your ${state.notes.length} meetings`);
    open('#/notes');
    expect($('#ask-box')).toBeNull();
    ui.notesFolder = 'san-pham'; render();
    const inFolder = state.notes.filter(n => n.folder === 'san-pham').length;
    expect($('#ask-scope')!.textContent).toContain(`${inFolder} meetings`);
    // Thư mục + nhãn: đúng các ghi chú đang hiện
    ui.notesTag = 'standup'; render();
    expect($('#ask-box')!.dataset.scope).toBe('notes:san-pham|standup');
    expect($('#ask-scope')!.textContent).toContain('#standup · 1 meeting');
    ui.notesFolder = 'all'; render();
    expect($('#ask-box')!.dataset.scope).toBe('notes:|standup');
  });

  it('hỏi từ thư mục: model chỉ nhận ghi chú của thư mục; câu trả lời có link tới cuộc họp nguồn; lịch sử không vào ghi chú nào', async () => {
    open('#/notes'); ui.notesFolder = 'khach-hang'; render();
    sendAsk('notes', 'What did the customer ask for?');
    await flush();
    const sys = String(llm.calls[0].messages[0].content);
    const inFolder = state.notes.filter(n => n.folder === 'khach-hang');
    const hasContent = (n: Note) => !!(n.enhanced || n.raw.trim() || n.transcript.length);
    expect(inFolder.filter(hasContent).length).toBeGreaterThan(0);
    // Mọi ghi chú có nội dung của thư mục được gửi; không ghi chú nào ngoài thư mục
    for (const n of state.notes) expect(sys.includes(`] ${n.title} · `)).toBe(inFolder.includes(n) && hasContent(n));
    const link = $('#ask-log .bubble-ai a.ask-cite') as HTMLAnchorElement;
    expect(link).not.toBeNull();
    const first = (state as any).ask['notes:khach-hang|'][1].src[0];
    expect(link.getAttribute('href')).toBe(`#/note/${first.id}`);
    expect(link.textContent).toContain(first.title);
    expect(state.notes.some(n => (n.chat || []).length)).toBe(false);
  });

  it('câu trả lời không trích số nào: vẫn liệt kê cuộc họp đã dùng bằng link', async () => {
    llm.answer = 'Nothing about that.';
    open('#/ask'); sendAsk('home', 'anything?'); await flush();
    expect($('#ask-log .bubble-ai')!.textContent).toContain('Meetings used:');
    expect(document.querySelectorAll('#ask-log .bubble-ai a.ask-cite').length).toBeGreaterThan(0);
  });

  it('ghi chú nguồn đã xoá: hiện tên kèm (deleted), không còn link', async () => {
    open('#/ask'); sendAsk('home', 'standup?'); await flush();
    const src = (state as any).ask.home[1].src[0];
    state.notes = state.notes.filter(n => n.id !== src.id); render();
    expect($('#ask-log .ask-cite.is-gone')!.textContent).toContain(`${src.title}`);
    expect($('#ask-log .ask-cite.is-gone')!.textContent).toContain('(deleted)');
  });

  it('dữ liệu cũ không có state.ask (bản sao lưu trước #64) vẫn hỏi được; Xoá các câu hỏi làm trống khung', async () => {
    delete (state as any).ask;
    open('#/ask'); sendAsk('home', 'launch?'); await flush();
    expect((state as any).ask.home).toHaveLength(2);
    onClick({ target: $('[data-action="ask-clear"]'), preventDefault() {} });
    expect((state as any).ask.home).toBeUndefined();
    expect($('#ask-log')).toBeNull();
  });

  it('model Ollama chạy ở ollama.com, dữ liệu cũ còn privacy.localOnly: true: vẫn gửi câu hỏi (#275)', async () => {
    Object.assign(aiCfg().llm, { provider: 'ollama', model: 'gpt-oss:120b-cloud' }); (state.settings as any).privacy = { cloudSpeech: 'ask', persistAsked: false, localOnly: true };
    open('#/ask'); sendAsk('home', 'launch?'); await flush();
    expect(llm.calls.length).toBeGreaterThan(0);
    expect($('#ask-log')!.textContent).not.toContain('Local only');
  });
});

/* #188: ⌘K là một ô cho cả tìm và hỏi. Hàng "Hỏi Tawny: …" mở màn #/ask và gửi câu hỏi một lần. */
describe('⌘K: hàng Hỏi Tawny', () => {
  const askRow = () => pal.items.findIndex((i: any) => i.ask);
  const type = (q: string) => { pal.q = q; pal.idx = 0; pal.items = paletteItems(q); };

  it('looksLikeQuestion: dấu hỏi, từ để hỏi ở đầu (en) hay cuối (vi); tên cuộc họp thì không', () => {
    for (const q of ['Tuần này đã chốt gì?', 'tuần này đã chốt gì', 'what did we decide', 'ai làm việc này?', 'họp với khách hàng nào', 'deadline là khi nào']) expect(looksLikeQuestion(q), q).toBe(true);
    for (const q of ['', 'standup', 'Product team standup', 'họp với Thai', 'AI models', 'gì']) expect(looksLikeQuestion(q), q).toBe(false);
  });

  it('gõ câu hỏi: "Hỏi Tawny" là hàng đầu; gõ tên ghi chú: hàng này đứng cuối, Enter vẫn mở ghi chú khớp', () => {
    type('Tuần này đã chốt gì?');
    expect(askRow()).toBe(0);
    expect(pal.items[0].title).toBe('Ask Tawny: Tuần này đã chốt gì?');
    expect(pal.items[0].group).toBe('Ask');
    type('standup');
    expect(pal.items[0].group).toBe('Notes');
    expect(askRow()).toBe(pal.items.length - 1);
    type('');
    expect(askRow()).toBe(-1);
  });

  it('không có ghi chú nào: không có hàng Hỏi', () => {
    state.notes = [];
    type('Tuần này đã chốt gì?');
    expect(askRow()).toBe(-1);
  });

  it('Enter ở hàng Hỏi: đóng bảng, mở #/ask, gửi đúng một lần, câu trả lời có link trích dẫn', async () => {
    open('#/home');
    openPalette(); type('Tuần này đã chốt gì?');
    runPalette(0);
    expect($('#palette-root')!.innerHTML).toBe('');
    expect(location.hash).toBe('#/ask');
    render(); // hashchange trong jsdom: router vẽ màn như khi đổi địa chỉ
    await flush();
    expect(llm.calls).toHaveLength(1);
    expect((state as any).ask.home[0]).toEqual({ role: 'me', text: 'Tuần này đã chốt gì?' });
    expect($('#ask-log .bubble-ai a.ask-cite')).not.toBeNull();
    // Vẽ lại màn không gửi lại
    render(); await flush();
    expect(llm.calls).toHaveLength(1);
  });

  it('đang ở #/ask: hỏi tiếp từ ⌘K vẫn gửi (không đổi địa chỉ)', async () => {
    open('#/ask');
    openPalette(); type('what about pricing?'); runPalette(0); await flush();
    expect(llm.calls).toHaveLength(1);
    expect((state as any).ask.home[0].text).toBe('what about pricing?');
  });

  it('chưa chọn model: mở hộp chọn AI, câu hỏi nằm lại trong ô hỏi, không gửi', async () => {
    Object.assign(aiCfg().llm, { model: '' });
    open('#/home');
    openPalette(); type('Tuần này đã chốt gì?'); runPalette(0); render(); await flush();
    expect(llm.calls).toHaveLength(0);
    expect($('#modal-root .modal')).not.toBeNull();
    expect(($('#ask-input') as HTMLInputElement).value).toBe('Tuần này đã chốt gì?');
    expect((state as any).ask?.home || []).toHaveLength(0);
  });

  it('đang trả lời câu trước: câu mới nằm lại trong ô hỏi, không gửi thêm', async () => {
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u: any, init: any) => { llm.calls.push(JSON.parse(String(init?.body || '{}'))); await gate; return ollamaStream(llm.answer); });
    open('#/ask'); sendAsk('home', 'first?');
    openPalette(); type('second question?'); runPalette(0);
    expect(($('#ask-input') as HTMLInputElement).value).toBe('second question?');
    release(); await flush();
    expect(llm.calls).toHaveLength(1);
    expect((state as any).ask.home.filter((m: any) => m.role === 'me').map((m: any) => m.text)).toEqual(['first?']);
    closePalette();
  });
});
