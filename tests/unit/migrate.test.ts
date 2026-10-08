import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultDetect, defaultRecCfg } from '../../src/config/defaults';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { fresh, load, STORE_KEY } from '../../src/data/store';

// Node 22+ có localStorage riêng (cần --localstorage-file), đè lên bản của jsdom. Dùng kho tạm trong bộ nhớ.
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => { mem.set(k, String(v)); },
  removeItem: (k: string) => { mem.delete(k); },
  clear: () => mem.clear(),
});

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** Dữ liệu kiểu cũ của prototype: không schemaVersion, thiếu detect/privacy, model đám mây, chưa có cờ autoV2. */
function oldData() {
  const s: any = clone(fresh());
  s.notes[0].title = 'Ghi chú của tôi';
  s.notes.push({ ...clone(s.notes[4]), id: 'n-mine', date: '2026-09-01' });
  delete s.settings.theme;
  delete s.settings.autoV2;
  s.settings.autoEnhance = false;
  s.settings.onboarded = true;
  s.settings.recording = { quality: 'high', micId: 'usb-1' };
  s.settings.ai = { stt: { provider: 'deepgram', model: 'nova-3', key: 'k1', endpoint: '' }, llm: { provider: 'openai', model: 'gpt-4.1', key: 'k2', endpoint: '' } };
  return s;
}

describe('data/migrate', () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-02T13:45:00')); });
  afterEach(() => { vi.useRealTimers(); });

  it('v0 → v1 gom các bước nâng cấp cũ', () => {
    const before = oldData();
    const s = migrate(clone(before));
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(s.notes).toEqual(before.notes);
    expect(s.templates).toEqual(before.templates);
    const st = s.settings;
    expect(st.theme).toBe('system');
    expect(st.recording).toEqual({ ...defaultRecCfg(), quality: 'high', micId: 'usb-1' });
    expect(st.privacy).toEqual({ localOnly: true, cloudSpeech: 'ask', persistAsked: false });
    expect(st.ai!.stt).toMatchObject({ provider: 'browser', model: 'Mặc định', key: 'k1' });
    // Không còn model mặc định: chuyển về Ollama nhưng chưa chọn model
    expect(st.ai!.llm).toMatchObject({ provider: 'ollama', model: '', endpoint: 'http://localhost:11434', key: 'k2' });
    // Hồ sơ theo nhà cung cấp lấy từ cấu hình cũ, trước khi chuyển về chạy trên máy (như aiCfg của prototype)
    expect(st.ai!.profiles).toEqual({ deepgram: { model: 'nova-3', key: 'k1', endpoint: '' }, openai: { model: 'gpt-4.1', key: 'k2', endpoint: '' } });
    expect(st.ai!.status).toEqual({ stt: null, llm: null });
    expect(st.detect).toEqual(defaultDetect());
    expect(st.autoEnhance).toBe(true);
    expect(st.autoV2).toBe(true);
    expect(st.onboarded).toBe(true);
  });

  it('v0 giữ giá trị người dùng đã chọn', () => {
    const before: any = oldData();
    before.settings.theme = 'dark';
    before.settings.autoV2 = true;
    before.settings.privacy = { localOnly: false, cloudSpeech: 'always', persistAsked: true };
    before.settings.detect = { ...defaultDetect(), lead: 5, muted: ['Zoom'] };
    const st = migrate(clone(before)).settings;
    expect(st.theme).toBe('dark');
    expect(st.autoEnhance).toBe(false);
    expect(st.privacy).toEqual(before.settings.privacy);
    expect(st.ai!.llm.provider).toBe('openai'); // đã có privacy: không ép về chạy trên máy
    expect(st.detect).toMatchObject({ lead: 5, muted: ['Zoom'] });
  });

  it('v0: danh sách đã Bỏ qua của ngày khác được làm mới, của hôm nay thì giữ', () => {
    const a: any = oldData(); a.settings.detect = { ...defaultDetect(), dismissed: { date: '2026-10-01', ids: ['n-retro'] } };
    expect(migrate(a).settings.detect!.dismissed).toEqual({ date: '2026-10-02', ids: [] });
    const b: any = oldData(); b.settings.detect = { ...defaultDetect(), dismissed: { date: '2026-10-02', ids: ['n-standup-0210'] } };
    expect(migrate(b).settings.detect!.dismissed).toEqual({ date: '2026-10-02', ids: ['n-standup-0210'] });
  });

  it('dữ liệu đã ở phiên bản mới thì không đổi', () => {
    const v1 = migrate(oldData());
    const again = migrate(clone(v1));
    expect(again).toEqual(v1);
    // Không chạy lại migration cũ dù có trường trông như dữ liệu cũ
    const odd: any = clone(v1); odd.settings.autoV2 = false; odd.settings.autoEnhance = false; delete odd.settings.detect;
    expect(migrate(clone(odd))).toEqual(odd);
  });

  it('dữ liệu từ phiên bản mới hơn giữ nguyên', () => {
    const future: any = { ...clone(fresh()), schemaVersion: DATA_VERSION + 5 };
    expect(migrate(clone(future))).toEqual(future);
  });
});

describe('data/store: load() nâng cấp rồi lưu', () => {
  beforeEach(() => { localStorage.clear(); });

  it('dữ liệu cũ của prototype mở lên không mất ghi chú, lưu lại kèm schemaVersion', () => {
    const before = oldData();
    localStorage.setItem(STORE_KEY, JSON.stringify(before));
    const s = load();
    expect(s.notes).toEqual(before.notes);
    expect(s.settings.onboarded).toBe(true);
    const saved = JSON.parse(localStorage.getItem(STORE_KEY)!);
    expect(saved.schemaVersion).toBe(DATA_VERSION);
    expect(saved).toEqual(JSON.parse(JSON.stringify(s)));
  });

  it('chưa có dữ liệu: dùng dữ liệu mẫu đã ở phiên bản mới', () => {
    const s = load();
    expect(s.notes.length).toBe(9);
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(s.settings.onboarded).toBe(false);
    expect(s.settings.detect).toEqual(defaultDetect());
    expect(JSON.parse(localStorage.getItem(STORE_KEY)!).schemaVersion).toBe(DATA_VERSION);
  });

  it('JSON hỏng hoặc thiếu notes/templates: như prototype, thay bằng dữ liệu mẫu', () => {
    for (const raw of ['{hỏng', 'null', '"chuỗi"', JSON.stringify({ notes: [] }), JSON.stringify({ templates: [], settings: {} })]) {
      localStorage.setItem(STORE_KEY, raw);
      const s = load();
      expect(s.notes.map(n => n.id), raw).toEqual(fresh().notes.map(n => n.id));
      expect(s.settings.onboarded).toBe(false);
      expect(JSON.parse(localStorage.getItem(STORE_KEY)!).notes.length).toBe(9);
    }
  });
});
