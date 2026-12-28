import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state } from '../../src/core/state';
import { fmtBytes } from '../../src/core/format';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { setLocale } from '../../src/i18n';
import { closeModal } from '../../src/overlays/modal';
import { renderAI } from '../../src/screens/ai';
import { noteMenu, transcriptPaneHtml } from '../../src/screens/editor';
import { fmtSize } from '../../src/desktop/whisper-models';

/* #177: các lỗi chữ nhỏ trên bản desktop. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async () => {}, delPrefix: async () => {}, clear: async () => {}, forget: () => {} },
}));
const { whisperTranscribe } = await import('../../src/transcript/whisper');
const { syncMenuContext, initAppMenu } = await import('../../src/desktop/app-menu');

beforeEach(() => { freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; setLocale('en'); Object.assign(rec, { active: false, noteId: null }); });
afterEach(() => { closeModal(true); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

function whisperNote(extra: Record<string, unknown> = {}) {
  const n: any = blankNote('Họp'); state.notes.unshift(n);
  n.transcript = [['me', 'Hello', 0]]; n.tsource = 'whisper-local';
  n.audio = { id: 'a1', mime: 'audio/wav', size: 10, duration: 63, createdAt: 1 };
  n.whisper = { at: 1, model: 'ggml-small', seconds: 3, lang: 'en', ...extra };
  return n;
}
const pane = (n: any) => { const d = document.createElement('div'); d.innerHTML = transcriptPaneHtml(n); return d; };

describe('nhãn "live" chỉ cho lời thoại chép trong lúc ghi', () => {
  it('whisper chép cả file (Tải file lên, Finder, Chép lại): không có "live"', () => {
    expect(pane(whisperNote()).querySelector('.t-source')!.textContent).not.toContain('live');
    setLocale('vi');
    expect(pane(whisperNote()).querySelector('.t-source')!.textContent).not.toContain('chạy thật');
  });
  it('lời thoại trực tiếp của whisper (n.whisper.live) và nhận dạng của trình duyệt: có "live"', () => {
    expect(pane(whisperNote({ live: true })).querySelector('.t-source')!.textContent).toContain('· live');
    for (const src of ['browser', 'browser-local']) {
      const n = whisperNote(); n.tsource = src; delete n.whisper;
      expect(pane(n).querySelector('.t-source')!.textContent, src).toContain('· live');
    }
  });
});

describe('dung lượng từ 1 GB hiện bằng GB, cùng số với Model AI', () => {
  it('fmtBytes: KB, MB như cũ; ≥ 10^9 byte là GB một chữ số', () => {
    expect(fmtBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(fmtBytes(182933.8 * 1024 * 1024)).toBe('191.8 GB');
    expect(fmtBytes(1e9)).toBe('1.0 GB');
    setLocale('vi');
    expect(fmtBytes(182933.8 * 1024 * 1024)).toBe('191,8 GB');
  });
  it('cùng số byte: Cài đặt › Lưu trữ (fmtBytes) và Model AI (fmtSize) ra cùng chuỗi', () => {
    for (const b of [1e9, 191.8e9, 182933.8 * 1024 * 1024, 2.5e12]) expect(fmtSize(b), String(b)).toBe(fmtBytes(b));
    setLocale('vi');
    expect(fmtSize(191.8e9)).toBe(fmtBytes(191.8e9));
  });
});

describe('tên ngôn ngữ trong câu theo ngôn ngữ giao diện', () => {
  it('giao diện tiếng Việt: "Ngôn ngữ: tiếng Anh", nút "Chép lại bằng tiếng Việt"/"tiếng Anh"', () => {
    setLocale('vi');
    // Nút chép lại nằm trong ⋯ (#351)
    const redo = (lang: string) => { const n = whisperNote({ lang }); state.notes = [n as any]; const b = document.createElement('button'); document.body.append(b); noteMenu(n.id, b); return document.querySelector('.menu:not(.is-leaving) [data-action="whisper-run"][data-lang]')!.textContent; };
    const en = pane(whisperNote({ lang: 'en' })).querySelector('.t-lang')!;
    expect(en.textContent).toContain('Ngôn ngữ: tiếng Anh');
    expect(redo('en')).toContain('Chép lại bằng tiếng Việt');
    const vi = pane(whisperNote({ lang: 'vi' })).querySelector('.t-lang')!;
    expect(vi.textContent).toContain('Ngôn ngữ: tiếng Việt');
    expect(redo('vi')).toContain('Chép lại bằng tiếng Anh');
    expect(vi.textContent).not.toContain('English');
  });
  it('giao diện English: "Language: Vietnamese", không có "Tiếng Việt"', () => {
    const t = pane(whisperNote({ lang: 'vi' })).querySelector('.t-lang')!.textContent!;
    expect(t).toContain('Language: Vietnamese');
    expect(t).not.toContain('Tiếng Việt');
  });
  it('Model AI: câu ngôn ngữ dùng tên trong câu', () => {
    setLocale('vi'); state.settings.language = 'en';
    document.querySelector('#view')!.innerHTML = renderAI();
    expect(document.querySelector('#view')!.textContent).toContain('Tiếng Anh · dùng chung cho mọi cách nhận dạng');
  });
  it('Model AI: giao diện tiếng Việt, ngôn ngữ tiếng Việt vẫn đúng chữ prototype', () => {
    setLocale('vi'); state.settings.language = 'vi';
    document.querySelector('#view')!.innerHTML = renderAI();
    expect(document.querySelector('#view')!.textContent).toContain('Tiếng Việt · dùng chung cho mọi cách nhận dạng');
  });
});

describe('bước 2 của hộp tạo lời thoại: cả câu một khối, không có khoảng trống thừa quanh thời lượng', () => {
  it('li#w-s2 chỉ có một phần tử con bọc cả câu', async () => {
    aiCfg().stt.provider = 'local-stt';
    const n = whisperNote(); n.transcript = []; n.tsource = 'whisper-pending'; db.clear();
    const p = whisperTranscribe(n.id, { confirmed: true });
    const s2 = document.querySelector('#w-s2')!;
    expect(s2.children).toHaveLength(1);
    expect(s2.children[0].textContent).toBe('Transcribe (01:03)');
    await p;
  });
});

describe('menu ứng dụng biết có đang mở ghi chú không (renderer → tawny:menu-context)', () => {
  it('gửi lúc khởi động, khi đổi màn; chỉ gửi khi đổi; ghi chú không còn thì coi như không mở', () => {
    const sent: boolean[] = [];
    (window as any).tawny = { platform: 'darwin', menu: { onAction() {}, context: (c: { note: boolean }) => sent.push(c.note) } };
    const n = whisperNote();
    history.replaceState(null, '', '#/home');
    initAppMenu();
    expect(sent).toEqual([false]);
    history.replaceState(null, '', '#/note/' + n.id); window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(sent).toEqual([false, true]);
    syncMenuContext();
    expect(sent).toEqual([false, true]);
    history.replaceState(null, '', '#/note/khong-co'); window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(sent).toEqual([false, true, false]);
    // Trang nạp lại (initAppMenu chạy lại): gửi lại trạng thái hiện tại dù không đổi
    initAppMenu();
    expect(sent).toEqual([false, true, false, false]);
  });
});
