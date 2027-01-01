// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { allowRequest } from '../../electron/permission';

/* Quyền mà trang xin (electron/permission.ts). Electron 45 đổi tên quyền của getDisplayMedia từ 'media' sang 'display-capture'. */
const APP = 'tawny://app/index.html';
const ask = (permission: string, details: { requestingUrl?: string; mediaTypes?: string[] } = {}, mic = true) => {
  const askMic = vi.fn(async () => mic);
  return allowRequest(permission, { requestingUrl: APP, ...details }, { isAppUrl: u => u === APP, askMic }).then(ok => ({ ok, asked: askMic.mock.calls.length }));
};

describe('allowRequest', () => {
  it('quay màn hình: cho trang của app, có hay không có âm thanh, không hỏi micro', async () => {
    expect(await ask('display-capture', { mediaTypes: ['video'] })).toEqual({ ok: true, asked: 0 });
    expect(await ask('display-capture', { mediaTypes: ['video', 'audio'] })).toEqual({ ok: true, asked: 0 });
    // Người dùng từ chối micro vẫn chụp được màn hình
    expect(await ask('display-capture', { mediaTypes: ['video'] }, false)).toEqual({ ok: true, asked: 0 });
  });
  it('micro: theo câu trả lời của hệ điều hành', async () => {
    expect(await ask('media', { mediaTypes: ['audio'] })).toEqual({ ok: true, asked: 1 });
    expect(await ask('media', { mediaTypes: ['audio'] }, false)).toEqual({ ok: false, asked: 1 });
  });
  it('trang ngoài app: từ chối cả micro lẫn quay màn hình, không hỏi hệ điều hành', async () => {
    for (const p of ['media', 'display-capture']) expect(await ask(p, { requestingUrl: 'https://example.com/' }), p).toEqual({ ok: false, asked: 0 });
  });
  it('camera và mọi quyền khác: từ chối', async () => {
    expect(await ask('media', { mediaTypes: ['video'] })).toEqual({ ok: false, asked: 0 });
    expect(await ask('media', { mediaTypes: ['audio', 'video'] })).toEqual({ ok: false, asked: 0 });
    for (const p of ['notifications', 'geolocation', 'clipboard-read', 'midi', 'openExternal', 'unknown']) expect(await ask(p), p).toEqual({ ok: false, asked: 0 });
  });
});
