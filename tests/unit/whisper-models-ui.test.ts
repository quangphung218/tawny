import { mem, mountApp, toasts } from './helpers/env';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';

/* Bảng model whisper phía renderer (src/desktop/whisper-models.ts, #56): đang tạo lời thoại thì không đổi hay xoá model
   (request đang chạy tới whisper-server sẽ bị cắt khi server chạy lại). window.tawny giả. */

const busy = vi.hoisted(() => ({ v: false }));
vi.mock('../../src/transcript/whisper', async orig => ({ ...(await orig<any>()), whisperBusy: () => busy.v }));
const { importModel, modelAction, modelsTableHtml, loadModels } = await import('../../src/desktop/whisper-models');

const row = { id: 'small-q5_1', file: 'ggml-small-q5_1.bin', sizeMB: 190, quality: 3, speed: 3, sha256: '', url: '', state: 'ready', have: 1, total: 1, active: false };
const list = { models: [row], bundled: { file: 'ggml-base-q5_1.bin', active: true }, free: 5e9, dir: '/tmp/m' };
let calls: string[] = [];
const imp = { reply: { result: 'ok', file: 'ggml-tiny.bin', used: true } as Record<string, unknown> };

beforeEach(async () => {
  mem.clear(); mountApp(); replaceState(fresh()); busy.v = false; calls = [];
  (window as any).tawny = { platform: 'darwin', whisperModels: {
    list: async () => list, onProgress: () => {},
    download: async (id: string) => { calls.push('download ' + id); return list; },
    pause: async () => list, cancel: async () => list,
    use: async (id: string) => { calls.push('use ' + id); return { result: 'ok', list }; },
    remove: async (id: string) => { calls.push('remove ' + id); return { result: 'ok', list }; },
    import: async () => { calls.push('import'); return { ...imp.reply, list }; },
  } };
  document.body.insertAdjacentHTML('beforeend', modelsTableHtml());
  await loadModels();
});

describe('bảng model whisper (#56)', () => {
  it('đang tạo lời thoại: Dùng model này và Xoá bị chặn, báo chờ; Tải vẫn được', async () => {
    busy.v = true;
    await modelAction('wm-use', row.id);
    await modelAction('wm-remove', row.id);
    expect(calls).toEqual([]);
    expect(toasts().join('\n')).toContain('A transcript is being created');
    await modelAction('wm-download', 'medium-q5_0');
    expect(calls).toEqual(['download medium-q5_0']);
  });

  it('không bận: Dùng model này đổi model và báo đã đổi', async () => {
    await modelAction('wm-use', row.id);
    expect(calls).toEqual(['use small-q5_1']);
    expect(toasts().join('\n')).toContain('Speech model changed');
    expect(document.querySelector('#wm-table [data-wm="bundled"]')?.textContent).toContain('In use');
  });
});

describe('nhập file model (#129)', () => {
  it('bảng có nút Nhập file model kèm gợi ý cho máy không có mạng', () => {
    const b = document.querySelector('#wm-table [data-action="wm-import"]');
    expect(b?.textContent).toContain('Import model file');
    expect(document.querySelector('#wm-table .wm-import')?.textContent).toContain('ggml-*.bin');
  });
  it('bridge cũ không có import: không vẽ nút', async () => {
    delete (window as any).tawny.whisperModels.import;
    document.getElementById('wm-table')!.outerHTML = modelsTableHtml();
    expect(document.querySelector('[data-action="wm-import"]')).toBeNull();
  });
  it.each([
    [{ result: 'ok', file: 'ggml-tiny.bin', used: true }, 'ggml-tiny.bin imported. Transcripts now use it.'],
    [{ result: 'ok', file: 'ggml-tiny.bin', used: false }, 'ggml-tiny.bin imported.'],
    [{ result: 'checksum', file: 'ggml-tiny.bin', used: false }, 'does not match the expected file'],
    [{ result: 'unknown', file: 'notes.bin', used: false }, 'notes.bin is not a speech model'],
    [{ result: 'exists', file: 'ggml-tiny.bin', used: false }, 'ggml-tiny.bin is already installed.'],
    [{ result: 'error', file: 'ggml-tiny.bin', used: false }, 'Could not copy ggml-tiny.bin'],
    [{ result: 'busy', file: 'ggml-tiny.bin', used: false }, 'Try again when it finishes'],
  ])('kết quả %o: báo đúng', async (reply, msg) => {
    imp.reply = reply;
    await importModel();
    expect(calls).toEqual(['import']);
    expect(toasts().join('\n')).toContain(msg);
  });
  it('đóng hộp chọn file: không báo gì', async () => {
    imp.reply = { result: 'canceled', file: '', used: false };
    await importModel();
    expect(toasts()).toEqual([]);
  });
  it('tên file chèn vào thông báo được escape', async () => {
    imp.reply = { result: 'unknown', file: '<img src=x onerror=alert(1)>.bin', used: false };
    await importModel();
    expect(document.querySelector('#toast-root img')).toBeNull();
  });
});
