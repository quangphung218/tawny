import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { fresh } from '../../src/data/store';
import { deleteKey, getKey, keysInKeychain, resetSecretsForTest, setKey } from '../../src/platform/secrets';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** window.cuNot.secrets giả: Keychain là một Map trong bộ nhớ */
function mockBridge(available = true, setOk = true) {
  const chain = new Map<string, string>();
  const secrets = {
    available: vi.fn(() => available),
    get: vi.fn((id: string) => chain.get(id) || ''),
    set: vi.fn((id: string, v: string) => { if (!setOk) return false; chain.set(id, v); return true; }),
    delete: vi.fn((id: string) => { chain.delete(id); }),
  };
  (window as any).cuNot = { platform: 'darwin', askMicrophone: async () => true, secrets };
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
    ollama: { model: 'qwen2.5:7b', key: '', endpoint: 'http://localhost:11434' },
  };
  s.settings.ai.stt = { provider: 'deepgram', model: 'nova-3', key: 'dg-key', endpoint: '' };
  s.settings.ai.llm = { ...s.settings.ai.llm, provider: 'anthropic', model: 'claude-sonnet-5-5', key: 'sk-ant-only-in-slot' };
  return s;
}

afterEach(() => { delete (window as any).cuNot; resetSecretsForTest(); });

describe('platform/secrets: bản web (không có window.cuNot)', () => {
  beforeEach(() => resetSecretsForTest());

  it('giữ key trong settings.ai.profiles như cũ', () => {
    const profiles: any = { openai: { model: 'gpt-4.1' } };
    expect(keysInKeychain()).toBe(false);
    setKey(profiles, 'openai', 'sk-1');
    expect(profiles.openai).toEqual({ model: 'gpt-4.1', key: 'sk-1' });
    expect(getKey(profiles, 'openai')).toBe('sk-1');
    expect(getKey(profiles, 'gemini')).toBe('');
    deleteKey(profiles, 'openai');
    expect(profiles.openai).toEqual({ model: 'gpt-4.1' });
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
    expect(getKey(profiles, 'openai')).toBe('sk-1');
    expect(JSON.stringify(profiles)).not.toContain('sk-1');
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
    expect(getKey(profiles, 'gemini')).toBe('');
  });

  it('không mã hoá được: giữ key trong hồ sơ để không mất', () => {
    mockBridge(true, false);
    const profiles: any = {};
    setKey(profiles, 'openai', 'sk-1');
    expect(profiles.openai.key).toBe('sk-1');
    expect(getKey(profiles, 'openai')).toBe('sk-1');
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
    expect(s.schemaVersion).toBe(2);
    expect(Object.fromEntries(chain)).toEqual({ openai: 'sk-openai', deepgram: 'dg-key', 'anthropic': 'sk-ant-only-in-slot' });
    const json = JSON.stringify(s);
    for (const k of ['sk-openai', 'dg-key', 'sk-ant-only-in-slot']) expect(json).not.toContain(k);
    expect(s.settings.ai.profiles.openai).toEqual({ model: 'gpt-4.1', endpoint: '' });
    expect(s.settings.ai.profiles.ollama).toEqual({ model: 'qwen2.5:7b', endpoint: 'http://localhost:11434' });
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

  it('web: chỉ tăng phiên bản, key giữ nguyên trong localStorage', () => {
    const before = v1WithKeys();
    const s = migrate(clone(before));
    expect(s.schemaVersion).toBe(2);
    expect(s).toEqual({ ...before, schemaVersion: 2 });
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
