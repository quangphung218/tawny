// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { IDLE_MS, onDemand } from '../../electron/whisper-demand';

/* #88: whisper-server chạy khi có request, tắt sau 10 phút rảnh. Server giả: start/stop đổi cờ running, đồng hồ giả của vitest. */
function fake({ startOk = true, startMs = 50, stopMs = 30 } = {}) {
  const st = { running: false, starts: 0, stops: 0 };
  const d = onDemand({
    running: () => st.running,
    start: () => { st.starts++; st.running = true; return new Promise(r => setTimeout(() => { if (!startOk) st.running = false; r(startOk); }, startMs)); },
    stop: () => new Promise(r => setTimeout(() => { st.running = false; st.stops++; r(); }, stopMs)),
  });
  return { st, d };
}

describe('onDemand (#88)', () => {
  it('mặc định tắt sau 10 phút', () => { expect(IDLE_MS).toBe(600_000); });

  it('chưa có request thì không chạy; request đầu chạy server và chờ sẵn sàng', async () => {
    vi.useFakeTimers();
    const { st, d } = fake();
    expect(st.starts).toBe(0);
    const p = d.use();
    await vi.advanceTimersByTimeAsync(60);
    const { ok, release } = await p;
    expect(ok).toBe(true); expect(st.starts).toBe(1);
    release();
    vi.useRealTimers();
  });

  it('nhiều request cùng lúc lúc đang nạp: chỉ chạy một lần, tất cả chờ cùng kết quả', async () => {
    vi.useFakeTimers();
    const { st, d } = fake();
    const settled: number[] = [];
    const ps = [d.use(), d.use(), d.use()].map((p, i) => p.then(r => { settled.push(i); return r; }));
    // Tiến trình đã chạy nhưng chưa nạp xong model: chưa request nào được đi tiếp
    await vi.advanceTimersByTimeAsync(40);
    expect(st.running).toBe(true); expect(settled).toEqual([]);
    await vi.advanceTimersByTimeAsync(20);
    const rs = await Promise.all(ps);
    expect(rs.map(r => r.ok)).toEqual([true, true, true]);
    expect(st.starts).toBe(1);
    rs.forEach(r => r.release());
    vi.useRealTimers();
  });

  it('tắt sau 10 phút kể từ khi request cuối xong, không tắt khi còn request đang giữ; release gọi thừa không đếm hai lần', async () => {
    vi.useFakeTimers();
    const { st, d } = fake();
    const a = d.use(); await vi.advanceTimersByTimeAsync(60); const ra = await a;
    const rb = await d.use();
    ra.release(); ra.release();
    await vi.advanceTimersByTimeAsync(IDLE_MS + 1000);
    expect(st.stops).toBe(0); expect(d.idlePending()).toBe(false);
    rb.release();
    expect(d.idlePending()).toBe(true);
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    expect(st.stops).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(st.stops).toBe(1); expect(st.running).toBe(false);
    vi.useRealTimers();
  });

  it('request mới trong 10 phút thì đếm lại từ đầu', async () => {
    vi.useFakeTimers();
    const { st, d } = fake();
    const a = d.use(); await vi.advanceTimersByTimeAsync(60); (await a).release();
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000);
    (await d.use()).release();
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000);
    expect(st.stops).toBe(0); expect(st.starts).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(st.stops).toBe(1);
    vi.useRealTimers();
  });

  it('request tới lúc đang tắt: chờ tiến trình cũ thoát (giải phóng cổng) rồi mới chạy lại', async () => {
    vi.useFakeTimers();
    const { st, d } = fake({ stopMs: 500 });
    const a = d.use(); await vi.advanceTimersByTimeAsync(60); (await a).release();
    await vi.advanceTimersByTimeAsync(IDLE_MS + 10); // đang dừng, còn chạy
    expect(st.running).toBe(true); expect(st.stops).toBe(0);
    const b = d.use();
    await vi.advanceTimersByTimeAsync(400);
    expect(st.starts).toBe(1); // chưa chạy lại khi tiến trình cũ chưa thoát
    await vi.advanceTimersByTimeAsync(200);
    expect(st.stops).toBe(1); expect(st.starts).toBe(2);
    const rb = await b; expect(rb.ok).toBe(true); expect(st.running).toBe(true);
    rb.release();
    vi.useRealTimers();
  });

  it('chạy không được: ok false, không hẹn tắt; request sau thử chạy lại', async () => {
    vi.useFakeTimers();
    const { st, d } = fake({ startOk: false });
    const a = d.use(); await vi.advanceTimersByTimeAsync(60); const ra = await a;
    expect(ra.ok).toBe(false); ra.release();
    expect(d.idlePending()).toBe(false);
    const b = d.use(); await vi.advanceTimersByTimeAsync(60); (await b).release();
    expect(st.starts).toBe(2);
    vi.useRealTimers();
  });

  it('cancel (app thoát): không hẹn tắt nữa', async () => {
    vi.useFakeTimers();
    const { st, d } = fake();
    const a = d.use(); await vi.advanceTimersByTimeAsync(60); const ra = await a;
    d.cancel(); ra.release();
    expect(d.idlePending()).toBe(false);
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(st.stops).toBe(0);
    vi.useRealTimers();
  });
});
