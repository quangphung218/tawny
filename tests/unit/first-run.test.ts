import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { ollamaStream, sumJSON } from './helpers/llm';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
// save() thật nuốt lỗi bộ nhớ; bật saveFails để giả lần lưu ném lỗi
const saveFails = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/data/save', async orig => {
  const m = await orig<typeof import('../../src/data/save')>();
  return { save: () => { if (saveFails.on) throw new Error('quota'); m.save(); }, saveResult: () => { if (saveFails.on) throw new Error('quota'); return m.saveResult(); }, saved: m.saved };
});
import { enhanceReal } from '../../src/ai/summary';
import { AudioDB } from '../../src/data/audio-db';
import { proc } from '../../src/processing';
import { audioURL } from '../../src/recording/files';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh, load, STORE_KEY } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { render } from '../../src/router';
import { procStart } from '../../src/processing';
import { recStop } from '../../src/recording/capture';
import { clearableSample, clearSample, dropSampleAudio, firstRunCard, firstRunDone, firstRunStep, isSampleNote, markFirstRun, restoreSample, sampleNotes } from '../../src/screens/first-run';
import { ob } from '../../src/screens/onboarding';

/** Bấm một nút có data-action như người dùng (đi qua bộ lắng nghe click duy nhất). */
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
function open(hash: string) { history.replaceState(null, '', hash); render(); }
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const own = (id: string, extra: Record<string, any> = {}) => ({ ...makeNotes()[0], id, title: 'Họp của tôi', transcript: [], enhanced: null, raw: '', ...extra });

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  ui.current = null; ui.scroll = {};
  proc.noteId = null; saveFails.on = false;
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('first-run: nhận ra ghi chú mẫu', () => {
  it('isSampleNote đúng với mọi id của makeNotes(), sai với ghi chú tự tạo', () => {
    for (const n of makeNotes()) expect(isSampleNote(n.id)).toBe(true);
    expect(isSampleNote('n-abc123')).toBe(false);
    expect(isSampleNote('')).toBe(false);
  });
});

describe('first-run: clearSample và hoàn tác', () => {
  it('xoá mọi ghi chú mẫu, giữ ghi chú tự tạo; restoreSample đưa về đúng thứ tự cũ', () => {
    state.notes.splice(2, 0, own('n-mine-a') as any);
    state.notes.push(own('n-mine-b') as any);
    const before = state.notes.map(n => n.id);
    const removed = clearSample();
    expect(removed).toHaveLength(makeNotes().length);
    expect(state.notes.map(n => n.id)).toEqual(['n-mine-a', 'n-mine-b']);
    restoreSample(removed);
    expect(state.notes.map(n => n.id)).toEqual(before);
    expect(state.settings).not.toHaveProperty('sampleCleared');
  });

  it('ghi chú mẫu có ghi âm: bản sao giữ audio, chưa xoá file; dropSampleAudio xoá file của ghi chú chưa đưa về', () => {
    const del = vi.spyOn(AudioDB, 'del').mockResolvedValue(undefined);
    state.notes[0].audio = { id: 'a1', mime: 'audio/webm', size: 1, duration: 1, createdAt: 0 };
    const removed = clearSample();
    expect(removed[0].note.audio?.id).toBe('a1');
    expect(del).not.toHaveBeenCalled();
    dropSampleAudio(removed);
    expect(del).toHaveBeenCalledWith('a1');
  });

  it('dropSampleAudio bỏ qua ghi chú đã được hoàn tác', () => {
    const del = vi.spyOn(AudioDB, 'del').mockResolvedValue(undefined);
    state.notes[0].audio = { id: 'a1', mime: 'audio/webm', size: 1, duration: 1, createdAt: 0 };
    const removed = clearSample();
    restoreSample(removed); dropSampleAudio(removed);
    expect(del).not.toHaveBeenCalled();
    expect(state.notes[0].audio?.id).toBe('a1');
  });

  it('không xoá ghi chú mẫu đang ghi hoặc đang xử lý', () => {
    const [a, b] = state.notes;
    Object.assign(rec, { active: true, noteId: a.id }); proc.noteId = b.id;
    expect(clearableSample().map(n => n.id)).not.toContain(a.id);
    const removed = clearSample();
    expect(removed).toHaveLength(makeNotes().length - 2);
    expect(state.notes.map(n => n.id)).toEqual([a.id, b.id]);
  });

  it('hoàn tác không nhân đôi ghi chú đã có lại', () => {
    const removed = clearSample();
    restoreSample(removed); restoreSample(removed);
    expect(state.notes).toHaveLength(makeNotes().length);
  });
});

describe('first-run: chỉ ob-finish tạo settings.firstRun', () => {
  it('dữ liệu mới, dữ liệu cũ đã onboard và dữ liệu tải lại đều không có firstRun', () => {
    expect(fresh().settings.firstRun).toBeUndefined();
    mem.clear();
    const old = fresh(); old.settings.onboarded = true;
    localStorage.setItem(STORE_KEY, JSON.stringify(old));
    expect(load().settings.firstRun).toBeUndefined();
  });

  it('bấm Đồng ý và bắt đầu thì có firstRun, Trang chủ hiện dải mẫu và thẻ 3 bước', () => {
    state.settings.onboarded = false; render();
    ob.agree = true;
    const b = document.createElement('button'); b.dataset.action = 'ob-finish'; document.body.appendChild(b);
    click(b);
    // Hai bước thiết lập chưa làm (micro chưa thử, chưa chọn model): ghi là để sau (#65)
    expect(state.settings.firstRun).toEqual({ dismissed: false, done: {}, setup: { mic: 'skipped', ai: 'skipped' } });
    open('#/home');
    expect($('.sample-bar')?.textContent).toContain(`${makeNotes().length} sample notes show you around Tawny`);
    expect(document.querySelectorAll('.start-card .start-step')).toHaveLength(3);
    // Thẻ nằm sau hero nên nút Ghi âm ngay vẫn là new-rec đầu tiên
    expect($('[data-action="new-rec"]')?.closest('.hero')).not.toBeNull();
  });

  it('người dùng đã onboard từ trước không thấy dải mẫu hay thẻ', () => {
    open('#/home');
    expect($('.sample-bar')).toBeNull();
    expect($('.start-card')).toBeNull();
  });
});

describe('first-run: đánh dấu bước', () => {
  beforeEach(() => { state.settings.firstRun = { dismissed: false, done: {} }; });

  it('ghi chú mẫu không làm xong bước nào, kể cả khi tóm tắt chúng', () => {
    expect(firstRunDone()).toEqual({ record: false, summary: false, tasks: false });
    expect(firstRunStep('summary', makeNotes()[0].id)).toBe('');
    expect(firstRunDone().summary).toBe(false);
  });

  it('vẽ thẻ không tự chốt bước: ghi chú tự tạo có lời thoại vẫn chờ recStop đánh dấu', () => {
    state.notes.push(own('n-a', { transcript: [['me', 'xin chào']], enhanced: makeNotes()[0].enhanced }) as any);
    open('#/home');
    expect(firstRunDone()).toEqual({ record: false, summary: false, tasks: false });
    expect(state.settings.firstRun!.done).toEqual({});
  });

  it('đã xong thì không quay lại khi xoá ghi chú', () => {
    state.notes.push(own('n-a', { transcript: [['me', 'xin chào']] }) as any);
    firstRunStep('record', 'n-a');
    state.notes = state.notes.filter(n => n.id !== 'n-a');
    expect(firstRunDone().record).toBe(true);
    expect(load().settings.firstRun?.done.record).toBe(true);
  });

  it('mở #/tasks đánh dấu bước 3 và đọc qua #sr-live', () => {
    open('#/tasks');
    expect(state.settings.firstRun!.done.tasks).toBe(true);
    vi.advanceTimersByTime(50);
    expect($('#sr-live')?.textContent).toBe('Getting started step 3 of 3 done: Review tasks.');
    expect(markFirstRun('tasks')).toBe('');
  });

  it('xong cả 3 bước: câu thông báo riêng và thẻ chúc mừng', () => {
    state.settings.firstRun!.done = { record: true, summary: true };
    expect(markFirstRun('tasks')).toBe('All 3 steps done. You’re ready to use Tawny.');
    open('#/home');
    expect($('.start-card h2')?.textContent).toBe('You’re all set');
  });

  it('không có firstRun hoặc đã ẩn thì không đánh dấu', () => {
    state.settings.firstRun!.dismissed = true;
    expect(markFirstRun('tasks')).toBe('');
    delete state.settings.firstRun;
    expect(markFirstRun('tasks')).toBe('');
  });

  it('bước 1 chưa xong: bước 2 khoá, nút Ghi âm thử vô hiệu khi đang ghi', () => {
    rec.active = true; open('#/home');
    expect($('.start-step.is-later .step-hint')?.textContent).toBe('Finish step 1 first.');
    const b = $('.start-card [data-action="new-rec"]');
    expect(b?.getAttribute('aria-disabled')).toBe('true');
    expect(b?.getAttribute('title')).toBe('Recording another meeting');
  });
});

describe('first-run: Ẩn hướng dẫn và Xoá dữ liệu mẫu', () => {
  beforeEach(() => { state.settings.firstRun = { dismissed: false, done: {} }; open('#/home'); });

  it('Ẩn hướng dẫn: lưu dismissed, focus về Ghi âm ngay, không hiện lại sau tải lại', () => {
    click($('[data-action="first-run-dismiss"]'));
    expect($('.start-card')).toBeNull();
    expect(document.activeElement?.closest('.hero')).not.toBeNull();
    expect(toasts().join()).toContain('Getting started guide hidden.');
    expect(load().settings.firstRun?.dismissed).toBe(true);
  });

  it('Hoàn tác ẩn: thẻ hiện lại', () => {
    click($('[data-action="first-run-dismiss"]'));
    $('#toast-root [data-toast-undo]')!.click();
    expect($('.start-card')).not.toBeNull();
    expect(state.settings.firstRun!.dismissed).toBe(false);
  });

  it('Xoá dữ liệu mẫu: hỏi xác nhận (focus Huỷ), xoá, Hoàn tác khôi phục đúng thứ tự', () => {
    const before = state.notes.map(n => n.id);
    click($('[data-action="sample-clear"]'));
    expect(modalTitle()).toBe('Delete sample data?');
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect($('#modal-root .btn-danger')?.textContent).toBe('Delete sample data');
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(sampleNotes()).toHaveLength(0);
    expect($('.sample-bar')).toBeNull();
    expect(toasts().join()).toContain(`Deleted ${before.length} sample notes.`);
    $('#toast-root [data-toast-undo]')!.click();
    expect(state.notes.map(n => n.id)).toEqual(before);
    expect($('.sample-bar')).not.toBeNull();
    expect(document.activeElement).toBe($('.sample-bar [data-action="sample-clear"]'));
  });

  const AUDIO = { id: 'a1', mime: 'audio/webm', size: 1, duration: 1, createdAt: 0 };
  function clearWithAudio() {
    state.notes[1].audio = { ...AUDIO }; render();
    click($('[data-action="sample-clear"]'));
    $('#modal-root [data-action="confirm-ok"]')!.click();
  }

  it('có bản ghi âm: hộp xác nhận cảnh báo; Hoàn tác đưa ghi chú về kèm file ghi âm phát được', async () => {
    vi.spyOn(AudioDB, 'get').mockResolvedValue(new Blob(['x']));
    const del = vi.spyOn(AudioDB, 'del').mockResolvedValue(undefined);
    const id = state.notes[1].id;
    state.notes[1].audio = { ...AUDIO }; render();
    click($('[data-action="sample-clear"]'));
    expect($('#modal-root .modal-body')?.textContent).toContain('1 sample note has your recordings. The recordings will be deleted with the notes.');
    $('#modal-root [data-action="confirm-ok"]')!.click();
    $('#toast-root [data-toast-undo]')!.click();
    await Promise.resolve();
    expect(state.notes[1].id).toBe(id);
    expect(state.notes[1].audio).toEqual(AUDIO);
    expect(load().notes[1].audio).toEqual(AUDIO);
    expect(await audioURL('a1')).toBeTruthy();
    vi.advanceTimersByTime(20000); await Promise.resolve();
    expect(del).not.toHaveBeenCalled();
  });

  it('không có bản ghi âm thì hộp không có câu cảnh báo', () => {
    click($('[data-action="sample-clear"]'));
    expect($('#modal-root .modal-body')?.textContent).not.toContain('your recordings');
  });

  it('file ghi âm chỉ bị xoá khi thông báo Hoàn tác hết hạn', async () => {
    const del = vi.spyOn(AudioDB, 'del').mockResolvedValue(undefined);
    clearWithAudio();
    await Promise.resolve();
    expect(del).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20000); await Promise.resolve();
    expect($('#toast-root .toast')).toBeNull();
    expect(del).toHaveBeenCalledWith('a1');
  });

  it('ghi chú mẫu đang ghi không bị xoá, số trong hộp và thông báo đếm đúng', () => {
    const keep = state.notes[0].id;
    Object.assign(rec, { active: true, noteId: keep }); render();
    const n = makeNotes().length - 1;
    click($('[data-action="sample-clear"]'));
    expect($('#modal-root .modal-body')?.textContent).toContain(`Tawny will delete ${n} sample notes`);
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(toasts().join()).toContain(`Deleted ${n} sample notes.`);
    expect(state.notes.map(x => x.id)).toEqual([keep]);
  });

  it('Xoá dữ liệu mẫu lỗi (save ném lỗi): khôi phục state, không xoá file, toast lỗi, focus ở lại nút trong dải', async () => {
    const del = vi.spyOn(AudioDB, 'del').mockResolvedValue(undefined);
    const before = state.notes.map(n => n.id);
    state.notes[1].audio = { ...AUDIO }; render();
    click($('[data-action="sample-clear"]'));
    saveFails.on = true;
    $('#modal-root [data-action="confirm-ok"]')!.click();
    saveFails.on = false;
    expect(toasts().join()).toContain('Couldn’t delete sample data. Try again in a few minutes.');
    expect(toasts().join()).not.toContain('Deleted');
    expect(state.notes.map(n => n.id)).toEqual(before);
    expect(state.notes[1].audio).toEqual(AUDIO);
    expect($('.sample-bar')).not.toBeNull();
    expect(document.activeElement).toBe($('.sample-bar [data-action="sample-clear"]'));
    vi.advanceTimersByTime(20000); await Promise.resolve();
    expect(del).not.toHaveBeenCalled();
  });
});

describe('first-run: thẻ chúc mừng chỉ hiện trong lần mở app xong 3/3', () => {
  it('ghi celebrated khi vẽ lần đầu, vẫn hiện khi vẽ lại, không hiện sau lần load() tiếp theo', () => {
    state.settings.firstRun = { dismissed: false, done: { record: true, summary: true, tasks: true } };
    open('#/home');
    expect($('.start-card h2')?.textContent).toBe('You’re all set');
    expect(state.settings.firstRun!.celebrated).toBe(true);
    expect(load().settings.firstRun?.celebrated).toBe(true);
    open('#/notes'); open('#/home');
    expect($('.start-card h2')?.textContent).toBe('You’re all set');
    // Mở app lần sau
    replaceState(load()); open('#/notes'); open('#/home');
    expect($('.start-card')).toBeNull();
    expect($('.hero')).not.toBeNull();
  });

  it('vẽ firstRunCard() không sửa state hay ghi localStorage', () => {
    state.settings.firstRun = { dismissed: false, done: { record: true, summary: true, tasks: true } };
    const set = vi.spyOn(localStorage, 'setItem');
    expect(firstRunCard()).toContain('You’re all set');
    expect(set).not.toHaveBeenCalled();
    expect(state.settings.firstRun!.celebrated).toBeUndefined();
  });

  it('chưa xong 3 bước thì không ghi celebrated', () => {
    state.settings.firstRun = { dismissed: false, done: { record: true, tasks: true } };
    open('#/home');
    expect(state.settings.firstRun!.celebrated).toBeUndefined();
  });
});

describe('first-run: đọc tiến độ qua #sr-live ở đúng chỗ bước xong', () => {
  const sr = () => $('#sr-live')?.textContent;
  // Mọi nhà cung cấp đều tóm tắt thật: Ollama giả bằng fetch mock, không gọi mạng.
  // Không còn model mặc định nên đặt sẵn một model như người dùng đã chọn sau khi kết nối.
  let fetchMock: MockInstance<typeof fetch>;
  beforeEach(() => { state.settings.firstRun = { dismissed: false, done: {} }; Object.assign(aiCfg().llm, { provider: 'ollama', model: 'qwen2.5:7b' }); fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ollamaStream(sumJSON('A'))); open('#/home'); });
  afterEach(() => { fetchMock.mockRestore(); });

  /** Dừng một lần ghi mẫu trên ghi chú tự tạo (tự tóm tắt bật: tóm tắt thật bằng Ollama giả). */
  function stopRec(id: string) {
    state.notes.unshift(own(id, { transcript: [['me', 'xin chào']] }) as any);
    Object.assign(rec, { active: true, noteId: id, mode: 'sample', seconds: 30 });
    recStop();
  }
  const summarized = (id: string) => vi.waitFor(() => expect(state.notes.find(n => n.id === id)!.versions?.length).toBeGreaterThan(0));

  it('thứ tự 3 → 1 → 2: mỗi bước đọc câu của nó, bước cuối đọc câu xong cả 3', async () => {
    open('#/tasks'); vi.advanceTimersByTime(50);
    expect(sr()).toBe('Getting started step 3 of 3 done: Review tasks.');
    stopRec('n-a'); vi.advanceTimersByTime(50);
    expect(sr()).toBe('Getting started step 1 of 3 done: Record a test meeting.');
    expect(firstRunDone()).toEqual({ record: true, summary: false, tasks: true });
    await summarized('n-a'); vi.advanceTimersByTime(50);
    expect(sr()).toBe('All 3 steps done. You’re ready to use Tawny.');
    expect(load().settings.firstRun?.done).toEqual({ record: true, summary: true, tasks: true });
  });

  it('thứ tự 1 → 2 → 3: bước 2 đọc câu của nó, mở Việc cần làm đọc câu xong cả 3', async () => {
    stopRec('n-a'); await summarized('n-a'); vi.advanceTimersByTime(50);
    expect(sr()).toBe('Getting started step 2 of 3 done: Summarize the note you recorded.');
    open('#/tasks'); vi.advanceTimersByTime(50);
    expect(sr()).toBe('All 3 steps done. You’re ready to use Tawny.');
  });

  it('tóm tắt bằng model trên máy: pushVersion xong trên ghi chú tự tạo thì đọc câu bước 2', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ollamaStream(sumJSON('A')));
    aiCfg().llm.provider = 'ollama';
    state.settings.firstRun!.done = { record: true };
    const n = own('n-a', { transcript: [['me', 'xin chào']] }); state.notes.unshift(n as any);
    await enhanceReal(state.notes[0], null);
    f.mockRestore();
    vi.advanceTimersByTime(50);
    expect(state.notes[0].versions?.length).toBeGreaterThan(0);
    expect(sr()).toBe('Getting started step 2 of 3 done: Summarize the note you recorded.');
  });

  it('xử lý nền sau khi ghi: câu tiến độ ghép sau câu của thanh xử lý trong cùng một lần đọc', () => {
    state.notes.unshift(own('n-a', { transcript: [['me', 'xin chào']] }) as any);
    firstRunStep('record', 'n-a');
    procStart(state.notes[0], 'Summarizing', 'Nghe lại lời thoại…'); vi.advanceTimersByTime(50);
    expect(sr()).toBe('Summarizing: Họp của tôi Getting started step 1 of 3 done: Record a test meeting.');
  });

  it('dừng ghi trên ghi chú mẫu không đánh dấu và không đọc tiến độ', () => {
    const id = state.notes[0].id; state.notes[0].transcript = [['me', 'xin chào']] as any;
    Object.assign(rec, { active: true, noteId: id, mode: 'sample', seconds: 30 });
    recStop(); vi.advanceTimersByTime(4000);
    expect(firstRunDone()).toEqual({ record: false, summary: false, tasks: false });
    expect(sr() || '').not.toContain('Getting started step');
  });
});

describe('first-run: nút bước 2 mở ghi chú và focus Tóm tắt cuộc họp', () => {
  it('mở ghi chú tự tạo mới nhất chưa tóm tắt, focus nút enhance, bỏ ?sum=1 khỏi địa chỉ', () => {
    state.settings.firstRun = { dismissed: false, done: { record: true } };
    state.notes.unshift(own('n-a', { transcript: [['me', 'xin chào']] }) as any);
    open('#/home');
    const a = $('.start-card a[href^="#/note/"]');
    expect(a?.textContent).toBe('Open note to summarize');
    open(a!.getAttribute('href')!);
    expect(location.hash).toBe('#/note/n-a');
    const b = document.activeElement as HTMLElement;
    expect(b.dataset.action).toBe('enhance');
    expect(b.textContent).toContain('Summarize meeting');
  });
});
