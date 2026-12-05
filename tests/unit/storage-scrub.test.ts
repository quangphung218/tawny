import { vi } from 'vitest';

/* #136: viết lại Local Storage sau khi xoá chữ của người dùng. Renderer (src/data/compact.ts), khôi phục lúc mở app
   (src/data/store.ts) và tiến trình chính (electron/storage-compact.ts). Bằng chứng chữ không còn trên đĩa nằm ở
   tests/e2e/electron/storage-scrub.spec.ts (Electron thật). */
const mem = vi.hoisted(() => {
  const m = new Map<string, string>();
  // localStorage đủ length/key() (bản chụp duyệt mọi khoá); có thể giả bộ nhớ đầy cho một khoá
  const full = new Set<string>(); const writes: string[] = [];
  (globalThis as any).localStorage = {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    // Như bộ đệm của trang: ghi trùng giá trị đang có thì không gửi lệnh ghi nào xuống kho (writes không ghi nhận)
    setItem: (k: string, v: string) => { if (full.has(k)) throw new Error('QuotaExceededError'); if (m.get(k) !== String(v)) writes.push(k); m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
  return Object.assign(m, { full, writes });
});

import { lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { scrubStorage, staleScrub, writeBack } from '../../src/data/compact';
import { migrate } from '../../src/data/migrate';
import { blank, clearStoreIssue, DRAFT_KEY, fresh, load, STORE_KEY, storeIssue } from '../../src/data/store';
import { createCompactor, dropRescue, isSnapshot, readRescue, RESCUE_FILE, writeRescue } from '../../electron/storage-compact';
import { wipeUserData } from '../../electron/wipe';

const tick = () => new Promise(r => setTimeout(r, 0));
/** Cầu nối giả: compactStorage xoá localStorage như clearStorageData; hold giữ bước 1 tới khi test cho chạy tiếp */
function fakeBridge(opts: { hold?: boolean; fail?: boolean; staleCache?: boolean } = {}) {
  const calls: Record<string, string>[] = []; const order: string[] = [];
  let release: (() => void) | null = null;
  const b = {
    compactStorage: async (snap: Record<string, string>) => {
      calls.push(snap); order.push('compact');
      if (opts.fail) throw new Error('clear failed');
      if (!opts.staleCache) mem.clear();
      if (opts.hold) await new Promise<void>(r => { release = r; });
      return true;
    },
    compactDone: async () => { order.push('done'); return true; },
    flushStorage: () => { order.push('flush'); },
  };
  (window as any).tawny = b;
  return { b, calls, order, release: () => { const r = release; release = null; r?.(); } };
}

beforeEach(() => {
  document.body.innerHTML = '<div id="toast-root"></div>';
  mem.clear(); mem.full.clear(); mem.writes.length = 0; clearStoreIssue();
  replaceState(migrate(fresh())); localStorage.setItem(STORE_KEY, JSON.stringify(state));
});
afterEach(() => { delete (window as any).tawny; });

describe('scrubStorage (src/data/compact.ts)', () => {
  it('bản web (không có cầu nối): không làm gì', async () => {
    const before = [...mem.entries()];
    await scrubStorage();
    expect([...mem.entries()]).toEqual(before);
  });

  it('gửi bản chụp mọi khoá, ghi lại sau khi xoá, khoá chính từ state hiện tại, flush rồi báo xong', async () => {
    mem.set('tawny-other', 'giu-lai'); mem.set(DRAFT_KEY, '{"edits":[]}');
    const f = fakeBridge();
    state.notes[0].title = 'Sửa trong bộ nhớ';
    await scrubStorage();
    expect(Object.keys(f.calls[0]).sort()).toEqual([DRAFT_KEY, STORE_KEY, 'tawny-other'].sort());
    expect(mem.get('tawny-other')).toBe('giu-lai');
    expect(JSON.parse(mem.get(STORE_KEY)!).notes[0].title).toBe('Sửa trong bộ nhớ');
    expect(f.order).toEqual(['compact', 'flush', 'done']);
  });

  it('gọi nhiều lần trong lúc đang chạy: chạy thêm đúng một lần sau đó', async () => {
    const f = fakeBridge({ hold: true });
    const p = scrubStorage(); void scrubStorage(); void scrubStorage();
    await tick(); f.release(); await tick(); await tick(); f.release();
    await p; await tick();
    expect(f.calls.length).toBe(2);
  });

  it('bộ đệm của trang còn giá trị cũ sau khi đĩa đã xoá: vẫn ghi lại mọi khoá (không dựa vào getItem)', async () => {
    mem.set('tawny-other', 'giu');
    fakeBridge({ staleCache: true });
    mem.writes.length = 0;
    await scrubStorage();
    expect(mem.writes).toContain('tawny-other');
    expect(mem.writes).toContain(STORE_KEY);
    expect(mem.get('tawny-other')).toBe('giu');
  });

  it('khoá ghi sau lúc xoá (mới hơn) không bị bản chụp đè', async () => {
    mem.set('tawny-other', 'cu');
    const f = fakeBridge({ hold: true });
    const p = scrubStorage(); await tick();
    mem.set('tawny-other', 'moi');
    f.release(); await p;
    expect(mem.get('tawny-other')).toBe('moi');
  });

  it('Xoá toàn bộ / Đặt lại / Khôi phục trong lúc chờ (staleScrub): không ghi lại khoá cũ, khoá chính là dữ liệu mới', async () => {
    mem.set('tawny-other', 'cu'); mem.set(DRAFT_KEY, '{"edits":[{"id":"x","field":"title","value":"cu"}]}');
    const f = fakeBridge({ hold: true });
    const p = scrubStorage(); await tick();
    staleScrub(); replaceState(migrate(blank()));
    f.release(); await p;
    expect(mem.has('tawny-other')).toBe(false);
    expect(mem.has(DRAFT_KEY)).toBe(false);
    expect(JSON.parse(mem.get(STORE_KEY)!).notes).toEqual([]);
    expect(f.order).toContain('done');
  });

  it('tiến trình chính lỗi: vẫn ghi lại và báo xong', async () => {
    mem.set('tawny-other', 'giu');
    const f = fakeBridge({ fail: true });
    await scrubStorage();
    expect(mem.get('tawny-other')).toBe('giu');
    expect(mem.has(STORE_KEY)).toBe(true);
    expect(f.order).toEqual(['compact', 'flush', 'done']);
  });

  it('dữ liệu hỏng chưa chép được (storeIssue blocked): không xoá gì', async () => {
    const f = fakeBridge(); storeIssue.kind = 'blocked';
    await scrubStorage();
    expect(f.calls).toEqual([]);
  });

  it('save() không ghi được (bộ nhớ đầy): khoá chính lấy từ bản chụp; vẫn không có thì không báo xong (giữ file rescue)', () => {
    const snap = { [STORE_KEY]: '{"notes":[]}', other: 'x' };
    mem.clear(); mem.full.add(STORE_KEY);
    writeBack(snap, true);
    expect(mem.get('other')).toBe('x');
    expect(mem.has(STORE_KEY)).toBe(false);
    mem.full.clear(); mem.clear();
    storeIssue.kind = 'blocked'; // save() trả false
    writeBack(snap, true);
    expect(mem.get(STORE_KEY)).toBe('{"notes":[]}');
  });

  it('không báo xong khi khoá chính không ghi lại được', async () => {
    const f = fakeBridge(); mem.full.add(STORE_KEY);
    await scrubStorage();
    expect(f.order).toEqual(['compact', 'flush']);
  });
});

/* Bảng bản chụp còn lại (rescue) × khoá chính lúc mở app. Rescue hỏng: tiến trình chính trả null (readRescue), giống "không có". */
describe('load(): bản chụp còn lại từ lần viết lại bị ngắt (src/data/store.ts)', () => {
  const saved = () => { const s = migrate(fresh()); s.notes[0].title = 'TRONG-RESCUE'; return s; };
  const cases: [string, boolean, boolean, string][] = [
    ['không rescue, có khoá chính', false, true, 'KHO'],
    ['không rescue, mất khoá chính', false, false, 'MẪU'],
    ['có rescue, có khoá chính', true, true, 'KHO'],
    ['có rescue, mất khoá chính', true, false, 'NHÁP-CŨ'],
  ];
  for (const [name, rescue, store, want] of cases) {
    it(name, async () => {
      mem.clear();
      if (store) { const s = migrate(fresh()); s.notes[0].title = 'KHO'; mem.set(STORE_KEY, JSON.stringify(s)); }
      (window as any).tawny = rescue ? { storageRescue: { [STORE_KEY]: JSON.stringify(saved()), 'tawny-other': 'tu-rescue', [DRAFT_KEY]: JSON.stringify({ edits: [{ id: saved().notes[0].id, field: 'title', value: 'NHÁP-CŨ' }] }) } } : {};
      const s = load();
      const { hadRescue } = await import('../../src/data/store');
      expect(hadRescue()).toBe(rescue);
      if (want === 'MẪU') expect(s.notes[0].title).not.toMatch(/KHO|TRONG-RESCUE/);
      else expect(s.notes[0].title).toBe(want);
      // Khoá thiếu luôn ghi lại từ bản chụp (save() có thể đã ghi khoá chính giữa lúc xoá và lúc ghi lại); nháp chỉ áp khi mất khoá chính
      expect(mem.get('tawny-other') ?? null).toBe(rescue ? 'tu-rescue' : null);
      if (rescue) expect(s.notes[0].title).toBe(store ? 'KHO' : 'NHÁP-CŨ');
    });
  }
});

describe('load(): khoá ghi sau lúc xoá', () => {
  it('khoá phụ đang có trong kho (mới hơn) không bị bản chụp đè', () => {
    mem.clear(); mem.set('tawny-other', 'moi');
    (window as any).tawny = { storageRescue: { [STORE_KEY]: JSON.stringify(migrate(fresh())), 'tawny-other': 'cu' } };
    load();
    expect(mem.get('tawny-other')).toBe('moi');
  });
});

describe('electron/storage-compact.ts', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'tawny-compact-test-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('ghi, đọc, xoá file rescue', () => {
    writeRescue(dir, { a: '1', [STORE_KEY]: '{}' });
    expect(readRescue(dir)).toEqual({ a: '1', [STORE_KEY]: '{}' });
    expect(existsSync(path.join(dir, RESCUE_FILE + '.tmp'))).toBe(false);
    dropRescue(dir);
    expect(readRescue(dir)).toBeNull();
  });
  it('file rescue hỏng hay sai dạng: trả null và giữ nguyên file', () => {
    for (const bad of ['{"a": "1"', '[1,2]', '{"a": 1}', 'null']) {
      writeFileSync(path.join(dir, RESCUE_FILE), bad);
      expect(readRescue(dir)).toBeNull();
      expect(readFileSync(path.join(dir, RESCUE_FILE), 'utf8')).toBe(bad);
    }
  });
  it('file tạm là symlink đặt sẵn: không ghi theo symlink', () => {
    const target = path.join(dir, 'target.txt'); writeFileSync(target, 'nguyen');
    symlinkSync(target, path.join(dir, RESCUE_FILE + '.tmp'));
    writeRescue(dir, { a: '1' });
    expect(readFileSync(target, 'utf8')).toBe('nguyen');
    expect(lstatSync(path.join(dir, RESCUE_FILE)).isSymbolicLink()).toBe(false);
    expect(readRescue(dir)).toEqual({ a: '1' });
  });
  it('isSnapshot: chỉ object chuỗi → chuỗi', () => {
    expect(isSnapshot({ a: 'x' })).toBe(true);
    for (const bad of [null, [], 'x', { a: 1 }, { a: null }]) expect(isSnapshot(bad)).toBe(false);
  });

  it('begin ghi rescue rồi mới xoá; end flush rồi xoá rescue; thoát app chờ tới lúc end', async () => {
    const order: string[] = [];
    const c = createCompactor({ userData: dir, clearLocalStorage: async () => { order.push(existsSync(path.join(dir, RESCUE_FILE)) ? 'clear-after-rescue' : 'clear-without-rescue'); }, flush: () => order.push('flush') });
    await c.begin({ [STORE_KEY]: '{}' });
    expect(c.busy()).toBe(true);
    let idle = false; const w = c.idle(5000).then(() => { idle = true; });
    await tick(); expect(idle).toBe(false);
    c.end(); await w;
    expect(order).toEqual(['clear-after-rescue', 'flush']);
    expect(existsSync(path.join(dir, RESCUE_FILE))).toBe(false);
    expect(c.busy()).toBe(false);
  });
  it('bản chụp sai dạng: từ chối, không xoá localStorage', async () => {
    let cleared = false;
    const c = createCompactor({ userData: dir, clearLocalStorage: async () => { cleared = true; }, flush: () => {} });
    await expect(c.begin({ a: 1 })).rejects.toThrow();
    expect(cleared).toBe(false);
    expect(existsSync(path.join(dir, RESCUE_FILE))).toBe(false);
  });
  it('xoá localStorage lỗi: không còn bận, file rescue giữ lại tới khi renderer báo xong', async () => {
    const c = createCompactor({ userData: dir, clearLocalStorage: async () => { throw new Error('x'); }, flush: () => {} });
    await expect(c.begin({ a: '1' })).rejects.toThrow();
    expect(c.busy()).toBe(false);
    expect(existsSync(path.join(dir, RESCUE_FILE))).toBe(true);
    c.end();
    expect(existsSync(path.join(dir, RESCUE_FILE))).toBe(false);
  });
  it('idle: hết giờ chờ thì vẫn trả về', async () => {
    const c = createCompactor({ userData: dir, clearLocalStorage: async () => {}, flush: () => {} });
    await c.begin({ a: '1' });
    await c.idle(10);
    expect(c.busy()).toBe(true);
  });
  it('Xoá toàn bộ (wipeUserData) xoá file rescue', async () => {
    writeRescue(dir, { [STORE_KEY]: '{"notes":[{"title":"bi-mat"}]}' });
    await wipeUserData({ stopJobs: () => {}, clearStorageData: async () => {}, clearCache: async () => {}, userData: dir });
    expect(existsSync(path.join(dir, RESCUE_FILE))).toBe(false);
  });
});
