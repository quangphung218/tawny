import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { fresh } from '../../src/data/store';
import { deleteKey, getWebKey, hasKey, keyHint, keyMask, keysInKeychain, resetSecretsForTest, setKey } from '../../src/platform/secrets';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** window.tawny.secrets giả: Keychain là một Map trong bộ nhớ. Như electron/main.ts, không có cách đọc key ra. */
function mockBridge(available = true, setOk = true) {
  const chain = new Map<string, string>();
  const secrets = {
    available: vi.fn(() => available),
    has: vi.fn((id: string) => { const k = chain.get(id) || ''; return { has: !!k, hint: k ? '••••' + k.slice(-4) : '' }; }),
    set: vi.fn((id: string, v: string) => { if (!setOk) return false; chain.set(id, v); return true; }),
    delete: vi.fn((id: string) => { chain.delete(id); }),
  };
  (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, secrets };
  resetSecretsForTest();
  return { chain, secrets };
}

/** Dữ liệu v1 có key dạng chữ thường trong hồ sơ và trong stt/llm */
function v1WithKeys() {
  const s: any = migrate(clone(fresh()));
  s.schemaVersion = 1;
  s.settings.ai.profiles = {
    openai: { model: 'gpt-4.1', key: 'sk-openai', endpoint: '' },
    deepgram: { model: 'nova-3', key: 'dg-key', endpoint: '' },
    // Không dùng model mặc định cũ (qwen2.5:7b): migration v3 sẽ bỏ nó vì Ollama chưa từng kết nối
    ollama: { model: 'llama3.2:3b', key: '', endpoint: 'http://localhost:11434' },
  };
  s.settings.ai.stt = { provider: 'deepgram', model: 'nova-3', key: 'dg-key', endpoint: '' };
  s.settings.ai.llm = { ...s.settings.ai.llm, provider: 'anthropic', model: 'claude-sonnet-5-5', key: 'sk-ant-only-in-slot' };
  return s;
}

afterEach(() => { delete (window as any).tawny; resetSecretsForTest(); });

describe('platform/secrets: bản web (không có window.tawny)', () => {
  beforeEach(() => resetSecretsForTest());

  it('giữ key trong settings.ai.profiles như cũ', () => {
    const profiles: any = { openai: { model: 'gpt-4.1' } };
    expect(keysInKeychain()).toBe(false);
    setKey(profiles, 'openai', 'sk-1');
    expect(profiles.openai).toEqual({ model: 'gpt-4.1', key: 'sk-1' });
    expect(getWebKey(profiles, 'openai')).toBe('sk-1');
    expect(getWebKey(profiles, 'gemini')).toBe('');
    expect(hasKey(profiles, 'openai')).toBe(true);
    expect(hasKey(profiles, 'gemini')).toBe(false);
    deleteKey(profiles, 'openai');
    expect(profiles.openai).toEqual({ model: 'gpt-4.1' });
    expect(hasKey(profiles, 'openai')).toBe(false);
  });

  it('hint chỉ có 4 ký tự cuối, ghi thành chữ; key ngắn không lộ ký tự nào', () => {
    const profiles: any = {};
    expect(keyHint(profiles, 'openai')).toBe('');
    expect(keyMask(profiles, 'openai')).toBe('');
    setKey(profiles, 'openai', 'sk-abcdef1234');
    expect(keyHint(profiles, 'openai')).toBe('Saved key ending in 1234');
    expect(keyMask(profiles, 'openai')).toBe('••••1234');
    setKey(profiles, 'openai', 'short');
    expect(keyHint(profiles, 'openai')).toBe('Key saved');
    expect(keyMask(profiles, 'openai')).toBe('••••');
  });
});

describe('platform/secrets: bản desktop (safeStorage)', () => {
  it('cất key vào Keychain, hồ sơ không còn key', () => {
    const { chain } = mockBridge();
    const profiles: any = { openai: { model: 'gpt-4.1', key: 'cũ' } };
    expect(keysInKeychain()).toBe(true);
    setKey(profiles, 'openai', 'sk-1');
    expect(chain.get('openai')).toBe('sk-1');
    expect(profiles.openai).toEqual({ model: 'gpt-4.1' });
    expect(hasKey(profiles, 'openai')).toBe(true);
    // Renderer không đọc lại được key trong Keychain, chỉ biết đã có và 4 ký tự cuối
    expect(getWebKey(profiles, 'openai')).toBe('');
    expect(JSON.stringify(profiles)).not.toContain('sk-1');
  });

  it('has/hint lấy từ Keychain, không gọi hàm đọc key', () => {
    const { secrets } = mockBridge();
    const profiles: any = {};
    expect(hasKey(profiles, 'gemini')).toBe(false);
    expect(keyHint(profiles, 'gemini')).toBe('');
    setKey(profiles, 'gemini', 'AIza-test-9876');
    expect(hasKey(profiles, 'gemini')).toBe(true);
    expect(keyHint(profiles, 'gemini')).toBe('Saved key ending in 9876');
    expect(keyMask(profiles, 'gemini')).toBe('••••9876');
    expect(secrets.has).toHaveBeenCalledWith('gemini');
    expect('get' in secrets).toBe(false);
  });

  it('key rỗng hoặc deleteKey thì xoá khỏi Keychain', () => {
    const { chain } = mockBridge();
    const profiles: any = {};
    setKey(profiles, 'openai', 'sk-1');
    setKey(profiles, 'openai', '');
    expect(chain.has('openai')).toBe(false);
    setKey(profiles, 'gemini', 'g-1');
    deleteKey(profiles, 'gemini');
    expect(chain.has('gemini')).toBe(false);
    expect(hasKey(profiles, 'gemini')).toBe(false);
  });

  it('key vẫn còn trên đĩa: deleteKey trả false', () => {
    const { secrets } = mockBridge(); expect(deleteKey({}, 'openai')).toBe(true);
    (secrets.delete as any).mockReturnValue(false); expect(deleteKey({}, 'openai')).toBe(false);
  });

  it('không mã hoá được: giữ key trong hồ sơ để không mất', () => {
    mockBridge(true, false);
    const profiles: any = {};
    setKey(profiles, 'openai', 'sk-1');
    expect(profiles.openai.key).toBe('sk-1');
    expect(getWebKey(profiles, 'openai')).toBe('sk-1');
    expect(hasKey(profiles, 'openai')).toBe(true);
  });

  it('safeStorage không dùng được: như bản web', () => {
    const { secrets } = mockBridge(false);
    const profiles: any = {};
    setKey(profiles, 'openai', 'sk-1');
    expect(profiles.openai.key).toBe('sk-1');
    expect(secrets.set).not.toHaveBeenCalled();
  });
});

describe('data/migrate v1 → v2: chuyển API key ra khỏi localStorage', () => {
  it(`desktop: mọi key sang Keychain, dữ liệu lưu lên phiên bản ${DATA_VERSION} không còn key dạng chữ thường`, () => {
    const { chain } = mockBridge();
    const before = v1WithKeys();
    const s: any = migrate(clone(before));
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(Object.fromEntries(chain)).toEqual({ openai: 'sk-openai', deepgram: 'dg-key', 'anthropic': 'sk-ant-only-in-slot' });
    const json = JSON.stringify(s);
    for (const k of ['sk-openai', 'dg-key', 'sk-ant-only-in-slot']) expect(json).not.toContain(k);
    // v3: nhà cung cấp đám mây chưa từng kết nối thật thì bỏ model; model của Ollama (chạy trên máy, không phải model tự điền) giữ
    expect(s.settings.ai.profiles.openai).toEqual({ model: '', endpoint: '' });
    expect(s.settings.ai.profiles.ollama).toEqual({ model: 'llama3.2:3b', endpoint: 'http://localhost:11434' });
    expect(s.settings.ai.stt).toMatchObject({ provider: 'deepgram', key: '' });
    expect(s.settings.ai.llm).toMatchObject({ provider: 'anthropic', key: '' });
    // Phần khác giữ nguyên
    expect(s.notes).toEqual(before.notes);
    expect(s.settings.ai.llm.prompt).toBe(before.settings.ai.llm.prompt);
  });

  it('desktop: key trong Keychain đã có thì không bị bản sao ở stt/llm ghi đè', () => {
    const { chain } = mockBridge();
    chain.set('anthropic', 'sk-ant-new');
    const s: any = migrate(v1WithKeys());
    expect(chain.get('anthropic')).toBe('sk-ant-new');
    expect(s.settings.ai.llm.key).toBe('');
  });

  it('web: key giữ nguyên trong localStorage (v3 chỉ bỏ model đám mây chưa từng kết nối)', () => {
    const before: any = v1WithKeys();
    const s = migrate(clone(before));
    expect(s.schemaVersion).toBe(DATA_VERSION);
    const ai = before.settings.ai;
    ai.stt.model = ''; ai.llm.model = ''; ai.profiles.openai.model = ''; ai.profiles.deepgram.model = '';
    expect(s).toEqual({ ...before, schemaVersion: DATA_VERSION });
  });

  it('dữ liệu v0 của prototype chạy desktop đi thẳng lên v2', () => {
    const { chain } = mockBridge();
    const old: any = clone(fresh());
    old.settings.ai = { stt: { provider: 'deepgram', model: 'nova-3', key: 'k1', endpoint: '' }, llm: { provider: 'openai', model: 'gpt-4.1', key: 'k2', endpoint: '' } };
    const s: any = migrate(old);
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(Object.fromEntries(chain)).toEqual({ deepgram: 'k1', openai: 'k2' });
    expect(JSON.stringify(s)).not.toMatch(/"k[12]"/);
  });
});
