import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #230: fillMedia (media/view.ts) gắn lại file cho ảnh và vẽ lại sơ đồ khi lần vẽ lại giữ node nhưng đã gỡ src hay hình.
   Trước đây cờ _filled / _drawn trên node làm fillMedia bỏ qua node đó mãi, ảnh thành ảnh vỡ tới khi mở lại ghi chú. */
const urls = vi.hoisted(() => ({ calls: [] as string[], wait: null as null | Promise<void> }));
vi.mock('../../src/media/store', async orig => ({
  ...(await orig<typeof import('../../src/media/store')>()),
  mediaURL: async (id: string) => { urls.calls.push(id); if (urls.wait) await urls.wait; return 'blob:' + id; },
}));
const draws = vi.hoisted(() => [] as string[]);
vi.mock('mermaid', () => ({ default: { initialize() {}, render: async (_id: string, src: string) => { draws.push(src); return { svg: `<svg data-src="${src}"></svg>` }; } } }));
import { fillMedia } from '../../src/media/view';

const preview = () => { document.body.innerHTML = '<div class="media-preview"><img data-media-id="m-1" alt=""><div class="mermaid-box" data-mermaid="graph TD; A-->B"></div></div>'; };
const img = () => document.querySelector('img')!;
const box = () => document.querySelector<HTMLElement>('.mermaid-box')!;

beforeEach(() => { urls.calls = []; urls.wait = null; draws.length = 0; preview(); });
afterEach(() => { document.body.innerHTML = ''; });

describe('fillMedia sau lần vẽ lại giữ node', () => {
  it('node còn cờ đã gắn nhưng mất src: gắn lại; còn src thì không nạp lại', async () => {
    await fillMedia();
    expect(img().getAttribute('src')).toBe('blob:m-1'); expect(urls.calls).toEqual(['m-1']);
    await fillMedia(); expect(urls.calls).toEqual(['m-1']);
    img().removeAttribute('src'); // như Idiomorph gỡ src khi HTML mới không có
    await fillMedia();
    expect(img().getAttribute('src')).toBe('blob:m-1'); expect(urls.calls).toEqual(['m-1', 'm-1']);
  });
  it('hai lần gọi trong lúc đang nạp: chỉ nạp một lần', async () => {
    let go!: () => void; urls.wait = new Promise(r => { go = r; });
    const a = fillMedia(); const b = fillMedia(); go(); await Promise.all([a, b]);
    expect(urls.calls).toEqual(['m-1']); expect(img().getAttribute('src')).toBe('blob:m-1');
  });
  it('đổi file trong lúc đang nạp: không gắn file cũ vào node đã trỏ file mới', async () => {
    let go!: () => void; urls.wait = new Promise(r => { go = r; });
    const a = fillMedia(); img().dataset.mediaId = 'm-2'; delete (img() as any)._filled;
    urls.wait = null; await fillMedia(); go(); await a;
    expect(img().getAttribute('src')).toBe('blob:m-2');
  });
  it('sơ đồ đã vẽ mà mất hình: vẽ lại; còn hình thì không vẽ lại', async () => {
    await fillMedia();
    expect(box().querySelector('svg')).not.toBeNull(); expect(draws).toHaveLength(1);
    await fillMedia(); expect(draws).toHaveLength(1);
    box().innerHTML = '';
    await fillMedia();
    expect(box().querySelector('svg')).not.toBeNull(); expect(draws).toHaveLength(2);
  });
});
