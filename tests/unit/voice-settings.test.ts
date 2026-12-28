import { mem, modalTitle, mountApp } from './helpers/env';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { recCfg } from '../../src/config/recording';
import { fresh } from '../../src/data/store';
import { voicesChanged } from '../../src/desktop/voice-profiles';
import { onChange } from '../../src/events/forms';
import { onClick } from '../../src/events/click';
import { policyText, renderSettings } from '../../src/screens/settings';
import type { VoiceState } from '../../src/platform/bridge';

/* Cài đặt › Quyền riêng tư: công tắc nhận giọng nói, danh sách mẫu giọng (#154) */
let cur: VoiceState; const OFF: VoiceState = { on: false, broken: false, profiles: [] };
const voices = {
  state: vi.fn(async () => cur), enable: vi.fn(async (on: boolean) => (cur = on ? { ...cur, on } : OFF)),
  remove: vi.fn(async (id: string) => (cur = { ...cur, profiles: cur.profiles.filter(p => p.id !== id) })), clear: vi.fn(async () => (cur = { on: true, broken: false, profiles: [] })),
};
const box = () => document.getElementById('voices-box')!;
const sw = () => box().querySelector<HTMLInputElement>('[data-action="voices-toggle"]')!;
const click = (sel: string) => onClick({ target: document.querySelector(sel), preventDefault() {}, stopPropagation() {} } as any);
const ok = async () => { (document.querySelector('[data-action="confirm-ok"]') as HTMLElement).click(); await vi.waitFor(() => expect(document.querySelector('#modal-root .modal')).toBeNull()); await new Promise(r => setTimeout(r)); };
async function open() { document.getElementById('view')!.innerHTML = renderSettings(); await vi.waitFor(() => expect(box().children.length).toBeGreaterThan(0)); }

beforeEach(() => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; recCfg().diarizeLocal = true; vi.clearAllMocks();
  cur = OFF; (window as any).tawny = { platform: 'darwin', voices }; voicesChanged();
});
afterEach(() => { delete (window as any).tawny; });
const TWO: VoiceState = { on: true, broken: false, profiles: [{ id: 'p1', name: 'Lan <b>', count: 2, updatedAt: 0 }, { id: 'p2', name: 'Hùng', count: 1, updatedAt: 0 }] };

describe('Cài đặt › Quyền riêng tư: nhận giọng', () => {
  it('mặc định tắt, nói rõ lưu gì ở đâu; bản web không có', async () => {
    await open(); expect(sw().checked).toBe(false); expect(box().closest('#s-privacy')).not.toBeNull();
    expect(box().textContent).toMatch(/biometric data, stored only on this computer and left out of backups/); expect(policyText()).toContain('Voice samples');
    delete (window as any).tawny; const web = document.createElement('div'); web.innerHTML = renderSettings(); expect(web.querySelector('#voices-box')).toBeNull();
  });
  it('bật: gọi tiến trình chính, chữ đang gõ ở ô câu thông báo không mất', async () => {
    await open(); const area = document.getElementById('consent-text') as HTMLTextAreaElement; area.value = 'đang gõ';
    sw().checked = true; onChange({ target: sw() } as any); await vi.waitFor(() => expect(box().textContent).toContain('No voice samples yet.'));
    expect(voices.enable).toHaveBeenCalledWith(true); expect((document.getElementById('consent-text') as HTMLTextAreaElement).value).toBe('đang gõ');
  });
  it('chưa bật Tách người nói thì báo cần bật', async () => { recCfg().diarizeLocal = false; cur = { ...OFF, on: true }; await open(); expect(box().textContent).toContain('Turn on Separate speakers in AI models'); });
  it('tắt khi có mẫu giọng: hỏi trước; đồng ý mới xoá', async () => {
    cur = TWO; await open(); sw().checked = false; onChange({ target: sw() } as any); expect(modalTitle()).toBe('Turn off voice recognition?'); expect(voices.enable).not.toHaveBeenCalled(); expect(sw().checked).toBe(true);
    await ok(); expect(voices.enable).toHaveBeenCalledWith(false); expect(sw().checked).toBe(false);
  });
  it('xoá một người, xoá hết; tên được escape', async () => {
    cur = TWO; await open(); expect(box().querySelector('b')).toBeNull(); expect(box().querySelectorAll('.voice-list li')).toHaveLength(2);
    click('[data-action="voice-remove"][data-value="p1"]'); await ok(); expect(voices.remove).toHaveBeenCalledWith('p1'); expect(box().querySelectorAll('.voice-list li')).toHaveLength(1);
    click('[data-action="voices-clear"]'); await ok(); expect(voices.clear).toHaveBeenCalled(); expect(box().textContent).toContain('No voice samples yet.');
  });
  it('file hỏng: báo và cho xoá để bắt đầu lại', async () => { cur = { on: true, broken: true, profiles: [] }; await open(); expect(box().textContent).toContain('can’t be read'); click('[data-action="voices-clear"]'); await ok(); expect(voices.clear).toHaveBeenCalled(); });
});

it('cầu nối không có đường nào trả embedding', () => {
  const src = readFileSync('src/platform/bridge.ts', 'utf8'); const st = src.slice(src.indexOf('export interface VoiceState')); expect(st.slice(0, st.indexOf('\n'))).toBe('export interface VoiceState { on: boolean; broken: boolean; profiles: { id: string; name: string; count: number; updatedAt: number }[] }');
});
