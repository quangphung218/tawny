import { mem, mountApp } from './helpers/env';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanAnswer, hasWord, parseAsk, promptOf } from '../../electron/translate-text';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { kanaNames } from '../../src/data/kana';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { addTerm, keepWords, MAX_TERMS, properWords, removeTerm, termsOf, wordsFor } from '../../src/data/terms';
import { onClick } from '../../src/events/click';
import { onContentClick } from '../../src/events/content';
import { onSubmit } from '../../src/events/forms';
import { render } from '../../src/router';
import { Translator } from '../../src/transcript/translate';
import { needsTranslation } from '../../src/transcript/translated';

/* #287 mục 4: Tên và thuật ngữ, từ danh sách của ghi chú tới đề bài và câu trả lời của model (electron/translate-text.ts) */
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
const click = (el: Element | null) => { expect(el).not.toBeNull(); const e = { target: el, preventDefault() {} } as any; onClick(e); onContentClick(e); };
let n: any;
beforeEach(() => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.uiLang = 'en'; state.settings.name = ''; state.notes = []; Object.assign(rec, { active: false, noteId: null }); Object.assign(ui, { chatOpen: false, noteTab: 'mine', tBar: null, tEdit: null, tFind: null }); recCfg().vocab = '';
  (window as any).tawny = { platform: 'darwin', translate: { start: async () => false, line: async () => null, abort() {}, stop() {} } };
  n = blankNote('Contour weekly'); Object.assign(n, { attendees: ['me', 'Trần Minh Đức', 'Helen Park', 'spk2'], raw: 'Hỏi Kenji về GraphQL. Báo giá gửi cho Lan', transcript: [['spk2', 'Lan is here.', 0, 1]] }); state.notes.push(n); history.replaceState(null, '', '#/note/' + n.id); render();
});

describe('danh sách', () => {
  it('tự lấy từ người dự, tiêu đề và Ghi chú của tôi; đổi ghi chú thì danh sách đổi theo; không có nhãn người nói', () => {
    expect(termsOf(n)).toEqual(['Trần Minh Đức', 'Helen Park', 'Contour', 'Kenji', 'GraphQL', 'Lan']); n.raw = 'Gặp Mai Phương'; expect(termsOf(n)).toEqual(['Trần Minh Đức', 'Helen Park', 'Contour', 'Mai Phương']);
  });
  it('thêm: đứng đầu, không trùng, bỏ khoảng trắng thừa; bỏ một từ tự lấy thì từ đó không quay lại; thêm lại được', () => {
    expect(addTerm(n, '  Kubernetes ')).toBe(true); expect(termsOf(n)[0]).toBe('Kubernetes'); expect(addTerm(n, 'kubernetes')).toBe(false); expect(addTerm(n, '  ')).toBe(false);
    removeTerm(n, 'Contour'); removeTerm(n, 'Kubernetes'); expect(termsOf(n)).toEqual(['Trần Minh Đức', 'Helen Park', 'Kenji', 'GraphQL', 'Lan']); n.title = 'Contour retro'; expect(termsOf(n)).not.toContain('Contour'); expect(addTerm(n, 'Contour')).toBe(true); expect(termsOf(n)[0]).toBe('Contour');
  });
  it.each([['Recording 21:54 Dec 28', []], ['Ghi âm 09:05 28/12', []], ['Recording 21:54 Dec 28 Contour', ['Contour']], ['Uploaded file', []]])('tiêu đề app tự đặt %j: không thành tên', (title, want) => { Object.assign(n, { title, attendees: ['me'], raw: '' }); expect(termsOf(n)).toEqual(want); });
  it('danh sách có giới hạn, từ người dùng thêm luôn được giữ', () => { n.raw = Array.from({ length: 100 }, (_, i) => `x Name${i}`).join('. '); addTerm(n, 'Mine'); expect(termsOf(n)).toHaveLength(MAX_TERMS); expect(termsOf(n)[0]).toBe('Mine'); });
  it.each([['Họp kế hoạch tuần', []], ['Họp nhóm Contour', ['Contour']], ['Weekly sync with Lan Anh', ['Lan Anh']], ['Review Q3 budget', []], ['Demo GPT-5 và API', ['GPT-5', 'API']]])('tiêu đề %j → %j', (s, want) => { expect(properWords(s, true)).toEqual(want); });
  it.each([['Gửi báo giá trước thứ sáu.', []], ['Nhờ Tuấn xem lại. Sau đó họp.', ['Tuấn']], ['- Hỏi Mai Phương', ['Mai Phương']]])('ghi chú %j → %j', (s, want) => { expect(properWords(s)).toEqual(want); });
  it('gửi kèm câu: cả họ tên và từng phần của tên, và Từ điển riêng; chỉ từ có trong câu', () => {
    recCfg().vocab = 'Tawny'; const all = keepWords(n); expect(wordsFor('Đức will show Tawny to Helen.', all).names.sort()).toEqual(['Helen', 'Tawny', 'Đức']); expect(wordsFor('Hello there.', all)).toEqual({ names: [] });
  });
  it.each([['Phương án này ổn.', 'Phương', []], ['Phương sẽ gửi.', 'Phương', ['Phương']], ['Mai gặp nhau nhé.', 'Mai', []], ['Mai sẽ gặp khách.', 'Mai', ['Mai']], ['Ta hỏi Phương. Phương án này ổn.', 'Phương', ['Phương']]])('%j có tên %s: giữ %j', (s, name, want) => { expect(wordsFor(s, [name]).names).toEqual(want); });
});

describe('tên viết bằng katakana', () => {
  it.each([['来週、ランさんに見積もりを送ります。', 'Lan', 'ラン'], ['ミンさんは休みです', 'Minh', 'ミン'], ['ヘレンさん', 'Helen', 'ヘレン'], ['トゥアンさん', 'Tuấn', 'トゥアン'], ['グエンさん', 'Nguyễn', 'グエン'], ['明日ミンドゥックさんと', 'Trần Minh Đức', 'ミンドゥック', 'Minh Đức'], ['ドゥックさん', 'Đức', 'ドゥック']])('%s có %s', (s: string, name: string, from: string, as?: string) => { expect(kanaNames(s, [name, 'Contour']).map(x => x.slice(0, 2))).toEqual([[from, as || name]]); });
  it.each(['プランを確認します', 'デザインです', 'ロンドン'])('%s không có Lan', s => { expect(kanaNames(s, ['Lan'])).toEqual([]); });
  it('hai tên đọc giống nhau thì không đoán', () => { expect(kanaNames('フオンさん', ['Hương', 'Phương'])).toEqual([]); });
  it('"ランさん" thành "Lan" trong mọi bản dịch, kể cả khi model viết theo cách đọc; còn chữ Nhật thì bỏ', () => {
    const a = parseAsk({ id: 1, text: 'ランさんに送ります。', ...wordsFor('ランさんに送ります。', ['Lan']) })!; expect(promptOf(a)).toContain('ラン translates to Lan');
    for (const raw of ['Tôi gửi cho Lan.', 'Tôi gửi cho Ran.', 'Tôi gửi cho ラン.']) expect(cleanAnswer(raw, a)).toBe('Tôi gửi cho Lan.'); expect(cleanAnswer('Tôi gửi cho cô ấy.', a)).toBe(''); expect(cleanAnswer('Lan に送る', a)).toBe('');
  });
});

describe('chữ gửi và nhận khi dịch sang tiếng Anh', () => {
  it('đề bài đúng thứ tiếng; đích lạ thì là tiếng Việt', () => { expect(promptOf(parseAsk({ id: 1, text: 'Chào.', to: 'en' })!)).toContain('into English'); expect(promptOf(parseAsk({ id: 1, text: 'Hi.', to: 'fr' })!)).toContain('into Vietnamese'); });
  it.each([['Đức will send it.', 'Đức will send it.'], ['Duc will send it.', 'Đức will send it.'], ['Đức sẽ gửi nó.', ''], ['He will send it.', '']])('%j → %j', (raw, want) => { expect(cleanAnswer(raw, { text: 'Đức sẽ gửi.', names: ['Đức'], to: 'en' })).toBe(want); });
  it('câu tiếng Nhật dài vừa giới hạn; tên kề chữ Nhật vẫn là một từ', () => { expect(parseAsk({ id: 1, text: 'あ'.repeat(2000) })!.text).toHaveLength(480); expect(hasWord('Lanさんです', 'Lan')).toBe(true); expect(hasWord('Landing', 'Lan')).toBe(false); });
});

describe('dùng chung lúc ghi và sau cuộc họp', () => {
  it('dịch trực tiếp gửi tên theo danh sách đang có, kèm cách viết katakana', async () => {
    const sent: any[] = []; const tr = new Translator({ send: async (a: any) => { sent.push(a); return ''; }, abort() {}, onChange() {} } as any); addTerm(n, 'Sato'); const s = 'サトウさんとランさん';
    tr.add(['spk2', s, 0, 1] as any, [], wordsFor(s, keepWords(n))); await vi.waitFor(() => expect(sent).toHaveLength(1)); expect(sent[0].alias.map((x: any) => x[1]).sort()).toEqual(['Lan', 'Sato']);
  });
});

describe('hộp Tên và thuật ngữ', () => {
  const open = () => { click($('[data-action="t-menu"]')); const item = [...document.querySelectorAll<HTMLElement>('[data-action="terms-open"]')].at(-1)!; expect(item.textContent).toContain('6'); click(item); };
  const words = () => [...document.querySelectorAll('#terms-list li')].map(x => x.firstChild!.textContent);
  const submit = (v: string) => { const i = $<HTMLInputElement>('#term-new')!; i.value = v; onSubmit({ target: i.form!, preventDefault() {} } as any); };
  it('mở từ menu của khung lời thoại; thêm và bỏ; focus ở lại hộp; lưu vào ghi chú', () => {
    open(); expect($('#modal-title')!.textContent).toBe('Names and terms'); expect(words()).toEqual(termsOf(n)); submit('Sato'); expect(words()[0]).toBe('Sato'); expect(document.activeElement!.id).toBe('term-new'); expect($<HTMLInputElement>('#term-new')!.value).toBe('');
    click($('#terms-list button[data-value="Contour"]')); expect(words()).not.toContain('Contour'); expect(document.activeElement!.closest('#terms-list')).not.toBeNull(); expect(JSON.parse(mem.get('tawny-v1')!).notes[0].terms).toEqual({ add: ['Sato'], del: ['Contour'] });
  });
  it('chữ có ký tự HTML hiện đúng như đã gõ', () => { open(); submit('<b>x</b>'); expect(words()[0]).toBe('<b>x</b>'); expect($('#terms-list b')).toBeNull(); });
  it('thêm tên mà bản dịch cũ viết sai: chỉ dòng đó được dịch lại', () => {
    n.transcript = [['spk2', 'Sato is here.', 0, 1, null, { s: 'Sato is here.', t: 'Xa-tô ở đây.' }], ['spk2', 'Hi.', 2, 3, null, { s: 'Hi.', t: 'Chào.' }], ['spk2', 'Ask Sato.', 4, 5, null, { s: 'Ask Sato.', t: 'Hỏi Sato.' }]]; open(); submit('Sato');
    expect(n.transcript.map((l: any) => needsTranslation(l))).toEqual([true, false, false]); expect(n.transcript[0][5].t).toBe('Xa-tô ở đây.');
  });
  it('danh sách chỉ có ở hộp này: không vẽ ra màn ghi chú', () => { expect($('#terms-list')).toBeNull(); expect($('#view')!.innerHTML).not.toContain('GraphQL</'); });
});
