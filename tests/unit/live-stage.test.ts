import { mem, mountApp, toasts } from './helpers/env';
import { setNotesUnsaved } from '../../src/data/unsaved';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { comp } from '../../src/detect/companion';
import { STAY_MS } from '../../src/detect/voices';
import { onClick } from '../../src/events/click';
import { onShortcutKey } from '../../src/events/keys';
import { media } from '../../src/recording/capture';
import { appendLine, dropLine, newLines } from '../../src/recording/live';
import { noteVoice } from '../../src/recording/line-voice';
import { enterReading, leaveReading, notesWidth, onStageKey, stage, stageStart } from '../../src/recording/live-stage';
import { render } from '../../src/router';
import { openFindBar } from '../../src/transcript/edit';

/* #329: màn đang ghi, phần không cần layout. Layout, cuộn và chuyển động: tests/e2e/recording/live-screen.spec.ts */
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {}; // jsdom chưa có
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
const big = () => $('.rl-say')!.textContent;
const above = () => [...document.querySelectorAll('#transcript-list .t-line:not(.is-now) .t-text')].map(x => x.textContent);
const click = (sel: string) => { const b = $(sel); expect(b, sel).not.toBeNull(); onClick({ target: b, preventDefault() {} } as any); };
let n: any;
const say = (who: string, text: string, at: number) => { const l: any = [who, text, at, at + 1]; appendLine(n, l); return l; };
const press = (key: string, target: Element = document.body) => { const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }); Object.defineProperty(e, 'target', { value: target }); onStageKey(e); if (!e.defaultPrevented) onShortcutKey(e as any); };

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-10-02T13:45:00') }); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.uiLang = 'en';
  n = blankNote('Họp nhóm'); n.tsource = 'browser'; state.notes.unshift(n); history.replaceState(null, '', '#/note/' + n.id);
  Object.assign(ui, { current: null, scroll: {}, chatOpen: false, noteTab: 'mine', tBar: null, tEdit: null });
  Object.assign(rec, { active: true, noteId: n.id, paused: false, mode: 'real', seconds: 30, other: 'on', otherWarn: false, micWarn: '' });
  newLines(n); stageStart(n.id); render();
});
afterEach(() => { Object.assign(rec, { active: false, noteId: null, paused: false, mode: null, other: '' }); media.live = null; render(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('câu lớn', () => {
  it('chưa có câu: Đang nghe; câu đầu hiện ngay; vùng lớn không trống lúc nào', () => {
    expect(big()).toBe('Listening…'); say('me', 'Một.', 1); expect(big()).toBe('Một.'); expect(above()).toEqual([]);
  });
  it('mỗi câu đứng đủ 1,5 giây; nhiều câu cùng chờ thì hiện câu mới nhất, câu bỏ qua sang phần các câu trước theo giờ nói', () => {
    say('me', 'Một.', 1); vi.advanceTimersByTime(500); say('spk2', 'Hai.', 3); say('me', 'Ba.', 5);
    expect(big()).toBe('Một.'); expect(above()).toEqual([]);
    vi.advanceTimersByTime(STAY_MS - 501); expect(big()).toBe('Một.');
    vi.advanceTimersByTime(1); expect(big()).toBe('Ba.'); expect(above()).toEqual(['Một.', 'Hai.']);
  });
  it('câu chép xong sau mà nói trước: vào giữa phần các câu trước, câu lớn giữ nguyên', () => {
    say('me', 'Một.', 1); vi.advanceTimersByTime(STAY_MS); say('me', 'Ba.', 6); vi.advanceTimersByTime(STAY_MS);
    say('spk2', 'Hai.', 3); vi.advanceTimersByTime(STAY_MS); expect(big()).toBe('Ba.'); expect(above()).toEqual(['Một.', 'Hai.']);
  });
  it('gỡ đúng câu đang lớn: hiện ngay câu trước nó; gỡ câu duy nhất: về Đang nghe', () => {
    const a = say('spk2', 'Câu gốc.', 1); vi.advanceTimersByTime(STAY_MS); const b = say('me', 'Lặp.', 2); expect(big()).toBe('Lặp.');
    dropLine(n, b); expect(big()).toBe('Câu gốc.'); expect(above()).toEqual([]);
    dropLine(n, a); expect(big()).toBe('Listening…'); expect($('.editor.rl')!.classList.contains('has-said')).toBe(false);
  });
  it('sửa chữ câu đang lớn: chữ lớn theo chữ mới; vẽ lại cả màn giữ câu lớn', () => {
    const a = say('me', 'Sai.', 1); a[1] = 'Đúng.'; render(); expect(big()).toBe('Đúng.'); render(); expect(big()).toBe('Đúng.');
  });
  it('lời thoại có từ trước không lên vùng lớn', () => {
    n.transcript = [['me', 'Bản ghi cũ.', 0]]; newLines(n); render(); expect(big()).toBe('Listening…'); expect(above()).toEqual(['Bản ghi cũ.']);
  });
  it.each([['chép trực tiếp', 'browser', false, 'Listening…'], ['chép sau khi dừng', 'whisper-pending', false, 'The transcript is created right after you stop recording.'], ['tạm dừng', 'browser', true, 'Paused']])('%s, chưa có câu', (_n, src, paused, text) => {
    n.tsource = src; rec.paused = paused as boolean; render(); expect(big()).toContain(text); expect(!!$('.rl-hint')).toBe(src === 'browser');
  });
});

describe('trạng thái có từ trước khi ghi', () => {
  it('Hỏi đáp đang mở: vẫn nhận câu mới; phím C, menu đều không mở Hỏi đáp khi đang ghi ghi chú này', () => {
    ui.chatOpen = true; render(); say('me', 'Một.', 1); expect(big()).toBe('Một.');
    ui.chatOpen = false; press('c'); expect(ui.chatOpen).toBe(false); expect(toasts().join()).toContain('after you stop recording');
    vi.advanceTimersByTime(STAY_MS); say('me', 'Hai.', 3); expect(big()).toBe('Hai.');
  });
  it('đang ở tab khác: ô ghi chú vẫn có, dừng ghi vẫn ở tab Ghi chú của tôi', () => {
    ui.noteTab = 'analysis'; stageStart(n.id); render(); expect($('#notes-area')).not.toBeNull();
    rec.active = false; render(); expect($('#notes-area')).not.toBeNull(); expect($('.rl')).toBeNull(); expect($('.rec-toolbar')).toBeNull();
  });
  it('đang sửa bản tóm tắt mà bắt đầu ghi: rời ô trước khi vẽ lại, sau đó con trỏ ở cuối ô ghi chú', () => {
    rec.active = false; n.raw = 'Cũ.'; n.enhanced = { summary: 'Tóm tắt.', points: [], decisions: [], actions: [], questions: [] }; ui.noteTab = 'enhanced'; render();
    const p = $('[data-enh="summary"]')!; p.tabIndex = 0; p.focus(); expect(document.activeElement).toBe(p); let left = 0; p.addEventListener('focusout', () => left++);
    stageStart(n.id); expect(left).toBe(1); rec.active = true; render();
    const a = $<HTMLTextAreaElement>('#notes-area')!; expect(document.activeElement).toBe(a); expect(a.selectionStart).toBe(3); expect(stage.typing).toBe(false);
  });
  it('đang gõ ở ghi chú này mà bắt đầu ghi ghi chú khác: ô đang gõ giữ focus', () => {
    rec.active = false; ui.chatOpen = true; render(); const i = $('#chat-input')!; i.focus(); stageStart('khac'); expect(document.activeElement).toBe(i); expect(stage.typing).toBe(false); expect(ui.chatOpen).toBe(true);
  });
  it('ghi ghi chú khác: màn ghi chú thường', () => { rec.noteId = 'khac'; render(); expect($('.rl')).toBeNull(); expect(document.documentElement.classList.contains('is-rec-live')).toBe(false); });
});

describe('nhịp đo', () => {
  it('cửa sổ chính ở trước: vẽ sóng 10 lần mỗi giây; app khác ở trước: 5 lần (#329: tối đa 6)', () => {
    const beat = vi.spyOn(stage.wave, 'beat').mockReturnValue(undefined as any); const front = comp.front;
    const perSecond = () => { vi.advanceTimersByTime(1000); beat.mockClear(); vi.advanceTimersByTime(1000); return beat.mock.calls.length; };
    comp.front = true; expect(perSecond()).toBe(10); comp.front = false; expect(perSecond()).toBe(5);
    comp.front = front; beat.mockRestore();
  });
  it('có tiếng thì báo lastVoice (tự dừng khi im lặng dựa vào số này); im thì không', () => {
    let loud = 0; media.micAnalyser = { fftSize: 256, frequencyBinCount: 128, getByteTimeDomainData: (b: Uint8Array) => b.fill(128 + loud), getFloatTimeDomainData: (b: Float32Array) => b.fill(loud / 128), getByteFrequencyData: (b: Uint8Array) => b.fill(loud) } as any;
    media.lastVoice = 0; vi.advanceTimersByTime(300); expect(media.lastVoice).toBe(0);
    loud = 90; vi.advanceTimersByTime(300); expect(media.lastVoice).toBe(Date.now()); media.micAnalyser = null as any;
  });
});

describe('bố cục', () => {
  it('ô ghi chú và ô tên giữ nguyên node và chuỗi cha khi bắt đầu và khi dừng ghi', () => {
    rec.active = false; render(); const path = (id: string) => { const out: Element[] = []; for (let e: Element | null = $(id); e && e.id !== 'view'; e = e.parentElement) out.push(e); return out; };
    const notes = path('#notes-area'); const title = path('#note-title-input');
    const same = () => [['#notes-area', notes], ['#note-title-input', title]].every(([id, was]) => { const now = path(id as string); return now.length === was!.length && now.every((e, i) => e === was![i]); });
    rec.active = true; render(); expect($('.rl')).not.toBeNull(); expect(same()).toBe(true);
    rec.active = false; render(); expect($('.rl')).toBeNull(); expect(same()).toBe(true);
  });
  // Dừng ghi ra ghi chú cuộc họp (đã có lời thoại): ⌘Z trên trình duyệt thật do tests/e2e/strip/stop-motion.spec.ts kiểm
  it('dòng "chưa lưu" (#405) hiện lúc dừng ghi: ô ghi chú vẫn giữ node và chuỗi cha, dòng nằm trên hai khung', () => {
    n.transcript = []; rec.active = false; render(); const path = () => { const out: Element[] = []; for (let e: Element | null = $('#notes-area'); e && e.id !== 'view'; e = e.parentElement) out.push(e); return out; };
    const was = path(); const same = () => { const now = path(); return now.length === was.length && now.every((e, i) => e === was[i]); };
    rec.active = true; render(); expect(same()).toBe(true); setNotesUnsaved(true); rec.active = false; render(); expect($('#note-unsaved')!.hidden).toBe(false); expect(same()).toBe(true);
    expect($('#note-unsaved')!.compareDocumentPosition($('.editor-grid')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); expect($('.editor-grid')!.contains($('#note-unsaved'))).toBe(false); setNotesUnsaved(false); expect($('#note-unsaved')!.hidden).toBe(true); expect(same()).toBe(true);
  });
  it('vẽ lại giữa bản ghi: canvas giữ cỡ (mất thuộc tính width là canvas trắng), câu lớn giữ nguyên node chữ', () => {
    say('me', 'Một.', 1); const at = ['.rl-wave', '.rl-mini'].map(q => $<HTMLCanvasElement>(q)!); at.forEach(c => { c.width = 612; }); const words = $('.rl-say')!.firstElementChild!.firstChild;
    render(); at.forEach(c => { expect(c.isConnected).toBe(true); expect(c.getAttribute('width')).toBe('612'); }); expect($('.rl-say')!.firstElementChild!.firstChild).toBe(words);
  });
  it('thanh bên còn biểu tượng, nút nào cũng có tên; thanh ghi tối đa 7 nút; cú và sóng ẩn với trình đọc màn hình', () => {
    const bad = [...document.querySelectorAll('#sidebar a, #sidebar button, .rl button, .rl a')].filter(b => !(b.getAttribute('aria-label') || b.textContent!.trim())); expect(bad).toEqual([]);
    expect(document.querySelectorAll('.rec-toolbar button:not([hidden]), .rec-toolbar select').length).toBeLessThanOrEqual(7);
    for (const s of ['.rl-wave', '.rl-mini', '.rl-owl']) expect($(s)!.getAttribute('aria-hidden')).toBe('true');
    expect($('.rl-now')!.getAttribute('aria-live')).toBe('off'); expect($('#transcript-list')!.getAttribute('role')).toBe('list');
  });
  it('bề rộng ghi chú: kẹp trong 280 và nửa cửa sổ khi vẽ, số đã lưu giữ nguyên', () => {
    state.settings.recNotesW = 9000; expect(notesWidth().now).toBe(Math.floor(innerWidth / 2)); expect(state.settings.recNotesW).toBe(9000);
    state.settings.recNotesW = 10; expect(notesWidth().now).toBe(280); state.settings.recNotesW = NaN; expect(notesWidth().now).toBe(340); delete state.settings.recNotesW; expect(notesWidth().now).toBe(340);
  });
  it('←, → trên mép đổi 24 px, có giá trị cho trình đọc màn hình, lưu lại', () => {
    const edge = () => $('[data-rl-edge]')!; press('ArrowLeft', edge()); expect(edge().getAttribute('aria-valuenow')).toBe('364'); press('ArrowRight', edge()); press('ArrowRight', edge()); expect(state.settings.recNotesW).toBe(316);
    render(); expect(edge().getAttribute('aria-valuenow')).toBe('316');
  });
});

describe('đọc lại', () => {
  beforeEach(() => { ['Một.', 'Hai.', 'Ba.'].forEach((x, i) => { say('me', x, i * 3); vi.advanceTimersByTime(STAY_MS); }); });
  it.each(['ArrowUp', 'PageUp'])('%s mở cả lời thoại, dải hiện câu đang nói; Esc và End về câu đang nói', key => {
    press(key); expect(stage.reading).toBe(true); expect($('.rl-strip')!.hidden).toBe(false); expect($('.rl-strip-text')!.textContent).toBe('Ba.');
    press('Escape'); expect(stage.reading).toBe(false); expect($('.rl-strip')!.hidden).toBe(true);
    press(key); press('End', document.activeElement!); expect(stage.reading).toBe(false); expect(document.activeElement).toBe($('#rl-now'));
  });
  it('↑, Page Up, End trong ô ghi chú không đổi gì', () => { for (const k of ['ArrowUp', 'PageUp']) press(k, $('#notes-area')!); expect(stage.reading).toBe(false); press('ArrowUp'); press('End', $('#notes-area')!); expect(stage.reading).toBe(true); });
  it('chưa có câu nào: không mở', () => { n.transcript = []; render(); press('ArrowUp'); expect(stage.reading).toBe(false); });
  it('300 câu, khổ hẹp: danh sách mở ở cuối và bám câu mới; đang đọc lại thì câu mới không dời danh sách, về thì bám cuối', () => {
    const range = () => { const d = $('#transcript-list')!.dataset; return [+(d.start || 0), +(d.end || 0)]; };
    const mm = window.matchMedia; window.matchMedia = ((q: string) => ({ ...mm(q), matches: q.includes('max-width: 1180px') })) as any; n.transcript = Array.from({ length: 300 }, (_, i) => ['me', `Câu ${i}`, i, i + 1]); newLines(n); ui.current = null; $('#view')!.innerHTML = ''; render();
    expect(range()).toEqual([100, 300]); say('me', 'Mới 1.', 400); expect(range()[1]).toBe(301);
    press('ArrowUp'); expect(stage.reading).toBe(true); const from = range()[0]; say('spk2', 'Chen giữa.', 350); expect(range()[0]).toBe(from); const was = range(); say('me', 'Mới 2.', 402); say('me', 'Mới 3.', 404); expect(range()).toEqual(was);
    press('Escape'); expect(range()[1]).toBe(304); window.matchMedia = mm;
  });
  it('hộp thoại đang mở: phím không đổi gì', () => { $('#modal-root')!.innerHTML = '<div class="modal"></div>'; press('ArrowUp'); expect(stage.reading).toBe(false); $('#modal-root')!.innerHTML = ''; });
  it('bấm dải thì về; câu mới tới lúc đang đọc thì vẫn đọc, dải theo câu mới', () => {
    enterReading(0); say('me', 'Bốn.', 12); expect(stage.reading).toBe(true); expect($('.rl-strip-text')!.textContent).toBe('Bốn.'); render(); expect(stage.reading).toBe(true); expect($('.rl-strip')!.hidden).toBe(false);
    click('[data-action="rl-back"]'); expect(stage.reading).toBe(false);
  });
  it('⌘F mở cả lời thoại', () => { openFindBar(n.id); render(); expect(stage.reading).toBe(true); });
  it('đánh dấu một câu: dấu mang giờ của câu, xếp theo giờ, bấm hai lần chỉ có một dấu; nút sao trên thanh luôn là lúc này', () => {
    n.transcript[1][2] = 739; n.marks = [{ t: 900, label: 'x' }]; rec.seconds = 1000; enterReading(0); render();
    click('.t-line[data-i="1"] [data-action="rl-mark"]'); click('.t-line[data-i="1"] [data-action="rl-mark"]');
    expect(n.marks.map((m: any) => m.t)).toEqual([739, 900]); expect($('.t-line[data-i="1"]')!.classList.contains('is-marked')).toBe(true); expect(toasts().join()).toContain('12:19');
    click('.rec-toolbar [data-action="rec-mark"]'); expect(n.marks.map((m: any) => m.t)).toEqual([739, 900, 998]);
  });
  it('dừng ghi lúc đang đọc lại: về màn ghi chú thường, lần ghi sau không mở sẵn đọc lại', () => {
    enterReading(0); rec.active = false; render(); expect($('.rl')).toBeNull(); expect(stage.reading).toBe(false); expect($('.rl-tools')).toBeNull(); leaveReading();
  });
});

describe('màu và tên của người nói (#329)', () => {
  /** Câu được chép từ một kênh của bản ghi hai kênh */
  const from = (track: 'me' | 'them', text: string, at: number) => { const l: any = [track === 'me' ? 'me' : 'spk2', text, at, at + 1]; noteVoice(l, track); appendLine(n, l); return l; };
  const now = () => [$('.editor.rl')!.dataset.voice, $('.rl-who')!.textContent, $('.rl-time')!.textContent, big()];
  const rows = () => [...document.querySelectorAll<HTMLElement>('.rl-turn:not([hidden])')].map(r => [r.dataset.voice, r.querySelector('strong')!.textContent, r.querySelector('span')!.textContent]);
  const more = () => { const m = $('.rl-more')!; return m.hidden ? '' : m.textContent; };
  const live = (turns: any[], pending = true) => { media.live = { session: { ok: true, pending, turns } } as any; };
  const T = (track: string, a: number, b = a + 2) => ({ track, from: a, to: b });

  it('màu, tên và giờ đổi cùng lúc với chữ: câu còn đang đợi đủ 1,5 giây thì chưa đổi gì', () => {
    from('me', 'Một.', 5); expect(now()).toEqual(['me', 'You', '00:05', 'Một.']); vi.advanceTimersByTime(300); from('them', 'Hai.', 65);
    expect(now()).toEqual(['me', 'You', '00:05', 'Một.']); vi.advanceTimersByTime(STAY_MS - 301); expect(now()[0]).toBe('me'); vi.advanceTimersByTime(1); expect(now()).toEqual(['them', 'Others', '01:05', 'Hai.']);
    render(); expect(now()).toEqual(['them', 'Others', '01:05', 'Hai.']);
  });
  it('mức âm đổi người nói: nhãn đổi, màu và tên của câu không đổi', () => {
    from('me', 'Một.', 5); vi.advanceTimersByTime(STAY_MS); media.live = null; const was = now(); stage.meter.step({ mic: 0, sys: .5 } as any, { both: true, paused: false, pending: false }, Date.now()); vi.advanceTimersByTime(1000); expect(now()).toEqual(was);
  });
  it.each([['một nguồn âm thanh', 'off', 'me'], ['không rõ kênh', 'on', undefined]])('%s: trung tính, không tên, ở câu lớn, các câu trước và dải đọc lại', (_n, other, track) => {
    rec.other = other; for (const [i, x] of ['Một.', 'Hai.'].entries()) { const l: any = ['me', x, i, i + 1]; noteVoice(l, track as any); appendLine(n, l); vi.advanceTimersByTime(STAY_MS); }
    expect(now().slice(0, 2)).toEqual(['', '']); expect($('#transcript-list .t-line')!.className).not.toMatch(/is-me|is-them/); expect($('.rl-strip-who')!.textContent).toBe('');
  });
  it('các câu trước và dải đọc lại có tên; đổi tên thì mọi chỗ theo tên mới', () => {
    from('them', 'Một.', 1); vi.advanceTimersByTime(STAY_MS); from('me', 'Hai.', 4); vi.advanceTimersByTime(STAY_MS); from('them', 'Ba.', 8);
    const list = () => [...document.querySelectorAll('#transcript-list .t-line')].map(r => [/is-(me|them)/.exec(r.className)?.[1], r.querySelector('.t-spk')!.textContent]);
    expect(list()).toEqual([['them', 'Others'], ['me', 'You'], ['them', 'Others']]); expect($('.rl-strip-who')!.textContent).toBe('Others:');
    n.speakers = { spk2: 'Sakura' }; render(); expect(list()[0]).toEqual(['them', 'Sakura']); expect(now().slice(0, 2)).toEqual(['them', 'Sakura']); expect($('.rl-strip-who')!.textContent).toBe('Sakura:');
  });
  it('gỡ câu đang lớn: màu và tên về theo câu trước nó', () => {
    from('them', 'Câu gốc.', 1); vi.advanceTimersByTime(STAY_MS); const b = from('me', 'Lặp.', 2); expect(now()[0]).toBe('me'); dropLine(n, b); expect(now()).toEqual(['them', 'Others', '00:01', 'Câu gốc.']);
  });
  it('lượt chưa có chữ: tối đa 2 hàng có tên và giờ, nhiều hơn thì "+N"; chữ tới thì hàng biến mất; không node nào bị gỡ', () => {
    const nodes = [...$('.rl-turns')!.querySelectorAll('*')]; live([T('me', 3), T('them', 6)]); vi.advanceTimersByTime(250); expect(rows()).toEqual([['me', 'You', '00:03'], ['them', 'Others', '00:06']]); expect(more()).toBe('');
    live([T('me', 3), T('them', 6), T('me', 9)]); vi.advanceTimersByTime(250); expect(rows()).toHaveLength(2); expect(more()).toBe('+1 turn to write'); live([T('me', 3), T('them', 6), T('me', 9), T('them', 12)]); vi.advanceTimersByTime(250); expect(more()).toBe('+2 turns to write');
    live([T('them', 6)]); from('me', 'Một.', 3); expect(rows()).toEqual([['them', 'Others', '00:06']]); expect(more()).toBe(''); live([]); vi.advanceTimersByTime(250); expect($('.rl-turns')!.hidden).toBe(true); expect([...$('.rl-turns')!.querySelectorAll('*')]).toEqual(nodes);
  });
  it.each(['off', 'wait', ''])('chỉ nghe được một nguồn âm thanh (%s): không có hàng chấm', other => { rec.other = other; live([T('me', 3)]); vi.advanceTimersByTime(250); expect(rows()).toEqual([]); });
  it('kênh máy bị ngắt giữa chừng: câu nói trước đó giữ tên dù chữ tới sau; câu và lượt nói sau đó trung tính, không tên', () => {
    (rec as any).otherEndedAt = 20; rec.other = 'ended'; live([T('me', 18), T('me', 25)]); vi.advanceTimersByTime(250); expect(rows()).toEqual([['me', 'You', '00:18']]);
    from('them', 'Trước lúc ngắt.', 12); expect(now()).toEqual(['them', 'Others', '00:12', 'Trước lúc ngắt.']); vi.advanceTimersByTime(STAY_MS); from('me', 'Sau lúc ngắt.', 25); expect(now()).toEqual(['', '', '00:25', 'Sau lúc ngắt.']);
  });
  it('hai người nói cùng một chữ: màu, tên và giờ vẫn đổi', () => { from('me', 'Vâng.', 5); vi.advanceTimersByTime(STAY_MS); from('them', 'Vâng.', 8); expect(now()).toEqual(['them', 'Others', '00:08', 'Vâng.']); });
  it('tạm dừng khi còn lượt đang chép: chữ tới thì hàng vẫn biến mất', () => {
    live([T('them', 6)]); vi.advanceTimersByTime(250); rec.paused = true; render(); expect(rows()).toHaveLength(1); live([], false); vi.advanceTimersByTime(250); expect(rows()).toEqual([]);
  });
});
