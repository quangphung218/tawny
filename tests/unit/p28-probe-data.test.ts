import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { save } from '../../src/data/save';
import { blank, DEFAULT_SETTINGS, fresh, load, STORE_KEY } from '../../src/data/store';
import type { Note, TranscriptLine } from '../../src/data/types';

/* P28 (review bản 0.1): đo và ghi lại HÀNH VI HIỆN TẠI của tầng lưu dữ liệu. Test xanh nghĩa là lỗi vẫn còn,
   không phải là hành vi đúng. Báo cáo: docs/reports/p28/du-lieu.md. */

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const quota = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
const errorToasts = () => document.querySelectorAll('#toast-root .toast-error');

const WORDS = ['chúng', 'ta', 'sẽ', 'chốt', 'kế', 'hoạch', 'phát', 'hành', 'bản', 'thử', 'nghiệm', 'trong', 'tuần', 'này', 'nhé', 'anh', 'em', 'cần', 'kiểm', 'tra', 'lại', 'số', 'liệu', 'doanh', 'thu', 'quý', 'ba', 'và', 'gửi', 'khách', 'hàng'];
/** Lời thoại cỡ cuộc họp 60 phút: 600 câu × 15 từ = 9.000 từ, ba người nói, mỗi câu cách 6 giây. */
function meeting(i: number): Note {
  const transcript: TranscriptLine[] = [];
  for (let l = 0; l < 600; l++) {
    const text = Array.from({ length: 15 }, (_, w) => WORDS[(i + l * 7 + w * 3) % WORDS.length]).join(' ');
    transcript.push([['me', 'p1', 'p2'][l % 3], text, l * 6]);
  }
  return {
    id: `n-p28-${i}`, title: `Họp dự án số ${i}`, date: '2026-10-01', start: '09:00', end: '10:00', calendar: false,
    attendees: ['me', 'p1', 'p2'], folder: '', tags: ['dự án'], template: 'general', duration: 3600, tsource: 'whisper-local',
    raw: 'Ghi chú tay: chốt lịch phát hành, kiểm tra số liệu quý ba, gửi khách hàng bản thử nghiệm.',
    transcript,
    enhanced: { summary: 'Nhóm chốt kế hoạch phát hành bản thử nghiệm trong tuần này.', points: ['Chốt lịch phát hành', 'Kiểm tra số liệu quý ba'], decisions: ['Phát hành thứ Sáu'], actions: [{ text: 'Gửi khách hàng bản thử nghiệm', owner: 'me', done: false }], questions: [] },
  };
}
function bigState(count: number) {
  const s = migrate(blank());
  s.settings.onboarded = true;
  s.notes = Array.from({ length: count }, (_, i) => meeting(i));
  return s;
}
const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2; };

beforeEach(() => { save(); mem.clear(); mountApp(); });
afterEach(() => { vi.restoreAllMocks(); replaceState(migrate(blank())); });

describe('P28 · kích thước JSON và thời gian save()', () => {
  // Chromium/Electron: 10 MiB mỗi origin, tính theo UTF-16 (2 byte/ký tự), nên khoảng 5,24 triệu ký tự.
  const LIMIT_CHARS = 5 * 1024 * 1024;
  const perNote = JSON.stringify(meeting(0)).length;
  /** Trung vị 20 lần save() với `count` ghi chú 60 phút; trả số ký tự JSON đã ghi. */
  function measure(count: number, label: string) {
    replaceState(bigState(count));
    const times: number[] = [];
    for (let k = 0; k < 20; k++) { const t0 = performance.now(); save(); times.push(performance.now() - t0); }
    const chars = mem.get(STORE_KEY)!.length;
    console.log(`[P28] ${label}${count} ghi chú: JSON ${chars} ký tự (${(chars / 1e6).toFixed(2)} triệu), save() trung vị ${median(times).toFixed(1)} ms / 20 lần, vượt 5,24 triệu ký tự: ${chars > LIMIT_CHARS ? 'có' : 'không'}`);
    // save() ghi lại toàn bộ state mỗi lần gọi (mỗi phím gõ ở tiêu đề, ghi chú tay, tóm tắt)
    expect(chars).toBeGreaterThan(perNote * count);
    return chars;
  }

  it('đo 50/100/200/500 ghi chú, mỗi ghi chú lời thoại 60 phút', () => {
    console.log(`[P28] một ghi chú 60 phút: ${perNote} ký tự JSON, ~${Math.floor(LIMIT_CHARS / perNote)} cuộc họp là chạm 5,24 triệu ký tự`);
    for (const count of [50, 100, 200, 500]) measure(count, '');
  }, 120_000);

  it('đo theo cỡ lưu được: JSON khoảng 1, 2,5 và 4,5 triệu ký tự', () => {
    for (const target of [1e6, 2.5e6, 4.5e6]) {
      const chars = measure(Math.round(target / perNote), `~${target / 1e6} triệu ký tự: `);
      // cỡ này vẫn nằm dưới trần localStorage, app thật lưu được
      expect(chars).toBeLessThan(LIMIT_CHARS);
    }
  }, 120_000);
});

describe('P28 · load() với dữ liệu hỏng', () => {
  function userData() {
    const s: any = clone(migrate(blank()));
    s.settings.onboarded = true; s.settings.name = 'Lan';
    s.notes = [{ ...meeting(1), title: 'Họp quan trọng của Lan' }];
    return s;
  }

  it('JSON hỏng: thay bằng dữ liệu mẫu, chuỗi cũ giữ ở khoá -corrupt-<ts>', () => {
    const good = JSON.stringify(userData());
    const broken = good.slice(0, good.length - 20); // ghi bị cắt giữa chừng
    mem.set(STORE_KEY, broken);
    const s = load();
    // lỗi P28: dữ liệu hỏng bị bỏ lặng lẽ, người dùng thấy ghi chú mẫu, không có thông báo
    expect(s.notes.map(n => n.id)).toEqual(fresh().notes.map(n => n.id));
    // Dữ liệu mẫu đặt tên theo ngôn ngữ giao diện (fresh()), không lấy DEFAULT_SETTINGS.name
    expect(s.settings.name).toBe(fresh().settings.name);
    // Đã sửa (review 2026-10-20 #5): chuỗi gốc được chép sang khoá dự phòng trước khi khoá chính bị ghi đè
    expect(mem.get(STORE_KEY)).not.toContain('Họp quan trọng của Lan');
    const backup = [...mem.keys()].filter(k => k !== STORE_KEY);
    expect(backup).toHaveLength(1);
    expect(backup[0].startsWith(`${STORE_KEY}-corrupt-`)).toBe(true);
    expect(mem.get(backup[0])).toBe(broken);
  });

  it('thiếu templates: giữ ghi chú của người dùng, thêm lại mẫu có sẵn', () => {
    const d = userData(); delete d.templates;
    mem.set(STORE_KEY, JSON.stringify(d));
    const s = load();
    // Đã sửa (review 2026-10-20, kế hoạch D1): chỉ bổ sung TEMPLATES, ghi chú, tên và cài đặt giữ nguyên
    expect(s.notes.map(n => n.title)).toEqual(['Họp quan trọng của Lan']);
    expect(s.settings.name).toBe('Lan');
    expect(s.templates.length).toBeGreaterThan(0);
  });

  it('thiếu settings: load() dùng cài đặt mặc định, giữ ghi chú của người dùng', () => {
    const d = userData(); delete d.settings; delete d.schemaVersion;
    mem.set(STORE_KEY, JSON.stringify(d));
    // Đã sửa (review 2026-10-20 #5): migrate() nằm trong try, settings thiếu thì lấy mặc định
    const s = load();
    expect(s.notes.map(n => n.title)).toEqual(['Họp quan trọng của Lan']);
    expect(s.settings.theme).toBe('system');
  });

  it('migrate() chạy lại không đổi gì; dữ liệu bản mới hơn giữ nguyên', () => {
    const once = migrate(clone(fresh()));
    expect(migrate(clone(once))).toEqual(once);
    const newer: any = { ...clone(once), schemaVersion: DATA_VERSION + 1, extra: 1 };
    expect(migrate(clone(newer))).toEqual(newer);
  });

  it('DEFAULT_SETTINGS vẫn là dữ liệu prototype', () => {
    // lỗi P28: tên mẫu và tích hợp mô phỏng bật sẵn, còn nguyên sau Xoá toàn bộ dữ liệu (blank())
    expect(DEFAULT_SETTINGS.name).toBe('Tuấn Anh');
    expect(DEFAULT_SETTINGS.calendars.google).toBe(true);
    expect(DEFAULT_SETTINGS.integrations).toMatchObject({ slack: true, email: true });
    expect(blank().settings.integrations).toMatchObject({ slack: true, email: true });
  });
});

describe('P28 · bộ nhớ đầy', () => {
  it('save(): báo một lần, state trong RAM còn, bản đã lưu đứng yên ở lần cuối', () => {
    replaceState(bigState(1));
    save();
    const before = mem.get(STORE_KEY);
    vi.spyOn(localStorage, 'setItem').mockImplementation(quota);
    for (let k = 0; k < 10; k++) { state.notes[0].raw += ' thêm'; save(); }
    expect(errorToasts()).toHaveLength(1);
    expect(state.notes[0].raw.endsWith(' thêm'.repeat(10))).toBe(true);
    // lỗi P28: sau toast 8 giây không còn dấu hiệu nào; đóng app là mất mọi thay đổi từ lần lưu cuối
    expect(mem.get(STORE_KEY)).toBe(before);
  });

  it('load(): ghi lại khi bộ nhớ đầy thì im lặng, không toast', () => {
    mem.set(STORE_KEY, JSON.stringify(migrate(fresh())));
    vi.spyOn(localStorage, 'setItem').mockImplementation(quota);
    expect(() => load()).not.toThrow();
    expect(errorToasts()).toHaveLength(0);
  });
});
