import { mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState } from '../../src/core/state';
import { DATA_VERSION } from '../../src/data/migrate';
import { TEMPLATES } from '../../src/data/sample';
import { announceStoreIssue, save } from '../../src/data/save';
import { blank, clearStoreIssue, fresh, load, STORE_KEY, storeIssue } from '../../src/data/store';

/* Dữ liệu lưu bị hỏng (review 2026-10-20 #5, kế hoạch P28 D1/D2): giữ bản cũ ở khoá dự phòng trước khi ghi đè,
   không chép được (bộ nhớ đầy) thì không ghi đè và không lưu gì cho tới khi người dùng xử lý. */

const backups = () => [...mem.keys()].filter(k => k.startsWith(`${STORE_KEY}-corrupt-`));
const note = (id: string, title: string) => ({ id, title, date: '2026-10-01', transcript: [], raw: '', attendees: ['me'], tags: [] });
/** localStorage đầy với mọi khoá dự phòng -corrupt-: khoá chính vẫn ghi được */
function fullForBackup() {
  vi.spyOn(localStorage, 'setItem').mockImplementation((k: string, v: string) => {
    if (k.includes('-corrupt-')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    mem.set(k, String(v));
  });
}

beforeEach(() => { mem.clear(); mountApp(); clearStoreIssue(); });
afterEach(() => { clearStoreIssue(); vi.restoreAllMocks(); });

describe('load với dữ liệu hỏng', () => {
  it('JSON bị cắt dở: chép chuỗi cũ sang khoá -corrupt-<ts> rồi mới dùng dữ liệu mẫu', () => {
    const raw = '{"notes":[{"id":"n1","title":"Họp thật"';
    mem.set(STORE_KEY, raw);
    const s = load();
    expect(s.notes.length).toBe(9);
    expect(backups()).toHaveLength(1);
    expect(mem.get(backups()[0])).toBe(raw);
    expect(storeIssue).toMatchObject({ kind: 'backup', key: backups()[0] });
  });

  it('thiếu notes: cũng giữ bản cũ', () => {
    const raw = JSON.stringify({ templates: [] });
    mem.set(STORE_KEY, raw);
    load();
    expect(backups().map(k => mem.get(k))).toEqual([raw]);
  });

  it('thiếu templates: bổ sung mẫu có sẵn, giữ ghi chú, không cần sao lưu', () => {
    mem.set(STORE_KEY, JSON.stringify({ notes: [note('n1', 'Họp thật')], settings: { ...blank().settings, name: 'Lan' } }));
    const s = load();
    expect(s.notes.map(n => n.id)).toEqual(['n1']);
    expect(s.settings.name).toBe('Lan');
    expect(s.templates.map(t => t.id)).toEqual(TEMPLATES.map(t => t.id));
    expect(backups()).toHaveLength(0);
    expect(storeIssue.kind).toBe('templates');
  });

  it('có notes, templates mà thiếu settings: không ném lỗi, giữ ghi chú thật, dùng cài đặt mặc định', () => {
    mem.set(STORE_KEY, JSON.stringify({ notes: [note('n1', 'Họp thật')], templates: [{ id: 'general', name: 'Chung', sections: [] }] }));
    const s = load();
    expect(s.notes.map(n => n.id)).toEqual(['n1']);
    expect(s.settings.theme).toBe('system');
    expect((s as any).schemaVersion).toBe(DATA_VERSION);
    expect(backups()).toHaveLength(0);
  });

  it('migrate lỗi: giữ bản cũ, mở dữ liệu trắng (không nạp ghi chú mẫu)', () => {
    // recording là số: v0 → v1 dùng toán tử in trên số nên ném TypeError
    const raw = JSON.stringify({ notes: [note('n1', 'Họp thật')], templates: [], settings: { recording: 5 } });
    mem.set(STORE_KEY, raw);
    const s = load();
    expect(s.notes).toEqual([]);
    expect(s.settings.onboarded).toBe(false);
    expect(backups().map(k => mem.get(k))).toEqual([raw]);
    expect(storeIssue.kind).toBe('backup');
  });

  it('dữ liệu tốt hoặc chưa có thì không tạo khoá dự phòng, không báo gì', () => {
    load();
    load();
    expect(backups()).toHaveLength(0);
    expect(storeIssue.kind).toBe('');
  });
});

describe('bộ nhớ đầy, không sao lưu được dữ liệu hỏng', () => {
  it('không ghi đè khoá chính, save() không ghi gì cho tới khi xử lý', () => {
    const raw = '{"notes":[{"id":"n1","title":"Họp thật"';
    mem.set(STORE_KEY, raw); fullForBackup();
    load();
    expect(mem.get(STORE_KEY)).toBe(raw);
    expect(storeIssue.kind).toBe('blocked');
    save();
    expect(mem.get(STORE_KEY)).toBe(raw);
    // Người dùng chọn Đặt lại hay Xoá toàn bộ dữ liệu: bỏ chặn rồi mới lưu
    clearStoreIssue(); replaceState(fresh()); save();
    expect(mem.get(STORE_KEY)).not.toBe(raw);
  });
});

describe('báo người dùng một dòng lúc mở app', () => {
  it.each([
    ['backup', 'Your note data was damaged'],
    ['templates', 'Missing note templates were added back'],
    ['blocked', 'Saving is paused'],
  ] as const)('%s', (kind, text) => {
    storeIssue.kind = kind; storeIssue.key = `${STORE_KEY}-corrupt-1`;
    announceStoreIssue();
    expect(toasts().filter(t => t.includes(text))).toHaveLength(1);
  });

  it('không có sự cố thì không báo', () => {
    announceStoreIssue();
    expect(toasts()).toHaveLength(0);
  });
});

describe('blank: máy mới cài', () => {
  it('ngôn ngữ cuộc họp mặc định tự nhận dạng, không theo ngôn ngữ giao diện', () => {
    expect(blank().settings.language).toBe('auto');
  });
});
