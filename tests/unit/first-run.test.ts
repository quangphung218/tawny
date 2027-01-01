import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { ollamaStream, sumJSON } from './helpers/llm';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
// save() thật nuốt lỗi bộ nhớ; bật saveFails để giả lần lưu ném lỗi
const saveFails = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/data/save', async orig => {
  const m = await orig<typeof import('../../src/data/save')>();
  return { save: () => { if (saveFails.on) throw new Error('quota'); m.save(); }, saveResult: () => { if (saveFails.on) throw new Error('quota'); return m.saveResult(); }, saved: m.saved, whenSaved: m.whenSaved };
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
import { setRecSaving } from '../../src/data/unsaved';
import { clearableSample, clearSample, dropSampleAudio, firstRunDone, firstRunStep, isSampleNote, markFirstRun, restoreSample, sampleNotes } from '../../src/screens/first-run';

/** Bấm một nút có data-action như người dùng (đi qua bộ lắng nghe click duy nhất). */
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
function open(hash: string) { history.replaceState(null, '', hash); render(); }
/** File ghi âm chỉ bị xoá sau khi chờ lưu (data/save.ts whenSaved) */
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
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

  it('ghi chú mẫu có ghi âm: bản sao giữ audio, chưa xoá file; dropSampleAudio xoá file của ghi chú chưa đưa về', async () => {
    const del = vi.spyOn(AudioDB, 'del').mockResolvedValue(undefined);
    state.notes[0].audio = { id: 'a1', mime: 'audio/webm', size: 1, duration: 1, createdAt: 0 };
    const removed = clearSample();
    expect(removed[0].note.audio?.id).toBe('a1');
    expect(del).not.toHaveBeenCalled();
    dropSampleAudio(removed); await settle();
    expect(del).toHaveBeenCalledWith('a1');
  });

  it('dropSampleAudio bỏ qua ghi chú đã được hoàn tác', async () => {
    const del = vi.spyOn(AudioDB, 'del').mockResolvedValue(undefined);
    state.notes[0].audio = { id: 'a1', mime: 'audio/webm', size: 1, duration: 1, createdAt: 0 };
    const removed = clearSample();
    restoreSample(removed); dropSampleAudio(removed); await settle();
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

  it('không xoá ghi chú mẫu có bản ghi đang được lưu', () => {
    const [a] = state.notes; setRecSaving(a.id); expect(clearableSample()).not.toContain(a); clearSample(); expect(state.notes).toEqual([a]); setRecSaving('');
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

  it('bấm Bắt đầu dùng Tawny thì có firstRun, Trang chủ hiện dải mẫu một dòng, không có thẻ Bắt đầu (#190)', () => {
    state.settings.onboarded = false; render();
    click($('[data-action="ob-finish"]'));
    // Micro không còn thử ở màn chào, chưa chọn model: ghi là để sau (#65)
    expect(state.settings.firstRun).toEqual({ done: {}, setup: { mic: 'skipped', ai: 'skipped' } });
    open('#/home');
    expect($('.sample-bar')?.textContent).toContain(`Viewing ${makeNotes().length} sample notes. Notes you create won’t be deleted.`);
    expect($('.sample-bar [data-action="sample-clear"]')?.textContent).toBe('Delete sample data');
    expect($('.start-card')).toBeNull();
    expect($('[data-action="new-rec"]')?.closest('.home-hero')).not.toBeNull();
  });

  it('người dùng đã onboard từ trước không thấy dải mẫu', () => {
    open('#/home');
    expect($('.sample-bar')).toBeNull();
    expect($('.start-card')).toBeNull();
  });

  it('dữ liệu cũ còn thẻ Bắt đầu đang hiện (dismissed: false, đã xong bước 1): Trang chủ không còn thẻ, vẫn có dải mẫu', () => {
    mem.clear();
    const old = fresh(); old.settings.onboarded = true; old.settings.firstRun = { dismissed: false, done: { record: true }, celebrated: false, setup: { mic: 'skipped', ai: 'skipped' } };
    localStorage.setItem(STORE_KEY, JSON.stringify(old));
    replaceState(load()); open('#/home');
    expect($('.start-card, .start-steps, .start-setup, [data-action="first-run-dismiss"]')).toBeNull();
    expect($('.sample-bar')).not.toBeNull();
    expect(firstRunDone()).toEqual({ record: true, summary: false, tasks: false });
  });
});

describe('first-run: ghi lần đầu làm', () => {
  beforeEach(() => { state.settings.firstRun = { done: {} }; });

  it('ghi chú mẫu không ghi bước nào, kể cả khi tóm tắt chúng', () => {
    expect(firstRunDone()).toEqual({ record: false, summary: false, tasks: false });
    expect(firstRunStep('summary', makeNotes()[0].id)).toBe(false);
    expect(firstRunDone().summary).toBe(false);
    expect(toasts()).toEqual([]);
  });

  it('vẽ Trang chủ không tự ghi bước', () => {
    state.notes.push(own('n-a', { transcript: [['me', 'xin chào']], enhanced: makeNotes()[0].enhanced }) as any);
    open('#/home');
    expect(state.settings.firstRun!.done).toEqual({});
  });

  it('đã ghi thì không quay lại khi xoá ghi chú', () => {
    state.notes.push(own('n-a', { transcript: [['me', 'xin chào']] }) as any);
    firstRunStep('record', 'n-a');
    state.notes = state.notes.filter(n => n.id !== 'n-a');
    expect(firstRunDone().record).toBe(true);
    expect(load().settings.firstRun?.done.record).toBe(true);
  });

  it('mở #/tasks ghi bước tasks, không đọc câu "bước n/3" nào', () => {
    open('#/tasks');
    expect(state.settings.firstRun!.done.tasks).toBe(true);
    vi.advanceTimersByTime(50);
    expect($('#sr-live')?.textContent || '').not.toMatch(/step|bước/i);
    expect(markFirstRun('tasks')).toBe(false);
  });

  it('không có firstRun thì không ghi; dữ liệu cũ thiếu done thì tạo', () => {
    delete state.settings.firstRun;
    expect(markFirstRun('tasks')).toBe(false);
    state.settings.firstRun = {} as any;
    expect(markFirstRun('tasks')).toBe(true);
    expect(state.settings.firstRun!.done).toEqual({ tasks: true });
  });
});

describe('first-run: Xoá dữ liệu mẫu', () => {
  beforeEach(() => { state.settings.firstRun = { done: {} }; open('#/home'); });

  it('Xoá dữ liệu mẫu: hỏi xác nhận (focus Huỷ), xoá, Hoàn tác khôi phục đúng thứ tự', () => {
    const before = state.notes.map(n => n.id);
    click($('[data-action="sample-clear"]'));
    expect(modalTitle()).toBe('Delete sample data?');
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect($('#modal-root .btn-danger')?.textContent).toBe('Delete sample data');
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(sampleNotes()).toHaveLength(0);
    expect($('.sample-bar')).toBeNull();
    expect(document.activeElement).toBe($('.home-hero .btn-primary')); expect($('.home-hero .btn-primary')).not.toBeNull(); // nút vừa bấm không còn: focus sang Ghi âm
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
    await settle();
    expect(del).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20000); await settle();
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

describe('first-run: lần tóm tắt đầu tiên có thông báo chúc mừng (#190)', () => {
  const sr = () => $('#sr-live')?.textContent || '';
  const FIRST = 'Your first summary is ready. Tasks from every meeting collect in Tasks.';
  // Mọi nhà cung cấp đều tóm tắt thật: Ollama giả bằng fetch mock, không gọi mạng.
  // Không còn model mặc định nên đặt sẵn một model như người dùng đã chọn sau khi kết nối.
  let fetchMock: MockInstance<typeof fetch>;
  beforeEach(() => { state.settings.firstRun = { done: {} }; Object.assign(aiCfg().llm, { provider: 'ollama', model: 'qwen2.5:7b' }); fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ollamaStream(sumJSON('A'))); open('#/home'); });
  afterEach(() => { fetchMock.mockRestore(); });

  /** Dừng một lần ghi mẫu trên ghi chú tự tạo (tự tóm tắt bật: tóm tắt thật bằng Ollama giả). */
  function stopRec(id: string) {
    state.notes.unshift(own(id, { transcript: [['me', 'xin chào']] }) as any);
    Object.assign(rec, { active: true, noteId: id, mode: 'sample', seconds: 30 });
    recStop('user');
  }
  const summarized = (id: string) => vi.waitFor(() => expect(state.notes.find(n => n.id === id)!.versions?.length).toBeGreaterThan(0));

  it('ghi xong rồi tự tóm tắt: ghi bước record và summary, một thông báo chúc mừng; lần tóm tắt sau không báo lại', async () => {
    stopRec('n-a'); vi.advanceTimersByTime(50);
    expect(sr()).not.toMatch(/step/i);
    await summarized('n-a');
    expect(firstRunDone()).toEqual({ record: true, summary: true, tasks: false });
    expect(load().settings.firstRun?.done).toEqual({ record: true, summary: true });
    expect(toasts().filter(x => x.includes(FIRST))).toHaveLength(1);
    await enhanceReal(state.notes[0], null);
    expect(toasts().filter(x => x.includes(FIRST))).toHaveLength(1);
  });

  it('tóm tắt bằng model trên máy: pushVersion xong trên ghi chú tự tạo thì có thông báo', async () => {
    state.settings.firstRun!.done = { record: true };
    const n = own('n-a', { transcript: [['me', 'xin chào']] }); state.notes.unshift(n as any);
    await enhanceReal(state.notes[0], null);
    expect(state.notes[0].versions?.length).toBeGreaterThan(0);
    expect(toasts().join()).toContain(FIRST);
  });

  it('dữ liệu cũ (không qua màn chào, không có firstRun): tóm tắt không có thông báo', async () => {
    delete state.settings.firstRun;
    const n = own('n-a', { transcript: [['me', 'xin chào']] }); state.notes.unshift(n as any);
    await enhanceReal(state.notes[0], null);
    expect(toasts().join()).not.toContain(FIRST);
  });

  it('xử lý nền sau khi ghi: thanh xử lý chỉ đọc câu của nó', () => {
    state.notes.unshift(own('n-a', { transcript: [['me', 'xin chào']] }) as any);
    firstRunStep('record', 'n-a');
    procStart(state.notes[0], 'Summarizing', 'Nghe lại lời thoại…'); vi.advanceTimersByTime(50);
    expect(sr()).toBe('Summarizing: Họp của tôi');
  });

  it('dừng ghi trên ghi chú mẫu không ghi bước', () => {
    const id = state.notes[0].id; state.notes[0].transcript = [['me', 'xin chào']] as any;
    Object.assign(rec, { active: true, noteId: id, mode: 'sample', seconds: 30 });
    recStop('user'); vi.advanceTimersByTime(4000);
    expect(firstRunDone()).toEqual({ record: false, summary: false, tasks: false });
  });
});

describe('mở ghi chú kèm ?sum=1: focus Tóm tắt cuộc họp', () => {
  it('focus nút enhance, bỏ ?sum=1 khỏi địa chỉ', () => {
    state.notes.unshift(own('n-a', { transcript: [['me', 'xin chào']] }) as any);
    open('#/note/n-a?sum=1');
    expect(location.hash).toBe('#/note/n-a');
    const b = document.activeElement as HTMLElement;
    expect(b.dataset.action).toBe('enhance');
    expect(b.textContent).toContain('Summarize meeting');
  });
});
