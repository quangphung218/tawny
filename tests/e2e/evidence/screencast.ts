import { writeFileSync } from 'node:fs';
import { type Page } from '@playwright/test';
import pngjs from 'pngjs';

/* Dãy khung hình quanh một thao tác, lấy từ screencast của Chromium (CDP Page.startScreencast), tức đúng những gì compositor
   vẽ ra. Dùng cho ảnh bằng chứng T114 (đổi thư mục trong màn Ghi chú) và T115 (bấm thư mục ở thanh bên từ màn khác):
   quay quanh cú bấm, chọn khung ở các mốc kể từ khung đầu tiên có thay đổi trong vùng danh sách, khoanh đỏ ô khác khung
   cuối (danh sách đã ổn định), ghép thành một ảnh. */

const { PNG } = pngjs;

export type Frame = { ts: number; png: Buffer };
export type Box = { x: number; y: number; w: number; h: number };
export type Slot = { label: string; data: string; flicker: boolean; wasFlicker: boolean };
export type Strip = { title: string; slots: Slot[] };

/** Tỉ lệ điểm ảnh khác nhau giữa hai khung trong vùng box */
export function diffRatio(a: pngjs.PNGWithMetadata, b: pngjs.PNGWithMetadata, box: Box) {
  let diff = 0;
  for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) {
    const i = (y * a.width + x) * 4;
    if (Math.abs(a.data[i] - b.data[i]) > 24 || Math.abs(a.data[i + 1] - b.data[i + 1]) > 24 || Math.abs(a.data[i + 2] - b.data[i + 2]) > 24) diff++;
  }
  return diff / (box.w * box.h);
}

/** Quay screencast quanh một thao tác; trả các khung đã giải mã, theo thứ tự thời gian. */
export async function record(page: Page, act: () => Promise<void>, settleMs = 700): Promise<Frame[]> {
  const cdp = await page.context().newCDPSession(page);
  const frames: Frame[] = [];
  cdp.on('Page.screencastFrame', async (f: any) => {
    frames.push({ ts: f.metadata.timestamp, png: Buffer.from(f.data, 'base64') });
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  await page.waitForTimeout(150); // có khung "trước" để so
  await act();
  await page.waitForTimeout(settleMs);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  return frames.sort((a, b) => a.ts - b.ts);
}

/** Chọn khung cho từng mốc (ms): mốc 0 là khung đầu tiên khác khung ban đầu trong vùng `list`; có `settled` thì là khung đầu
    tiên mà vùng đó đã giống khung cuối (ví dụ tiêu đề màn: màn đã mờ dần vào xong, chỉ còn xét danh sách bên dưới). */
export function pickSlots(frames: Frame[], list: Box, slotsMs: number[], wasFlicker: number[], settled?: Box): { slots: Slot[]; flicker: number[] } {
  const decoded = frames.map(f => PNG.sync.read(f.png));
  const first = decoded[0]; const last = decoded[decoded.length - 1];
  let changeAt = settled
    ? decoded.findIndex((d, i) => i > 0 && diffRatio(first, d, settled) > 0.002 && diffRatio(d, last, settled) < 0.002)
    : frames.findIndex((_, i) => diffRatio(first, decoded[i], list) > 0.002);
  if (changeAt < 0) changeAt = frames.length - 1;
  const t0 = frames[changeAt].ts;
  const flicker: number[] = [];
  const slots = slotsMs.map((ms, si) => {
    let idx = changeAt;
    for (let i = changeAt; i < frames.length; i++) if ((frames[i].ts - t0) * 1000 <= ms + 1) idx = i;
    if (ms === 0) idx = changeAt;
    const isFlicker = diffRatio(decoded[idx], last, list) > 0.002;
    if (isFlicker) flicker.push(si);
    return { label: ms === 0 ? 'khung đổi đầu tiên' : `+${ms}ms`, data: 'data:image/png;base64,' + frames[idx].png.toString('base64'), flicker: isFlicker, wasFlicker: wasFlicker.includes(si) };
  });
  return { slots, flicker };
}

/** Ghép các ô thành một ảnh bằng canvas của trình duyệt (để vẽ chữ và khung). */
export async function compose(page: Page, strips: Strip[], box: Box, file: string, caption: string) {
  const blank = await page.context().newPage();
  const dataUrl = await blank.evaluate(async ({ strips, box, caption, cols }) => {
    const scale = 0.36; const pad = 10; const title = 26; const label = 20;
    const cw = Math.round(box.w * scale); const ch = Math.round(box.h * scale);
    const rows = Math.ceil(strips[0].slots.length / cols);
    const stripH = title + rows * (ch + label + pad);
    const c = document.createElement('canvas'); c.width = cols * (cw + pad) + pad; c.height = 34 + strips.length * (stripH + pad);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#111'; g.font = '700 16px system-ui, sans-serif'; g.fillText(caption, pad, 22);
    const load = (src: string) => new Promise<HTMLImageElement>(res => { const im = new Image(); im.onload = () => res(im); im.src = src; });
    let y = 34;
    for (const s of strips) {
      g.fillStyle = '#111'; g.font = '700 15px system-ui, sans-serif'; g.fillText(s.title, pad, y + 17);
      y += title;
      for (const [i, slot] of s.slots.entries()) {
        const x = pad + (i % cols) * (cw + pad); const yy = y + Math.floor(i / cols) * (ch + label + pad);
        const im = await load(slot.data);
        g.drawImage(im, box.x, box.y, box.w, box.h, x, yy + label, cw, ch);
        g.strokeStyle = '#999'; g.lineWidth = 1; g.strokeRect(x + 0.5, yy + label + 0.5, cw - 1, ch - 1);
        g.fillStyle = '#333'; g.font = '600 13px system-ui, sans-serif'; g.fillText(slot.label, x, yy + 14);
        if (slot.flicker || slot.wasFlicker) {
          g.strokeStyle = slot.flicker ? '#d00' : '#0a7d32'; g.lineWidth = 3; g.setLineDash([8, 5]);
          g.strokeRect(x + 2, yy + label + 2, cw - 4, ch - 4); g.setLineDash([]);
          g.fillStyle = slot.flicker ? '#d00' : '#0a7d32';
          const t = slot.flicker ? 'khác khung cuối' : 'đã như khung cuối';
          g.font = '700 12px system-ui, sans-serif'; const w = g.measureText(t).width + 10;
          g.fillRect(x + cw - w - 4, yy + label + 4, w, 18); g.fillStyle = '#fff'; g.fillText(t, x + cw - w + 1, yy + label + 17);
        }
      }
      y += stripH - title + pad;
    }
    return c.toDataURL('image/png');
  }, { strips, box, caption, cols: 4 });
  await blank.close();
  writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
}
