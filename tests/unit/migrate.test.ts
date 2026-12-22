import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultDetect, defaultRecCfg } from '../../src/config/defaults';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { fresh, load, STORE_KEY } from '../../src/data/store';
import { resetSecretsForTest } from '../../src/platform/secrets';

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
    expect(st.privacy).toEqual({ cloudSpeech: 'ask', persistAsked: false });
    // #275: không còn Chỉ trên máy, giữ nhà cung cấp đã chọn. v3: nhà cung cấp đám mây chưa từng kết nối thật thì không có model
    expect(st.ai!.stt).toMatchObject({ provider: 'deepgram', model: '' });
    expect(st.ai!.llm).toMatchObject({ provider: 'openai', model: '' });
    // Hồ sơ theo nhà cung cấp lấy từ cấu hình cũ (như aiCfg của prototype)
    expect(st.ai!.profiles).toEqual({ deepgram: { model: '', key: 'k1', endpoint: '' }, openai: { model: '', key: 'k2', endpoint: '' } });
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
    before.settings.privacy = { cloudSpeech: 'always', persistAsked: true };
    before.settings.detect = { ...defaultDetect(), lead: 5, muted: ['Zoom'] };
    const st = migrate(clone(before)).settings;
    expect(st.theme).toBe('dark');
    expect(st.autoEnhance).toBe(false);
    expect(st.privacy).toEqual(before.settings.privacy);
    expect(st.ai!.llm.provider).toBe('openai'); // đã có privacy: không ép về chạy trên máy
    expect(st.detect).toMatchObject({ lead: 5, choices: { Zoom: 'never' } });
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

  describe('v2 → v3: bỏ kết nối mô phỏng', () => {
    /** Dữ liệu v2 của bản có kết nối mô phỏng: Google "đã kết nối" với sim:true, model gemini-2.5-pro tự điền */
    function v2Sim() {
      const s: any = migrate(clone(fresh())); s.schemaVersion = 2;
      const sim = { ok: true, sim: true, models: ['gemini-2.5-pro', 'gemini-2.5-flash'], at: 1 };
      s.settings.ai = {
        ...s.settings.ai,
        stt: { provider: 'deepgram', model: 'nova-3', key: '', endpoint: '' },
        llm: { ...s.settings.ai.llm, provider: 'gemini', model: 'gemini-2.5-pro', chat: { on: true, model: 'gemini-2.5-flash' } },
        profiles: { gemini: { model: 'gemini-2.5-pro', endpoint: '' }, deepgram: { model: 'nova-3', endpoint: '' }, ollama: { model: 'qwen2.5:7b', endpoint: '' } },
        pstatus: { gemini: sim, deepgram: { ok: true, sim: true, models: ['nova-3'] }, ollama: { ok: false, error: 'x' } },
        status: { stt: { ok: true, sim: true }, llm: sim },
      };
      return s;
    }
    afterEach(() => { delete (window as any).tawny; resetSecretsForTest(); });

    it('trạng thái sim:true bị xoá (về Chưa kết nối), model gemini-2.5-pro tự điền thành rỗng', () => {
      const ai: any = migrate(v2Sim()).settings.ai;
      expect(ai.pstatus.gemini).toBeUndefined();
      expect(ai.pstatus.deepgram).toBeUndefined();
      expect(ai.pstatus.ollama).toEqual({ ok: false, error: 'x' });
      expect(ai.status).toEqual({ stt: null, llm: null });
      expect(ai.llm).toMatchObject({ provider: 'gemini', model: '' });
      expect(ai.llm.chat).toEqual({ on: false, model: '' });
      expect(ai.stt).toMatchObject({ provider: 'deepgram', model: '' });
      expect(ai.profiles.gemini.model).toBe('');
      expect(ai.profiles.deepgram.model).toBe('');
      expect(ai.profiles.ollama.model).toBe('');
      expect(JSON.stringify(ai)).not.toContain('"sim"');
    });

    it('model người dùng tự gõ của nhà cung cấp đám mây chưa kết nối thật cũng bỏ; đã kết nối thật thì giữ', () => {
      const s = v2Sim();
      s.settings.ai.llm.model = 'gemini-exp-tự-gõ'; s.settings.ai.profiles.gemini.model = 'gemini-exp-tự-gõ';
      s.settings.ai.profiles.anthropic = { model: 'claude-x', endpoint: '' };
      s.settings.ai.pstatus.anthropic = { ok: true, models: ['claude-x'], at: 2 };
      const ai: any = migrate(s).settings.ai;
      expect(ai.llm.model).toBe('');
      expect(ai.profiles.gemini.model).toBe('');
      expect(ai.profiles.anthropic.model).toBe('claude-x');
      expect(ai.pstatus.anthropic).toEqual({ ok: true, models: ['claude-x'], at: 2 });
    });

    it('key google-stt bị xoá khỏi Keychain, hồ sơ và trạng thái google-stt cũng xoá', () => {
      const chain = new Map([['google-stt', 'AIza-stt-1234'], ['gemini', 'AIza-llm-5678']]);
      const secrets = {
        available: () => true,
        has: (id: string) => ({ has: chain.has(id), hint: '' }),
        set: vi.fn((id: string, v: string) => { chain.set(id, v); return true; }),
        delete: vi.fn((id: string) => { chain.delete(id); }),
      };
      (window as any).tawny = { platform: 'darwin', secrets };
      resetSecretsForTest();
      const s = v2Sim();
      s.settings.ai.stt = { provider: 'google-stt', model: 'chirp_2', key: '', endpoint: '' };
      s.settings.ai.profiles['google-stt'] = { model: 'chirp_2', endpoint: '' };
      s.settings.ai.pstatus['google-stt'] = { ok: false, error: 'x' };
      const ai: any = migrate(s).settings.ai;
      expect(secrets.delete).toHaveBeenCalledWith('google-stt');
      expect(chain.has('google-stt')).toBe(false);
      expect(chain.get('gemini')).toBe('AIza-llm-5678');
      expect(ai.profiles['google-stt']).toBeUndefined();
      expect(ai.pstatus['google-stt']).toBeUndefined();
      expect(ai.stt).toMatchObject({ provider: 'browser', model: 'Mặc định' });
    });

    it('bản web: key google-stt nằm trong hồ sơ cũng bị xoá', () => {
      const s = v2Sim();
      s.settings.ai.profiles['google-stt'] = { model: 'chirp_2', key: 'AIza-web-stt-9999', endpoint: '' };
      const ai: any = migrate(s).settings.ai;
      expect(ai.profiles['google-stt']).toBeUndefined();
      expect(JSON.stringify(ai)).not.toContain('AIza-web-stt-9999');
    });
  });

  describe('v5 → v6: tự dừng khi im lặng theo mặc định mới 15 phút', () => {
    function v5(silenceMin?: number) {
      const s: any = migrate(clone(fresh())); s.schemaVersion = 5;
      if (silenceMin === undefined) delete s.settings.recording; else s.settings.recording.silenceMin = silenceMin;
      return s;
    }

    it('máy đang để 10 phút (mặc định cũ) chuyển sang 15', () => {
      const s = migrate(v5(10));
      expect(s.schemaVersion).toBe(DATA_VERSION);
      expect(s.settings.recording.silenceMin).toBe(15);
    });

    it.each([0, 5, 15, 30])('mức %i người dùng đã chọn giữ nguyên', m => {
      expect(migrate(v5(m)).settings.recording.silenceMin).toBe(m);
    });

    it('dữ liệu không có nhóm ghi âm thì không lỗi', () => {
      const s = migrate(v5());
      expect(s.schemaVersion).toBe(DATA_VERSION);
      expect(s.settings.recording).toBeUndefined();
    });

    it('chỉ chuyển một lần: đã ở v6 mà chọn lại 10 phút thì giữ', () => {
      const s: any = migrate(v5(10)); s.settings.recording.silenceMin = 10;
      expect(migrate(s).settings.recording.silenceMin).toBe(10);
    });
  });

  describe('v13 → v14 (#288): bốn dòng tự phát hiện thành một công tắc và lựa chọn theo app', () => {
    const OLD = { calendar: true, lead: 15, apps: true, micSwitch: true, muted: [] as string[], popup: true };
    const up = (detect: any) => { const s: any = migrate(clone(fresh())); s.schemaVersion = 13; s.settings.detect = detect; return migrate(s).settings.detect as any; };
    it('mặc định cũ thành mặc định mới, không còn trường cũ', () => { expect(up({ ...OLD })).toEqual(defaultDetect()); });
    it('Không hỏi với → Không ghi, bỏ phần đoán trong ngoặc của tên trình duyệt (cả tiếng Việt và tiếng Anh)', () => {
      expect(up({ ...OLD, muted: ['Zoom', 'Google Chrome (có thể là Google Meet)', 'Safari (maybe Google Meet)', 3, ''] }).choices)
        .toEqual({ Zoom: 'never', 'Google Chrome': 'never', Safari: 'never' });
    });
    it('tắt App họp dùng micro → tắt công tắc; tắt nhắc theo lịch → Không ghi với cuộc họp trong lịch', () => {
      expect(up({ ...OLD, apps: false }).on).toBe(false);
      expect(up({ ...OLD, calendar: false })).toMatchObject({ on: true, choices: { calendar: 'never' } });
    });
    it('tắt popup nổi giữ nguyên (nay là thông báo macOS), giữ số phút, micro mới và cuộc họp đã Bỏ qua', () => {
      const dismissed = { date: '2026-10-02', ids: ['c1'] };
      expect(up({ ...OLD, popup: false, lead: 5, micSwitch: false, dismissed })).toEqual({ on: true, choices: {}, popup: false, lead: 5, micSwitch: false, dismissed });
    });
    it('chạy đúng một lần: lựa chọn đổi sau đó thì giữ', () => {
      const s: any = migrate(clone(fresh())); s.settings.detect = { ...defaultDetect(), on: false, choices: { Zoom: 'always' } };
      expect(migrate(clone(s)).settings.detect).toEqual(s.settings.detect);
    });
    it('thiếu nhóm detect thì không lỗi', () => { expect(up(undefined)).toBeUndefined(); });
  });

  describe('v12 → v13 (#284): Chỉ micro mặc định cũ đổi sang Micro và âm thanh máy', () => {
    const os = (platform: string) => { (window as any).tawny = { platform }; };
    afterEach(() => { delete (window as any).tawny; });
    function v12(source: string, lastOk?: any) {
      const s: any = migrate(clone(fresh())); s.schemaVersion = 12; Object.assign(s.settings.recording, { source, lastOk }); return s;
    }
    it.each(['darwin', 'win32'])('%s: mic chưa chọn trong hộp kiểm tra thì đổi', platform => {
      os(platform);
      expect(migrate(v12('mic')).settings.recording!.source).toBe('mic-tab');
      expect(migrate(v12('mic', { micId: 'default', source: 'mic-tab', at: 1 })).settings.recording!.source).toBe('mic-tab');
    });
    it('đã bấm Bắt đầu ở hộp kiểm tra với Chỉ micro chọn sẵn: vẫn đổi, và hộp kiểm tra hiện lại', () => {
      os('darwin');
      const s = migrate(v12('mic', { micId: 'default', source: 'mic', at: 1 }));
      expect(s.settings.recording!.source).toBe('mic-tab');
      expect(s.settings.recording!.lastOk.source).toBe('mic');
    });
    it('chạy đúng một lần: đổi lại Chỉ micro sau đó thì giữ', () => {
      os('darwin');
      const s: any = migrate(v12('mic')); s.settings.recording.source = 'mic';
      expect(migrate(s).settings.recording!.source).toBe('mic');
    });
    it('bản web và Linux giữ mic', () => {
      expect(migrate(v12('mic')).settings.recording!.source).toBe('mic');
      os('linux');
      expect(migrate(v12('mic')).settings.recording!.source).toBe('mic');
    });
    it('cài mới: macOS, Windows mic-tab; web, Linux mic', () => {
      expect(defaultRecCfg().source).toBe('mic');
      os('linux'); expect(defaultRecCfg().source).toBe('mic');
      os('win32'); expect(defaultRecCfg().source).toBe('mic-tab');
      os('darwin'); expect(defaultRecCfg().source).toBe('mic-tab');
    });
  });

  describe('v9 → v10 (#155): bỏ settings.integrations của prototype', () => {
    it('dữ liệu cũ có integrations thì bỏ, cài đặt khác giữ nguyên', () => {
      const s: any = migrate(clone(fresh())); s.schemaVersion = 9;
      s.settings.integrations = { slack: true, notion: false, email: true }; s.settings.autoEnhance = false;
      const m: any = migrate(s);
      expect(m.schemaVersion).toBe(DATA_VERSION);
      expect(m.settings).not.toHaveProperty('integrations');
      expect(m.settings.autoEnhance).toBe(false);
    });
    it('dữ liệu không có settings thì không lỗi', () => {
      expect(() => migrate({ notes: [], templates: [], schemaVersion: 9 })).not.toThrow();
    });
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

  it('JSON hỏng hoặc thiếu notes: như prototype, thay bằng dữ liệu mẫu', () => {
    for (const raw of ['{hỏng', 'null', '"chuỗi"', JSON.stringify({ templates: [], settings: {} })]) {
      localStorage.setItem(STORE_KEY, raw);
      const s = load();
      expect(s.notes.map(n => n.id), raw).toEqual(fresh().notes.map(n => n.id));
      expect(s.settings.onboarded).toBe(false);
      expect(JSON.parse(localStorage.getItem(STORE_KEY)!).notes.length).toBe(9);
    }
  });

  it('chỉ thiếu templates: giữ ghi chú, thêm lại mẫu có sẵn (kế hoạch P28 D1)', () => {
    localStorage.setItem(STORE_KEY, JSON.stringify({ notes: [] }));
    const s = load();
    expect(s.notes).toEqual([]);
    expect(s.templates.length).toBeGreaterThan(0);
  });
});
