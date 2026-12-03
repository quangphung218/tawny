import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { recStartedText, sysAudioEndedText, sysAudioMixFailText } from '../../src/recording/capture';
import { fillPermPanel, renderSettings } from '../../src/screens/settings';

/* Desktop thu âm thanh của máy qua tiến trình chính, không có hộp chọn tab; bản web giữ nguyên chữ của prototype. */
function desktop() { (window as any).cuNot = { platform: 'darwin', askMicrophone: async () => true, whisper: null }; }
const withDisplayMedia = () => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia: async () => null, enumerateDevices: async () => [] } });
async function capBadge() {
  const host = document.createElement('div'); host.innerHTML = renderSettings(); document.body.appendChild(host);
  try { await fillPermPanel(); return document.querySelector('#cap-tab')!.textContent || ''; }
  finally { host.remove(); }
}
const toasts = () => [recStartedText(true, false), recStartedText(true, true), sysAudioEndedText(), sysAudioMixFailText()];

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { delete (window as any).cuNot; delete (navigator as any).mediaDevices; });

describe('desktop: âm thanh của máy', () => {
  beforeEach(desktop);

  it('Cài đặt › Quyền của app: badge thu khi chọn nguồn này', async () => {
    withDisplayMedia();
    expect(await capBadge()).toBe('Records when this source is selected');
  });
  it('không có getDisplayMedia: vẫn Không hỗ trợ', async () => {
    expect(await capBadge()).toBe('Not supported');
  });
  it('ba toast lúc ghi không nhắc tới tab', () => {
    for (const t of toasts()) expect(t).not.toMatch(/tab/i);
    expect(recStartedText(true, false)).toBe('Recording started: mic and system audio.');
    expect(recStartedText(true, true)).toBe('Recording started: mic and system audio. Remember to tell everyone you’re recording.');
    expect(sysAudioEndedText()).toBe('System audio was cut off. Still recording from the mic.');
    expect(sysAudioMixFailText()).toBe('Couldn’t mix in system audio. Recording from the mic only.');
  });
  it('chỉ ghi micro: không thêm nguồn', () => {
    expect(recStartedText(false, false)).toBe('Recording started.');
  });
});

describe('bản web giữ nguyên chữ cũ', () => {
  it('Cài đặt › Quyền của app: badge hỏi mỗi lần ghi', async () => {
    withDisplayMedia();
    expect(await capBadge()).toBe('Asks each recording');
  });
  it('không có getDisplayMedia: Không hỗ trợ', async () => {
    expect(await capBadge()).toBe('Not supported');
  });
  it('toast lúc ghi nói về tab', () => {
    expect(recStartedText(true, false)).toBe('Recording started: mic and tab audio.');
    expect(recStartedText(false, true)).toBe('Recording started. Remember to tell everyone you’re recording.');
    expect(sysAudioEndedText()).toBe('Tab sharing stopped. Still recording from the mic.');
    expect(sysAudioMixFailText()).toBe('Couldn’t mix in tab audio. Recording from the mic only.');
  });
});
