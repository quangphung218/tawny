// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_DEV_MODEL, MODEL_SHA256, VAD_MODEL, VAD_SHA256, devWhisperEnv, metalInfo, readDevWhisper, whisperTag } from '../../scripts/whisper-dev-env.mjs';

/* npm run whisper:dev → electron:dev: chọn whisper-server/model cho Electron chạy từ mã nguồn, không đổi cách bản đóng gói tìm whisper. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
let tmp = '';
afterEach(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); tmp = ''; });

function devState() {
  tmp = mkdtempSync(path.join(tmpdir(), 'tawny-whisper-dev-'));
  const bin = path.join(tmp, 'whisper-server'); const model = path.join(tmp, 'ggml-small-q5_1.bin');
  writeFileSync(bin, ''); writeFileSync(model, '');
  const file = path.join(tmp, 'whisper-dev.json');
  writeFileSync(file, JSON.stringify({ bin, model, backend: 'Metal', device: 'Apple M2' }));
  return { bin, model, file };
}

describe('whisper.cpp cho electron:dev', () => {
  it('có kết quả whisper:dev: đặt TAWNY_WHISPER_BIN/MODEL và in bin, model, Metal', () => {
    const { bin, model, file } = devState();
    const r = devWhisperEnv({}, { state: readDevWhisper(file), bundleBin: '/khong-co' });
    expect(r.env).toEqual({ TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model });
    expect(r.line).toBe(`whisper.cpp: ${bin} · model ggml-small-q5_1.bin · Metal (Apple M2) (npm run whisper:dev)`);
  });

  it('kết quả whisper:dev có model VAD: đặt thêm TAWNY_WHISPER_VAD; file VAD đã bị xoá thì bỏ biến này', () => {
    const { bin, model } = devState();
    const vad = path.join(tmp, VAD_MODEL); writeFileSync(vad, '');
    const state = { bin, model, vad, backend: 'Metal', device: '' };
    expect(devWhisperEnv({}, { state }).env).toEqual({ TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model, TAWNY_WHISPER_VAD: vad });
    rmSync(vad);
    expect(devWhisperEnv({}, { state }).env).toEqual({ TAWNY_WHISPER_BIN: bin, TAWNY_WHISPER_MODEL: model });
    expect(VAD_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('biến môi trường tự đặt thắng kết quả whisper:dev, off thì tắt', () => {
    const { file } = devState();
    const state = readDevWhisper(file);
    expect(devWhisperEnv({ TAWNY_WHISPER_BIN: '/x/whisper-server' }, { state }).env).toEqual({});
    expect(devWhisperEnv({ TAWNY_WHISPER_BIN: '/x/whisper-server' }, { state }).line).toContain('/x/whisper-server');
    expect(devWhisperEnv({ TAWNY_WHISPER_BIN: 'off' }, { state })).toEqual({ env: {}, line: 'whisper.cpp: tắt (TAWNY_WHISPER_BIN=off)' });
  });

  it('file của whisper:dev đã bị xoá thì bỏ qua; không có gì thì nhắc chạy whisper:dev', () => {
    const { bin, file } = devState();
    rmSync(bin);
    expect(readDevWhisper(file)).toBeNull();
    expect(readDevWhisper(path.join(tmp, 'khong-co.json'))).toBeNull();
    const none = devWhisperEnv({}, { state: null, bundleBin: '/khong-co' });
    expect(none.env).toEqual({});
    expect(none.line).toContain('npm run whisper:dev');
  });

  it('nhận ra Metal trong log whisper-server, cả v1.7 lẫn bản mới', () => {
    expect(metalInfo('ggml_metal_init: found device: Apple M2 Pro\nwhisper_backend_init_gpu: using Metal backend\n')).toEqual({ device: 'Apple M2 Pro' });
    expect(metalInfo('ggml_metal_device_init: GPU name:   Apple M4\nwhisper_backend_init_gpu: using MTL0 backend\n')).toEqual({ device: 'Apple M4' });
    expect(metalInfo('whisper_backend_init_gpu: no GPU found\nwhisper server listening at http://127.0.0.1:17821\n')).toBeNull();
  });

  it('model mặc định nhỏ, có SHA-256; tag build lấy từ fetch-whisper.sh', () => {
    expect(DEFAULT_DEV_MODEL).toBe('ggml-small-q5_1.bin');
    for (const sha of Object.values(MODEL_SHA256)) expect(sha).toMatch(/^[0-9a-f]{64}$/);
    expect(MODEL_SHA256[DEFAULT_DEV_MODEL]).toBeTruthy();
    expect(read('scripts/fetch-whisper.sh')).toContain(`WHISPER_TAG="\${WHISPER_TAG:-${whisperTag({})}}"`);
    expect(whisperTag({ WHISPER_TAG: 'v9' })).toBe('v9');
  });

  it('lệnh npm, .gitignore và đóng gói: whisper-dev không vào git, app chỉ lấy bản đã kiểm ở whisper-bundle', () => {
    expect(JSON.parse(read('package.json')).scripts['whisper:dev']).toBe('node scripts/whisper-dev.mjs');
    expect(read('.gitignore').split('\n')).toContain('resources/whisper-dev');
    const builder = read('electron-builder.yml');
    expect(builder).toContain('from: resources/whisper-bundle\n');
    expect(builder).not.toContain('from: resources/whisper-dev');
  });
});
