import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mem, modalTitle, mountApp, toasts } from './helpers/env';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { crashText, recoverAfterBoot } from '../../src/desktop/crash';
import { PENDING_KEY } from '../../src/recording/capture';
import { closeModal } from '../../src/overlays/modal';

/* #87: trang nạp lại sau khi renderer cũ crash (electron/main.ts onRendererGone) báo đúng một dòng, theo việc có gì để khôi phục */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: {
    put: async (id: string, b: Blob) => { db.set(id, b); },
    get: async (id: string) => db.get(id),
    del: async (id: string) => { db.delete(id); },
    delPrefix: async (prefix: string) => { [...db.keys()].filter(k => k.startsWith(prefix)).forEach(k => db.delete(k)); },
  },
}));

const setNotice = (n: { recording: boolean } | null) => { (window as any).cuNot = { platform: 'darwin', crashNotice: n }; };
function pending() {
  const n = state.notes[0];
  db.set('pending-0', new Blob(['HEAD']));
  localStorage.setItem(PENDING_KEY, JSON.stringify({ noteId: n.id, title: n.title, mime: 'audio/webm', seconds: 12, parts: 1, at: 1 }));
}

beforeEach(() => { mem.clear(); db.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; });
afterEach(() => { closeModal(true); delete (window as any).cuNot; });

describe('recoverAfterBoot', () => {
  it('crash khi đang ghi, đã lưu được mẩu: hộp Khôi phục mở và toast nói phần đã ghi được giữ lại', async () => {
    setNotice({ recording: true }); pending();
    await recoverAfterBoot(true);
    expect(modalTitle()).toBe('Recover the unfinished recording?');
    expect(toasts()).toEqual([crashText(true, true)]);
    expect(toasts()[0]).toContain('what was recorded is kept so you can restore it');
  });

  it('crash khi đang ghi chưa tới 5 giây (chưa có mẩu nào): không hứa khôi phục, nói thẳng là chưa kịp lưu phần nào', async () => {
    setNotice({ recording: true });
    await recoverAfterBoot(true);
    expect(modalTitle()).toBeNull();
    expect(toasts()).toEqual([crashText(true, false)]);
    expect(toasts()[0]).toContain('stopped before any of it was saved');
    expect(document.querySelector('#toast-root .toast')!.className).toContain('toast-error');
  });

  it('crash khi không ghi: chỉ báo đã tải lại', async () => {
    setNotice({ recording: false });
    await recoverAfterBoot(true);
    expect(toasts()).toEqual(['Tawny hit an error and reloaded.']);
  });

  it('lần mở bình thường (không crash, bản web): chỉ hỏi khôi phục như cũ, không báo gì thêm', async () => {
    pending();
    await recoverAfterBoot(true);
    expect(modalTitle()).toBe('Recover the unfinished recording?');
    expect(toasts()).toEqual([]);
    closeModal(true);
    setNotice(null);
    await recoverAfterBoot(true);
    expect(toasts()).toEqual([]);
  });

  it('chưa qua onboarding: không mở hộp Khôi phục, vẫn báo crash', async () => {
    state.settings.onboarded = false;
    setNotice({ recording: false }); pending();
    await recoverAfterBoot(false);
    expect(modalTitle()).toBeNull();
    expect(toasts()).toEqual(['Tawny hit an error and reloaded.']);
  });
});
