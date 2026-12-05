import { expect, type Page } from '@playwright/test';

/* Quan sát từng khung hình khi một danh sách trong #view vẽ lại (T114, src/core/morph.ts): mỗi requestAnimationFrame đo mọi
   .list trong #view (số dòng, dòng đang mờ, dòng đang rời, dòng đang chạy chuyển động, chiều cao) và ghi node của từng dòng
   trước thao tác để biết dòng còn lại có giữ nguyên node hay bị thay. Dùng được cho Chromium web lẫn vỏ Electron. */

export type ListFrame = { t: number; lists: { rows: number; faded: number; leaving: number; anim: number; h: number; /** tên chuyển động/transition đang chạy (để đọc lỗi) */ names?: string[] }[] };
export type SwitchReport = {
  frames: ListFrame[];
  /** Dòng có ở cả trước và sau: giữ nguyên node / bị thay node mới */
  kept: number; replaced: number;
  /** Số dòng có ở cả trước và sau (theo href) */
  common: number;
  /** Chuỗi trạng thái khác nhau liên tiếp của các danh sách (số dòng, chiều cao): đổi ngay thì chỉ có "trước" và "sau" */
  states: string[];
};

/** Chờ mọi chuyển động có hạn trong #view chạy xong (nhịp so le .stagger lúc vào màn, tới 460 ms), trước khi đo khung hình.
    Không chờ mốc cố định: máy CI chậm thì nhịp vào màn còn chạy sau 500 ms và khung đầu của lần đổi thư mục thấy dòng row-in
    (#137, folder-switch.spec.ts). Bỏ qua chuyển động lặp mãi và chuyển động theo thanh cuộn (rail-fade, không bao giờ xong). Chờ promise finished của từng chuyển động, không dùng
    waitForFunction: openApp cài đồng hồ giả của Playwright, requestAnimationFrame không chạy nên waitForFunction không kiểm lại. */
export async function settleView(page: Page) {
  await page.evaluate(async () => {
    const running = () => document.querySelector('#view')!.getAnimations({ subtree: true })
      .filter(a => a.timeline === document.timeline && a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity);
    // Chuyển động xong có thể làm dòng sau bắt đầu (nhịp so le): kiểm lại vài lượt
    for (let i = 0; i < 5; i++) { const r = running(); if (!r.length) return; await Promise.all(r.map(a => a.finished.catch(() => {}))); }
  });
}

/** Bắt đầu quan sát: ghi node các dòng đang hiện, rồi đo mỗi khung hình. */
export async function watchFrames(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    if (w.__fw) cancelAnimationFrame(w.__fw.raf);
    const fw: any = { frames: [], t0: performance.now(), before: new Map<string, Element>() };
    document.querySelectorAll('#view .list > *').forEach(r => { const k = r.getAttribute('href') || r.textContent!.trim(); fw.before.set(k, r); });
    const tick = () => {
      const lists = Array.from(document.querySelectorAll('#view .list')).map(l => {
        const rows = Array.from(l.children) as HTMLElement[];
        // Bỏ qua transition nền của :hover / :active trên dòng (overrides.css): trên vỏ Electron (cửa sổ thật) con trỏ chuột của máy
        // có thể đang nằm trên vùng danh sách, dòng mới trôi vào dưới con trỏ thì nền chuyển 150 ms; đó không phải chớp danh sách.
        const running = rows.map(r => r.getAnimations().filter(a => a.playState === 'running' && (a as any).transitionProperty !== 'background-color'));
        const names = running.flat().map((a: any) => a.animationName || ('transition:' + a.transitionProperty));
        return {
          rows: rows.length,
          faded: rows.filter(r => parseFloat(getComputedStyle(r).opacity) < 0.99).length,
          leaving: rows.filter(r => r.classList.contains('is-row-leaving')).length,
          anim: running.filter(a => a.length).length,
          h: Math.round(l.getBoundingClientRect().height),
          ...(names.length ? { names } : {}),
        };
      });
      fw.frames.push({ t: Math.round(performance.now() - fw.t0), lists });
      fw.raf = requestAnimationFrame(tick);
    };
    fw.raf = requestAnimationFrame(tick);
    w.__fw = fw;
  });
}

/** Dừng quan sát và trả báo cáo. */
export async function stopFrames(page: Page): Promise<SwitchReport> {
  return page.evaluate(() => {
    const w = window as any; const fw = w.__fw; cancelAnimationFrame(fw.raf); w.__fw = null;
    let kept = 0; let replaced = 0; let common = 0;
    document.querySelectorAll('#view .list > *').forEach(r => {
      const old = fw.before.get(r.getAttribute('href') || r.textContent!.trim()); if (!old) return;
      common++; if (old === r) kept++; else replaced++;
    });
    const states: string[] = [];
    for (const f of fw.frames) { const s = f.lists.map((l: any) => `${l.rows}:${l.h}`).join(' '); if (states[states.length - 1] !== s) states.push(s); }
    return { frames: fw.frames, kept, replaced, common, states };
  });
}

/** Danh sách đổi ngay trong một khung hình: không khung nào có dòng mờ, dòng đang rời hay chuyển động; dòng chung giữ node. */
export function expectInstantSwitch(r: SwitchReport, label: string) {
  const bad = r.frames.filter(f => f.lists.some(l => l.faded || l.leaving || l.anim));
  expect(bad.length, `${label}: ${bad.length}/${r.frames.length} khung có dòng mờ/đang rời/đang chuyển động, ví dụ ${JSON.stringify(bad.slice(0, 2))}`).toBe(0);
  expect(r.states.length, `${label}: trạng thái danh sách qua các khung ${JSON.stringify(r.states)}`).toBeLessThanOrEqual(2);
  expect({ kept: r.kept, replaced: r.replaced }, `${label}: dòng chung phải giữ nguyên node`).toEqual({ kept: r.common, replaced: 0 });
}
