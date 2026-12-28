import { mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { fresh, STORE_KEY } from '../../src/data/store';
import { onClick, wipeAll } from '../../src/events/click';
import { closeModal } from '../../src/overlays/modal';
import { aiCfg } from '../../src/config/ai';
import { hasKey, resetSecretsForTest, setKey } from '../../src/platform/secrets';
import { media, PENDING_KEY } from '../../src/recording/capture';
import { audioURLs } from '../../src/recording/files';
import { render } from '../../src/router';
import { policyItems } from '../../src/screens/settings';

/* Bản desktop (có window.tawny): Cài đặt › Dữ liệu có Xoá toàn bộ dữ liệu thay cho Đặt lại dữ liệu demo. */
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
function open(hash: string) { history.replaceState(null, '', hash); render(); }
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const urls = audioURLs as Record<string, string>;

beforeEach(() => {
  mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.name = 'Lan';
  state.notes[0].audio = { id: 'a1', mime: 'audio/webm', size: 1000, duration: 60, createdAt: 1 } as any;
  Object.assign(rec, { active: false, noteId: null });
  vi.spyOn(AudioDB, 'clear').mockResolvedValue(undefined);
});
afterEach(() => { closeModal(true); delete (window as any).tawny; resetSecretsForTest(); vi.restoreAllMocks(); });

describe('desktop: Xoá toàn bộ dữ liệu', () => {
  beforeEach(() => { (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true }; });
  it('API key vẫn còn trên đĩa: vẫn chạy bước xoá ở tiến trình chính, kết quả là chưa xoá hết', async () => {
    const wipe = vi.fn(async () => true); let gone = false; Object.assign((window as any).tawny, { wipe, secrets: { available: () => true, has: () => ({ has: false, hint: '' }), set: () => true, delete: () => gone } }); resetSecretsForTest();
    expect(await wipeAll()).toBe(false); expect(wipe).toHaveBeenCalledTimes(1); gone = true; expect(await wipeAll()).toBe(true);
  });

  it('Cài đặt › Dữ liệu có nút Xoá toàn bộ, không còn Đặt lại dữ liệu demo', () => {
    open('#/settings');
    const data = $('#s-data')!;
    expect(data.querySelector('[data-action="wipe-all"].btn-danger')).not.toBeNull();
    expect(data.querySelector('[data-action="reset-data"]')).toBeNull();
    expect(data.textContent).toContain('Delete all data');
    expect(data.textContent).toContain('Notes, transcripts, recordings and settings');
    expect(data.textContent).not.toContain('on this Mac');
    expect(data.textContent).not.toContain('demo data');
  });

  it('hộp xác nhận nói số ghi chú, số file ghi âm, không hoàn tác; focus ở Huỷ', () => {
    open('#/settings');
    click($('[data-action="wipe-all"]'));
    expect(modalTitle()).toBe('Delete all data?');
    const t = $('#modal-root .modal')!.textContent!;
    expect(t).toContain(`${state.notes.length} notes`);
    expect(t).toContain('1 recording file');
    expect(t).toContain('This can’t be undone');
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect($('#modal-root [data-action="confirm-ok"]')!.classList.contains('btn-danger')).toBe(true);
    expect(AudioDB.clear).not.toHaveBeenCalled();
  });

  it('đồng ý: xoá hết, về onboarding, không nạp dữ liệu mẫu', () => {
    mem.set(PENDING_KEY, '{}'); urls.a1 = 'blob:x';
    open('#/settings');
    click($('[data-action="wipe-all"]'));
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(state.notes).toEqual([]);
    expect(state.settings.onboarded).toBe(false);
    expect(state.templates.length).toBeGreaterThan(0);
    expect(AudioDB.clear).toHaveBeenCalled();
    expect(urls.a1).toBeUndefined();
    expect(mem.has(PENDING_KEY)).toBe(false);
    expect(JSON.parse(mem.get(STORE_KEY)!).notes).toEqual([]);
    expect(location.hash).toBe('#/home');
    expect($('#app')!.classList.contains('hidden')).toBe(true);
    expect($('#onboard-root')!.innerHTML).not.toBe('');
  });

  it('wipeAll() khi đang ghi thì dừng ghi trước', () => {
    Object.assign(rec, { active: true, noteId: state.notes[0].id, mode: 'sim' });
    wipeAll();
    expect(rec.active).toBe(false);
    expect(state.notes).toEqual([]);
    expect(state.settings.onboarded).toBe(false);
    expect(AudioDB.clear).toHaveBeenCalled();
  });

  it('xoá API key trong Keychain trước khi thay dữ liệu', () => {
    const chain = new Map<string, string>();
    const secrets = {
      available: vi.fn(() => true),
      has: vi.fn((id: string) => ({ has: chain.has(id), hint: '' })),
      set: vi.fn((id: string, v: string) => { chain.set(id, v); return true; }),
      delete: vi.fn((id: string) => { chain.delete(id); }),
    };
    (window as any).tawny.secrets = secrets; resetSecretsForTest();
    setKey(aiCfg().profiles, 'openai', 'sk-openai'); setKey(aiCfg().profiles, 'anthropic', 'sk-ant');
    expect(hasKey(aiCfg().profiles, 'openai')).toBe(true);
    wipeAll();
    expect(secrets.delete).toHaveBeenCalledWith('openai');
    expect(secrets.delete).toHaveBeenCalledWith('anthropic');
    expect(hasKey(aiCfg().profiles, 'openai')).toBe(false);
    expect(hasKey(aiCfg().profiles, 'anthropic')).toBe(false);
    expect(chain.size).toBe(0);
  });

  it('đang ghi thật: file ghi âm không được lưu lại sau khi xoá', async () => {
    const put = vi.spyOn(AudioDB, 'put').mockResolvedValue(undefined);
    const recorder: any = { state: 'recording', onstop: null, stop: vi.fn(() => { recorder.state = 'inactive'; Promise.resolve().then(() => recorder.onstop?.()); }) };
    Object.assign(media, { recorder, chunks: [new Blob([new Uint8Array(1024)])], mime: 'audio/webm', stream: null, display: null, ctx: null });
    Object.assign(rec, { active: true, noteId: state.notes[0].id, mode: 'real', seconds: 30 });
    wipeAll();
    expect(recorder.stop).toHaveBeenCalled();
    await new Promise(r => setTimeout(r, 0));
    expect(put).not.toHaveBeenCalled();
    expect(media.recorder).toBeNull();
    expect(state.notes).toEqual([]);
  });

  it('#93: tiến trình chính xoá kho lưu trên đĩa (tawny:wipe), xong mới ghi lại trạng thái trống, rồi mới báo đã xoá', async () => {
    let done!: (v: boolean) => void;
    const order: string[] = [];
    const wipe = vi.fn(() => { order.push('wipe'); mem.clear(); return new Promise<boolean>(r => { done = r; }); });
    (window as any).tawny.wipe = wipe;
    // clearStorageData đóng kết nối IndexedDB: AudioDB bỏ handle trước và sau khi main xoá (vòng sửa 1)
    vi.spyOn(AudioDB, 'forget').mockImplementation(() => { order.push('forget'); });
    open('#/settings');
    click($('[data-action="wipe-all"]'));
    $('#modal-root [data-action="confirm-ok"]')!.click();
    await new Promise(r => setTimeout(r, 0));
    expect(wipe).toHaveBeenCalledTimes(1);
    // main đang xoá: chưa báo xong; trên đĩa chưa có gì (main vừa xoá cả bản trống ghi trước đó)
    expect(toasts().join(' ')).not.toContain('All data deleted.');
    expect(mem.has(STORE_KEY)).toBe(false);
    done(true); await new Promise(r => setTimeout(r, 0));
    // Ghi lại bản trống sau khi xoá: kho rỗng thì lần mở sau load() nạp dữ liệu mẫu
    const saved = JSON.parse(mem.get(STORE_KEY)!);
    expect(saved.notes).toEqual([]); expect(saved.folders).toEqual([]); expect(saved.settings.onboarded).toBe(false);
    expect(toasts().join(' ')).toContain('All data deleted.');
    expect(order).toEqual(['forget', 'wipe', 'forget']);
  });

  it.each([
    ['ném lỗi', async () => { throw new Error('ipc'); }],
    ['trả false', async () => false],
  ])('#93: tawny:wipe %s: vẫn ghi trạng thái trống, về người mới, nhưng không báo đã xoá mà báo cách xoá lại', async (_, impl) => {
    (window as any).tawny.wipe = vi.fn(impl);
    open('#/settings');
    click($('[data-action="wipe-all"]'));
    $('#modal-root [data-action="confirm-ok"]')!.click();
    await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
    expect(JSON.parse(mem.get(STORE_KEY)!).notes).toEqual([]);
    expect(state.settings.onboarded).toBe(false);
    const t = toasts().join(' ');
    expect(t).not.toContain('All data deleted.');
    expect(t).toContain('Deleted in the app but not fully from disk. Quit Tawny completely, reopen it and click Delete everything again.');
    expect(await wipeAll()).toBe(false);
  });

  it('bản web (không có tawny:wipe): wipeAll trả true', async () => {
    delete (window as any).tawny;
    expect(await wipeAll()).toBe(true);
  });

  it('điều cuối của chính sách nhắc Xoá toàn bộ dữ liệu', () => {
    expect(policyItems().at(-1)![1]).toContain('Delete single files, all recordings or all data in Data');
  });
});

describe('bản web giữ nguyên Đặt lại dữ liệu demo', () => {
  it('không có nút Xoá toàn bộ', () => {
    open('#/settings');
    expect($('#s-data [data-action="reset-data"]')).not.toBeNull();
    expect($('#s-data [data-action="wipe-all"]')).toBeNull();
    expect(policyItems().at(-1)![1]).toContain('Delete single files or everything in Data');
  });
});
