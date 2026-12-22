import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioDB } from '../../src/data/audio-db';

/* #93 vòng sửa 1: Xoá toàn bộ ở bản desktop (session.clearStorageData) đóng kết nối IndexedDB mà AudioDB đang giữ.
   AudioDB phải bỏ handle đã đóng và mở kết nối mới, không thì ghi âm, nhập file hỏng tới khi tắt app.
   jsdom không có IndexedDB: kết nối giả, đóng được từ ngoài như Chromium (có hay không bắn sự kiện close). */
class FakeDB {
  closed = false; onclose: (() => void) | null = null; onversionchange: (() => void) | null = null;
  data = new Map<string, unknown>();
  transaction = vi.fn((..._a: unknown[]) => {
    if (this.closed) throw new DOMException('The database connection is closing.', 'InvalidStateError');
    const t: any = { oncomplete: null, onerror: null };
    t.objectStore = () => ({
      put: (v: unknown, k: string) => { this.data.set(k, v); const r = { result: k }; setTimeout(() => t.oncomplete?.()); return r; },
      get: (k: string) => { const r = { result: this.data.get(k) }; setTimeout(() => t.oncomplete?.()); return r; },
    });
    return t;
  });
  close = vi.fn(() => { this.closed = true; });
  /** Đóng từ ngoài (clearStorageData): Chromium bắn close; event=false là chưa kịp bắn */
  closeFromOutside(event = true) { this.closed = true; if (event) this.onclose?.(); }
}
let opened: FakeDB[] = [];
beforeEach(() => {
  opened = []; AudioDB.db = null;
  vi.stubGlobal('indexedDB', { open: vi.fn(() => { const r: any = {}; const db = new FakeDB(); opened.push(db); setTimeout(() => { r.result = db; r.onsuccess?.(); }); return r; }) });
});
afterEach(() => { AudioDB.db = null; vi.unstubAllGlobals(); });

describe('AudioDB: kết nối bị đóng từ ngoài', () => {
  it('nhận sự kiện close: bỏ handle, lần ghi sau mở kết nối mới, không đụng kết nối cũ', async () => {
    await AudioDB.put('a', 'x' as any);
    const old = opened[0]; old.transaction.mockClear();
    old.closeFromOutside(true);
    expect(AudioDB.db).toBeNull();
    await AudioDB.put('b', 'y' as any);
    expect(old.transaction).not.toHaveBeenCalled();
    expect(opened).toHaveLength(2);
    expect(opened[1].data.get('b')).toBe('y');
  });
  it('đóng mà chưa có sự kiện close: transaction báo InvalidStateError thì mở lại một lần rồi ghi', async () => {
    await AudioDB.put('a', 'x' as any);
    opened[0].closeFromOutside(false);
    await AudioDB.put('b', 'y' as any);
    expect(opened).toHaveLength(2);
    expect(opened[1].data.get('b')).toBe('y');
    expect(await AudioDB.get('b')).toBe('y');
  });
  it('kết nối mới cũng hỏng: chỉ thử lại một lần, trả lỗi cho người gọi', async () => {
    (indexedDB.open as any).mockImplementation(() => { const r: any = {}; const db = new FakeDB(); db.closed = true; opened.push(db); setTimeout(() => { r.result = db; r.onsuccess?.(); }); return r; });
    await expect(AudioDB.put('a', 'x' as any)).rejects.toMatchObject({ name: 'InvalidStateError' });
    expect(opened).toHaveLength(2);
  });
  it('versionchange: đóng và bỏ handle', async () => {
    await AudioDB.put('a', 'x' as any);
    opened[0].onversionchange!();
    expect(opened[0].close).toHaveBeenCalled();
    expect(AudioDB.db).toBeNull();
  });
  it('forget(): đóng kết nối đang giữ, lần sau mở mới', async () => {
    await AudioDB.put('a', 'x' as any);
    AudioDB.forget();
    expect(opened[0].close).toHaveBeenCalled();
    expect(AudioDB.db).toBeNull();
    await AudioDB.put('b', 'y' as any);
    expect(opened).toHaveLength(2);
    expect(() => AudioDB.forget()).not.toThrow();
  });
});

/* #303: mẩu ghi dở và thông tin để ghép phải vào đĩa cùng nhau */
it('putAll: mọi khoá trong đúng một transaction ghi xuống đĩa (strict)', async () => {
  await AudioDB.putAll([['pending-0', 'a'], ['pending-meta', { secs: [5] }]]);
  expect(opened[0].transaction).toHaveBeenCalledTimes(1);
  expect(opened[0].transaction).toHaveBeenCalledWith('clips', 'readwrite', { durability: 'strict' });
  expect([...opened[0].data.keys()]).toEqual(['pending-0', 'pending-meta']);
});

/* Hết quota lúc commit: Chromium chỉ phát abort, không phát error. Không nghe abort thì lần lưu mẩu và lần lưu file cuối chờ mãi */
it.each(['put', 'putDurable', 'putAll'] as const)('%s: transaction bị abort lúc commit thì báo lỗi cho người gọi', async m => {
  await AudioDB.put('a', 'x' as any);
  const quota = new DOMException('full', 'QuotaExceededError');
  opened[0].transaction.mockImplementationOnce(() => { const t: any = { error: quota, objectStore: () => ({ put: () => { setTimeout(() => t.onabort?.()); return { result: 'k' }; } }) }; return t; });
  await expect(m === 'putAll' ? AudioDB.putAll([['k', 'x']]) : AudioDB[m]('k', 'x' as any)).rejects.toBe(quota);
});
