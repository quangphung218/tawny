// @vitest-environment node
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/* #129 Nhập file model từ đĩa cho máy không có mạng: chép vào thư mục model sau khi kiểm SHA-256 trên bản đã chép.
   File sai không để lại gì trong thư mục model; model whisper đầu tiên được dùng luôn; model tách người nói khớp theo SHA. */

const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-import-'));
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp },
  ipcMain: { handle: () => {}, on: () => {} },
  net: { fetch: (u: string, i: any) => fetch(u, i) },
}));
// whisperModelPath() là model của whisper-server đang chạy; test không có server nên restartWhisper giả ghi lại model được chạy
const ws = vi.hoisted(() => ({ model: '' }));
vi.mock('../../electron/whisper', async orig => ({
  ...await orig<typeof import('../../electron/whisper')>(),
  whisperModelPath: () => ws.model,
  restartWhisper: async (model: string) => { ws.model = model; return true; },
}));
const { importModelFile, IMPORT_TMP, isModelFile } = await import('../../electron/whisper-models');
const dl = await import('../../electron/whisper-download');
const whisper = await import('../../electron/whisper');
const dm = await import('../../electron/diarize-models');
const { SEGMENTATION_FILE, EMBEDDING_FILE } = await import('../../electron/diarize-worker');

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const A = Buffer.from('model A bytes'.repeat(1000));
const B = Buffer.from('model B bytes'.repeat(1000));
const cands = [{ file: 'ggml-a.bin', sha256: sha(A) }, { file: 'ggml-b.bin', sha256: sha(B) }];
const src = path.join(tmp, 'src');
const dir = path.join(tmp, 'dest');
const put = (name: string, b: Buffer) => { const p = path.join(src, name); writeFileSync(p, b); return p; };
const ls = () => readdirSync(dir).sort();

beforeEach(() => {
  rmSync(src, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
  mkdirSync(src, { recursive: true }); mkdirSync(dir, { recursive: true });
});
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

describe('importModelFile', () => {
  it('tên trong danh mục, SHA khớp: chép đúng bytes, không để lại file tạm', async () => {
    expect(await importModelFile(put('ggml-a.bin', A), dir, cands)).toEqual({ result: 'ok', file: 'ggml-a.bin' });
    expect(ls()).toEqual(['ggml-a.bin']);
    expect(readFileSync(path.join(dir, 'ggml-a.bin')).equals(A)).toBe(true);
  });
  it('tên trong danh mục, SHA lệch: không chép gì', async () => {
    expect(await importModelFile(put('ggml-a.bin', B), dir, cands)).toEqual({ result: 'checksum', file: 'ggml-a.bin' });
    expect(ls()).toEqual([]);
  });
  it('tên lạ mà SHA trùng một mục: lưu theo tên của mục đó', async () => {
    expect(await importModelFile(put('downloaded (1).bin', B), dir, cands)).toEqual({ result: 'ok', file: 'ggml-b.bin' });
    expect(ls()).toEqual(['ggml-b.bin']);
  });
  it('tên lạ, SHA lạ: nhận ggml-*.bin khi được phép, từ chối tên khác hay khi không được phép', async () => {
    const other = Buffer.from('custom model');
    expect(await importModelFile(put('notes.bin', other), dir, cands, isModelFile)).toEqual({ result: 'unknown', file: 'notes.bin' });
    expect(await importModelFile(put('ggml-custom.bin', other), dir, cands)).toEqual({ result: 'unknown', file: 'ggml-custom.bin' });
    expect(ls()).toEqual([]);
    expect(await importModelFile(put('ggml-custom.bin', other), dir, cands, isModelFile)).toEqual({ result: 'ok', file: 'ggml-custom.bin' });
    expect(ls()).toEqual(['ggml-custom.bin']);
  });
  it('file đích đã có: không ghi đè, theo tên hay theo SHA', async () => {
    writeFileSync(path.join(dir, 'ggml-a.bin'), 'old');
    expect(await importModelFile(put('ggml-a.bin', A), dir, cands)).toEqual({ result: 'exists', file: 'ggml-a.bin' });
    expect(await importModelFile(put('renamed.bin', A), dir, cands)).toEqual({ result: 'exists', file: 'ggml-a.bin' });
    expect(readFileSync(path.join(dir, 'ggml-a.bin'), 'utf8')).toBe('old');
    expect(ls()).toEqual(['ggml-a.bin']);
  });
  it('file tạm còn lại từ lần trước hay là symlink đặt sẵn: bị thay, file symlink trỏ tới không bị ghi', async () => {
    const victim = path.join(tmp, 'victim.txt'); writeFileSync(victim, 'keep');
    symlinkSync(victim, path.join(dir, IMPORT_TMP));
    expect((await importModelFile(put('ggml-a.bin', A), dir, cands)).result).toBe('ok');
    expect(readFileSync(victim, 'utf8')).toBe('keep');
    expect(ls()).toEqual(['ggml-a.bin']);
  });
  it.runIf(process.platform !== 'win32' && process.getuid?.() !== 0)('nguồn không đọc được hay không còn: error, không để lại file', async () => {
    const p = put('ggml-a.bin', A); chmodSync(p, 0o000);
    expect((await importModelFile(p, dir, cands)).result).toBe('error');
    expect((await importModelFile(path.join(src, 'gone.bin'), dir, cands)).result).toBe('error');
    expect(ls()).toEqual([]);
  });
});

describe('importModel (whisper-download.ts)', () => {
  const userDir = () => whisper.userModelDir();
  const sel = () => { try { return JSON.parse(readFileSync(path.join(tmp, 'whisper-model.json'), 'utf8')).file; } catch { return ''; } };
  const tiny = () => {
    // Danh mục thật: tên ggml-tiny.bin mà bytes sai thì bị từ chối
    const p = path.join(src, 'ggml-tiny.bin'); writeFileSync(p, 'not tiny'); return p;
  };
  beforeEach(() => { rmSync(path.join(tmp, 'models'), { recursive: true, force: true }); rmSync(path.join(tmp, 'whisper-model.json'), { force: true }); ws.model = ''; });

  it('tên trong danh mục mà SHA lệch: checksum, thư mục model không có file, không đổi lựa chọn', async () => {
    const r = await dl.importModel(tiny());
    expect(r).toEqual({ result: 'checksum', file: 'ggml-tiny.bin', used: false });
    expect(readdirSync(userDir())).toEqual([]);
    expect(sel()).toBe('');
  });
  it('chưa có model nào: file ggml-*.bin nhập xong được chọn dùng', async () => {
    const r = await dl.importModel(put('ggml-custom.bin', A));
    expect(r).toEqual({ result: 'ok', file: 'ggml-custom.bin', used: true });
    expect(existsSync(path.join(userDir(), 'ggml-custom.bin'))).toBe(true);
    expect(sel()).toBe('ggml-custom.bin');
  });
  it('đã có model đang dùng: nhập model thứ hai thì chép vào nhưng không đổi model đang dùng', async () => {
    expect(await dl.importModel(put('ggml-first.bin', A))).toEqual({ result: 'ok', file: 'ggml-first.bin', used: true });
    expect(ws.model).toBe(path.join(userDir(), 'ggml-first.bin'));
    expect(await dl.importModel(put('ggml-second.bin', B))).toEqual({ result: 'ok', file: 'ggml-second.bin', used: false });
    expect(readdirSync(userDir()).sort()).toEqual(['ggml-first.bin', 'ggml-second.bin']);
    expect(sel()).toBe('ggml-first.bin');
    expect(ws.model).toBe(path.join(userDir(), 'ggml-first.bin'));
  });
  it('model trong danh mục (tên lạ, SHA khớp): xoá `.part` của lượt tải dở; bảng thấy model đã có', async () => {
    const cat = path.join(tmp, 'wcat.json');
    writeFileSync(cat, JSON.stringify(cands.map((c, i) => ({ id: 'm' + i, ...c, sizeMB: 1, quality: 1, speed: 1, url: 'http://127.0.0.1:1/x' }))));
    process.env.TAWNY_WHISPER_CATALOG = cat;
    try {
      mkdirSync(userDir(), { recursive: true });
      const part = path.join(userDir(), 'ggml-a.bin.part'); writeFileSync(part, 'half');
      const r = await dl.importModel(put('from-usb.bin', A));
      expect(r.result).toBe('ok'); expect(r.file).toBe('ggml-a.bin');
      expect(existsSync(part)).toBe(false);
      expect(dl.listModels().models.find(m => m.id === 'm0')?.state).toBe('ready');
    } finally { delete process.env.TAWNY_WHISPER_CATALOG; }
  });
  it('đang nhập một file: lượt nhập thứ hai trả busy, không chép', async () => {
    const [r1, r2] = await Promise.all([dl.importModel(put('ggml-one.bin', A)), dl.importModel(put('ggml-two.bin', B))]);
    expect(r1.result).toBe('ok');
    expect(r2).toEqual({ result: 'busy', file: 'ggml-two.bin', used: false });
    expect(readdirSync(userDir())).toEqual(['ggml-one.bin']);
  });
});

describe('importDiarize (diarize-models.ts)', () => {
  const SEG = Buffer.alloc(5000, 3); const EMB = Buffer.alloc(7000, 4);
  const catalog = path.join(tmp, 'dcat.json');
  const bundled = path.join(tmp, 'bundled');
  beforeEach(() => {
    rmSync(path.join(tmp, 'models'), { recursive: true, force: true });
    writeFileSync(catalog, JSON.stringify({ [SEGMENTATION_FILE]: { url: 'http://127.0.0.1:1/s', sha256: sha(SEG) }, [EMBEDDING_FILE]: { url: 'http://127.0.0.1:1/e', sha256: sha(EMB) } }));
    process.env.TAWNY_DIARIZE_CATALOG = catalog;
  });
  afterAll(() => { delete process.env.TAWNY_DIARIZE_CATALOG; });

  it('hai file tên tuỳ ý khớp theo SHA: lưu đúng tên, trạng thái ready', async () => {
    const r = await dm.importDiarize(bundled, [put('model.onnx', SEG), put('campplus.onnx', EMB)]);
    expect(r).toEqual({ ok: 2, exists: 0, failed: 0, busy: false });
    expect(readdirSync(dm.userDiarizeDir()).sort()).toEqual([EMBEDDING_FILE, SEGMENTATION_FILE].sort());
    expect(dm.diarizeModelState(bundled).state).toBe('ready');
  });
  it('file lạ: không chép, đếm vào failed; một file đúng thì chưa ready', async () => {
    const r = await dm.importDiarize(bundled, [put('x.onnx', Buffer.from('nope')), put('model.onnx', SEG)]);
    expect(r).toEqual({ ok: 1, exists: 0, failed: 1, busy: false });
    expect(readdirSync(dm.userDiarizeDir())).toEqual([SEGMENTATION_FILE]);
    expect(dm.diarizeModelState(bundled).state).not.toBe('ready');
  });
  it('đang nhập: lượt thứ hai trả busy, không chép', async () => {
    const [r1, r2] = await Promise.all([dm.importDiarize(bundled, [put('model.onnx', SEG)]), dm.importDiarize(bundled, [put('campplus.onnx', EMB)])]);
    expect(r1.ok).toBe(1);
    expect(r2).toEqual({ ok: 0, exists: 0, failed: 0, busy: true });
    expect(readdirSync(dm.userDiarizeDir())).toEqual([SEGMENTATION_FILE]);
  });
});
