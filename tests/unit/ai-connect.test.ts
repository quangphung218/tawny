// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { connect, keyHint, type ConnectDeps } from '../../electron/ai-connect';
import type { ListResult } from '../../electron/cloud-models';

/* Quy tắc kết nối ở tiến trình chính (handler tawny:ai-connect): Keychain là Map trong bộ nhớ, listModels là mock. */

const OLD = 'sk-OLD-saved-key-1111';
const NEW = 'sk-NEW-fresh-key-2222';

function deps(result: ListResult, opts: { saved?: string; canEncrypt?: boolean } = {}) {
  const store = new Map<string, string>();
  if (opts.saved) store.set('openai', opts.saved);
  const d = {
    listModels: vi.fn<ConnectDeps['listModels']>().mockResolvedValue(result),
    readKey: vi.fn((id: string) => store.get(id) || ''),
    saveKey: vi.fn((id: string, key: string) => { store.set(id, key); }),
    canEncrypt: vi.fn(() => opts.canEncrypt ?? true),
  };
  return { d, store };
}
const OK: ListResult = { ok: true, models: ['gpt-4o', 'gpt-4o-mini'] };
const AUTH: ListResult = { ok: false, kind: 'auth', status: 401 };

describe('connect (electron/ai-connect.ts)', () => {
  it('kết nối thành công bằng key mới: lưu key, trả model và hint 4 ký tự cuối', async () => {
    const { d, store } = deps(OK);
    const r = await connect('openai', `  ${NEW}  `, d);
    expect(d.listModels).toHaveBeenCalledWith('openai', NEW);
    expect(r).toEqual({ ok: true, models: ['gpt-4o', 'gpt-4o-mini'], hint: '••••2222', stored: true });
    expect(store.get('openai')).toBe(NEW);
  });

  it('chỉ lưu key sau khi listModels trả ok', async () => {
    const { d } = deps(OK);
    const order: string[] = [];
    d.listModels.mockImplementation(async () => { order.push('list'); return OK; });
    d.saveKey.mockImplementation(() => { order.push('save'); });
    await connect('openai', NEW, d);
    expect(order).toEqual(['list', 'save']);
  });

  it('key sai: không lưu, giữ key cũ, hint là của key cũ', async () => {
    const { d, store } = deps(AUTH, { saved: OLD });
    const r = await connect('openai', NEW, d);
    expect(r).toEqual({ ok: false, kind: 'auth', status: 401, hint: '••••1111' });
    expect(d.saveKey).not.toHaveBeenCalled();
    expect(store.get('openai')).toBe(OLD);
  });

  it('newKey rỗng: dùng key đã lưu, không ghi lại', async () => {
    const { d } = deps(OK, { saved: OLD });
    const r = await connect('openai', '   ', d);
    expect(d.listModels).toHaveBeenCalledWith('openai', OLD);
    expect(d.saveKey).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: true, models: ['gpt-4o', 'gpt-4o-mini'], hint: '••••1111', stored: true });
  });

  it('không có key mới lẫn key đã lưu: trả nokey, không gọi API', async () => {
    const { d } = deps(OK);
    expect(await connect('openai', undefined, d)).toEqual({ ok: false, kind: 'nokey', hint: '' });
    expect(d.listModels).not.toHaveBeenCalled();
  });

  it('provider không hợp lệ: unsupported, không đọc key', async () => {
    const { d } = deps(OK);
    expect(await connect(42, NEW, d)).toEqual({ ok: false, kind: 'unsupported', hint: '' });
    expect(d.readKey).not.toHaveBeenCalled();
  });

  it('kết quả không bao giờ chứa key (thành công lẫn thất bại)', async () => {
    for (const result of [OK, AUTH, { ok: false, kind: 'net' } as ListResult]) {
      const { d } = deps(result, { saved: OLD });
      const json = JSON.stringify(await connect('openai', NEW, d));
      expect(json).not.toContain(NEW);
      expect(json).not.toContain(OLD);
      expect(json).not.toContain('sk-');
    }
  });

  it('key ngắn hơn 8 ký tự: hint không lộ ký tự nào', async () => {
    const { d } = deps(OK);
    const r = await connect('openai', 'abc1234', d);
    expect(r.hint).toBe('••••');
    expect(keyHint('abc1234')).toBe('••••');
    expect(keyHint('abcd1234')).toBe('••••1234');
    expect(keyHint('')).toBe('');
  });

  it('canEncrypt false: không lưu, báo stored=false, hint theo key cũ', async () => {
    const { d, store } = deps(OK, { saved: undefined, canEncrypt: false });
    const r = await connect('openai', NEW, d);
    expect(d.saveKey).not.toHaveBeenCalled();
    expect(store.has('openai')).toBe(false);
    expect(r).toEqual({ ok: true, models: ['gpt-4o', 'gpt-4o-mini'], hint: '', stored: false });
  });

  it('saveKey ném lỗi: vẫn trả model, stored=false', async () => {
    const { d } = deps(OK, { saved: OLD });
    d.saveKey.mockImplementation(() => { throw new Error('encrypt failed'); });
    const r = await connect('openai', NEW, d);
    expect(r).toEqual({ ok: true, models: ['gpt-4o', 'gpt-4o-mini'], hint: '••••1111', stored: false });
  });
});
