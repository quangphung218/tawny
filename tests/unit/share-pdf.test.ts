// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/* electron/share-pdf.ts (#158) với electron giả: chỉ trang app gọi được, cửa sổ ẩn có sandbox và tắt JavaScript, mạng bị chặn,
   cửa sổ luôn đóng kể cả khi nạp lỗi, in lỗi, renderer mất hay quá hạn. */
const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: any[]) => any>(), wins: [] as any[], partitions: [] as any[],
  serve: null as null | ((r: { url: string }) => Response), before: null as null | ((d: { url: string }, cb: (r: { cancel: boolean }) => void) => void),
  load: async (_url: string) => {}, print: async (_o?: any) => Buffer.from('%PDF-1'),
}));
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, f: any) => h.handlers.set(ch, f) },
  session: { fromPartition: (name: string, o: unknown) => { h.partitions.push([name, o]); return { protocol: { handle: (_s: string, f: any) => { h.serve = f; } }, webRequest: { onBeforeRequest: (f: any) => { h.before = f; } } }; } },
  BrowserWindow: class {
    destroyed = false; gone: ((e: unknown, d: { reason: string }) => void) | null = null; url = '';
    webContents = { setWindowOpenHandler: vi.fn(), once: (_ev: string, f: any) => { this.gone = f; }, printToPDF: (o: any) => h.print(o) };
    constructor(public opts: any) { h.wins.push(this); }
    loadURL(u: string) { this.url = u; return h.load(u); }
    isDestroyed() { return this.destroyed; }
    closed: (() => void) | null = null;
    once(_ev: string, f: () => void) { this.closed = f; }
    destroy() { this.destroyed = true; this.closed?.(); }
  },
}));
const { allowedUrl, closeSharePdf, htmlToPdf, setupSharePdf } = await import('../../electron/share-pdf');
setupSharePdf(u => u.startsWith('app://tawny/'));
const call = (html: unknown, url = 'app://tawny/index.html') => (async () => h.handlers.get('tawny:share-pdf')!({ senderFrame: { url } }, html))();

beforeEach(() => { h.wins.length = 0; h.load = async () => {}; h.print = async () => Buffer.from('%PDF-1'); });

describe('tawny:share-pdf', () => {
  it('chỉ trang app gọi được, chỉ nhận chuỗi', async () => {
    await expect(call('<p>', 'https://evil.example/')).rejects.toThrow('Not allowed');
    await expect(h.handlers.get('tawny:share-pdf')!.bind(null, { senderFrame: null }, '<p>')).toThrow('Not allowed');
    for (const bad of ['', null, 5, {}]) await expect(call(bad)).rejects.toThrow('Bad request');
    expect(h.wins.length).toBe(0);
  });
  it('cửa sổ ẩn, sandbox, không preload, tắt JavaScript; session trong bộ nhớ; trả PDF rồi đóng', async () => {
    let served = '';
    h.load = async u => { served = await h.serve!({ url: u }).text(); };
    expect(Buffer.from(await call('<p>Chào</p>')).toString()).toBe('%PDF-1');
    const w = h.wins[0];
    expect(w.opts.show).toBe(false);
    expect(w.opts.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false });
    expect(w.opts.webPreferences.preload).toBeUndefined();
    expect(h.partitions).toEqual([['share-pdf', { cache: false }]]);
    expect(served).toBe('<p>Chào</p>');
    expect(w.destroyed).toBe(true);
    // Trang chỉ được phục vụ trong lúc in
    expect(h.serve!({ url: w.url }).status).toBe(404);
  });
  it('mọi request ngoài trang và data: bị huỷ', async () => {
    await call('<p>');
    const cancel = (url: string) => { let r: boolean | undefined; h.before!({ url }, x => { r = x.cancel; }); return r; };
    for (const u of ['https://example.com/a.png', 'http://localhost:1/', 'file:///etc/passwd', 'ws://x/', 'app://tawny/index.html']) expect(cancel(u), u).toBe(true);
    for (const u of ['tawny-share://page-1/', 'data:image/png;base64,AA==']) expect(cancel(u), u).toBe(false);
    expect(allowedUrl('https://x/')).toBe(false);
  });
  it('lỗi ở bước nào cửa sổ cũng đóng: nạp, in, renderer mất, quá hạn', async () => {
    h.load = async () => { throw new Error('load'); };
    await expect(call('<p>')).rejects.toThrow('load');
    h.load = async () => {}; h.print = async () => { throw new Error('print'); };
    await expect(call('<p>')).rejects.toThrow('print');
    h.print = () => new Promise(() => {});
    const gone = call('<p>'); await Promise.resolve(); h.wins[2].gone({}, { reason: 'crashed' });
    await expect(gone).rejects.toThrow('crashed');
    await expect(htmlToPdf('<p>', 10)).rejects.toThrow('timed out');
    expect(h.wins.map(w => w.destroyed)).toEqual([true, true, true, true]);
  });
  it('chân trang chỉ khi trang có <meta name="footer">; phần đầu trang luôn có nội dung (để trống thì Chromium tự in ngày giờ và tiêu đề)', async () => {
    const seen: any[] = []; h.print = async o => { seen.push(o); return Buffer.from('%PDF-1'); };
    await call('<p>x</p>'); await call('<meta name="footer" content=", 24/12/2026"><title>Họp</title><style>@font-face{font-family:Q}</style>');
    expect(seen[0].displayHeaderFooter).toBeUndefined(); expect(seen[1]).toMatchObject({ displayHeaderFooter: true, headerTemplate: '<span></span>', preferCSSPageSize: true, printBackground: true });
    expect(seen[1].footerTemplate).toContain('@font-face{font-family:Q}'); expect(seen[1].footerTemplate).toContain('Họp</span><span class="d">, 24/12/2026<');
  });
  it('cửa sổ chính đóng khi đang in: cửa sổ in đóng ngay, không chờ hết hạn', async () => {
    h.print = () => new Promise(() => {});
    // Báo trước khi huỷ: quit.log ghi đúng bước khi Chromium đứng lúc huỷ cửa sổ (#137)
    const before: boolean[] = [];
    const r = call('<p>'); await Promise.resolve(); closeSharePdf(() => { before.push(h.wins[0].destroyed); });
    await expect(r).rejects.toThrow('PDF window closed');
    expect(before).toEqual([false]);
    expect(h.wins.map(w => w.destroyed)).toEqual([true]);
  });
});
