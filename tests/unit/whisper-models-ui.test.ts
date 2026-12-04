import { mem, mountApp, toasts } from './helpers/env';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';

/* Bảng model whisper phía renderer (src/desktop/whisper-models.ts, #56): đang tạo lời thoại thì không đổi hay xoá model
   (request đang chạy tới whisper-server sẽ bị cắt khi server chạy lại). window.tawny giả. */

const busy = vi.hoisted(() => ({ v: false }));
vi.mock('../../src/transcript/whisper', async orig => ({ ...(await orig<any>()), whisperBusy: () => busy.v }));
const { modelAction, modelsTableHtml, loadModels } = await import('../../src/desktop/whisper-models');

const row = { id: 'small-q5_1', file: 'ggml-small-q5_1.bin', sizeMB: 190, quality: 3, speed: 3, sha256: '', url: '', state: 'ready', have: 1, total: 1, active: false };
const list = { models: [row], bundled: { file: 'ggml-base-q5_1.bin', active: true }, free: 5e9, dir: '/tmp/m' };
let calls: string[] = [];

beforeEach(async () => {
  mem.clear(); mountApp(); replaceState(fresh()); busy.v = false; calls = [];
  (window as any).tawny = { platform: 'darwin', whisperModels: {
    list: async () => list, onProgress: () => {},
    download: async (id: string) => { calls.push('download ' + id); return list; },
    pause: async () => list, cancel: async () => list,
    use: async (id: string) => { calls.push('use ' + id); return { result: 'ok', list }; },
    remove: async (id: string) => { calls.push('remove ' + id); return { result: 'ok', list }; },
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
