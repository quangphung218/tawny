// @vitest-environment node
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODELS } from '../../scripts/fetch-diarize.mjs';

/* #56 model tách người nói không còn trong bản cài: danh sách trùng scripts/fetch-diarize.mjs, tải vào <userData>/models/diarize
   bằng cùng trình tải (Range, SHA-256), findDiarizer dùng model tải về khi thư mục đóng gói không có, file ý định như model whisper. */
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-dm-'));
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp },
  ipcMain: { handle: () => {}, on: () => {} },
  net: { fetch: (u: string, i: any) => fetch(u, i) },
}));
const dm = await import('../../electron/diarize-models');
const { findDiarizer, BINARY, SEGMENTATION_FILE, EMBEDDING_FILE } = await import('../../electron/diarize');
const intent = await import('../../electron/model-intent');

const SEG = Buffer.alloc(80_000, 3); const EMB = Buffer.alloc(120_000, 4);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const srv = { dropAt: 0, hits: [] as string[] };
let server: Server; let base = '';
const bundled = path.join(tmp, 'bundled');
const root = path.join(tmp, 'models');
beforeAll(async () => {
  server = createServer((req, res) => {
    srv.hits.push(`${req.url} ${req.headers.range || ''}`.trim());
    const b = req.url === '/seg.onnx' ? SEG : req.url === '/emb.onnx' ? EMB : null;
    if (!b) { res.writeHead(404); res.end(); return; }
    const m = /bytes=(\d+)-/.exec(String(req.headers.range || '')); const start = m ? Number(m[1]) : 0;
    if (m) res.writeHead(206, { 'Content-Range': `bytes ${start}-${b.length - 1}/${b.length}`, 'Content-Length': b.length - start }); else res.writeHead(200, { 'Content-Length': b.length });
    const c = b.subarray(start);
    if (srv.dropAt) { res.write(c.subarray(0, srv.dropAt)); setTimeout(() => res.destroy(), 20); return; }
    res.end(c);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  writeFileSync(path.join(tmp, 'dcat.json'), JSON.stringify({ [SEGMENTATION_FILE]: { url: base + '/seg.onnx', sha256: sha(SEG) }, [EMBEDDING_FILE]: { url: base + '/emb.onnx', sha256: sha(EMB) } }));
  vi.stubEnv('TAWNY_DIARIZE_CATALOG', path.join(tmp, 'dcat.json'));
  mkdirSync(path.join(bundled, 'bin'), { recursive: true });
  writeFileSync(path.join(bundled, BINARY), '#!/bin/sh\n'); chmodSync(path.join(bundled, BINARY), 0o755);
});
afterAll(() => { server.close(); vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { srv.dropAt = 0; srv.hits = []; rmSync(dm.userDiarizeDir(), { recursive: true, force: true }); intent.clearIntents(root); });

describe('danh sách model tách người nói', () => {
  it('trùng MODELS của scripts/fetch-diarize.mjs (tên file, URL ghim commit, SHA-256)', () => {
    expect(dm.DIARIZE_FILES.map(({ file, url, sha256 }) => ({ file, url, sha256 }))).toEqual(MODELS.map(({ file, url, sha256 }: any) => ({ file, url, sha256 })));
  });
});

describe('tải model tách người nói', () => {
  it('chưa có: none; tải hai file, kiểm SHA-256, xong thì ready và findDiarizer dùng model tải về', async () => {
    expect(dm.diarizeModelState(bundled).state).toBe('none');
    expect(findDiarizer(bundled)).toBeNull();
    const p = dm.downloadDiarize(bundled, fetch);
    expect(intent.readIntents(root).diarize).toEqual(['diarize']);
    await p;
    expect(dm.diarizeModelState(bundled).state).toBe('ready');
    expect(readFileSync(path.join(dm.userDiarizeDir(), EMBEDDING_FILE)).equals(EMB)).toBe(true);
    expect(intent.readIntents(root).diarize).toEqual([]);
    expect(findDiarizer(bundled)).toEqual({ bin: path.join(bundled, BINARY), segmentation: path.join(dm.userDiarizeDir(), SEGMENTATION_FILE), embedding: path.join(dm.userDiarizeDir(), EMBEDDING_FILE) });
  });

  it('thư mục đóng gói có đủ model (chạy từ mã nguồn): ready, không tải, findDiarizer lấy ở đó', async () => {
    const dev = mkdtempSync(path.join(tmp, 'dev-'));
    mkdirSync(path.join(dev, 'bin'), { recursive: true });
    writeFileSync(path.join(dev, BINARY), '#!/bin/sh\n'); chmodSync(path.join(dev, BINARY), 0o755);
    writeFileSync(path.join(dev, SEGMENTATION_FILE), SEG); writeFileSync(path.join(dev, EMBEDDING_FILE), EMB);
    expect(dm.diarizeModelState(dev).state).toBe('ready');
    await dm.downloadDiarize(dev, fetch);
    expect(srv.hits).toEqual([]);
    expect(findDiarizer(dev)?.segmentation).toBe(path.join(dev, SEGMENTATION_FILE));
  });

  it('mất mạng ở file thứ hai: giữ ý định, partial; tải lại tiếp bằng Range, file đầu không tải lại', async () => {
    srv.dropAt = 0;
    // File đầu tải đủ, file sau rớt giữa chừng
    const orig = srv;
    const p1 = dm.downloadDiarize(bundled, (u, i) => { if (String(u).endsWith('/emb.onnx')) orig.dropAt = 50_000; return fetch(u, i); });
    await p1;
    expect(dm.diarizeModelState(bundled)).toMatchObject({ state: 'partial', error: 'network' });
    expect(intent.readIntents(root).diarize).toEqual(['diarize']);
    srv.dropAt = 0; srv.hits = [];
    await dm.downloadDiarize(bundled, fetch);
    expect(srv.hits).toEqual([expect.stringMatching(/^\/emb\.onnx bytes=[1-9]\d*-$/)]);
    expect(dm.diarizeModelState(bundled).state).toBe('ready');
    expect(intent.readIntents(root).diarize).toEqual([]);
  });

  it('Huỷ: bỏ ý định và file dở', async () => {
    srv.dropAt = 30_000;
    await dm.downloadDiarize(bundled, fetch);
    expect(existsSync(path.join(dm.userDiarizeDir(), SEGMENTATION_FILE + '.part'))).toBe(true);
    await dm.cancelDiarize(bundled);
    expect(existsSync(path.join(dm.userDiarizeDir(), SEGMENTATION_FILE + '.part'))).toBe(false);
    expect(intent.readIntents(root).diarize).toEqual([]);
    expect(dm.diarizeModelState(bundled).state).toBe('none');
  });
});

describe('file ý định (model-intent.ts)', () => {
  it('thêm, bỏ, không trùng; id sai dạng hay file hỏng thì bỏ qua; xoá cả file', () => {
    const d = mkdtempSync(path.join(tmp, 'int-'));
    expect(intent.readIntents(d)).toEqual({ whisper: [], diarize: [] });
    intent.addIntent(d, 'whisper', 'small-q5_1'); intent.addIntent(d, 'whisper', 'small-q5_1'); intent.addIntent(d, 'diarize', 'diarize');
    expect(intent.readIntents(d)).toEqual({ whisper: ['small-q5_1'], diarize: ['diarize'] });
    intent.dropIntent(d, 'whisper', 'small-q5_1');
    expect(intent.readIntents(d)).toEqual({ whisper: [], diarize: ['diarize'] });
    writeFileSync(intent.intentFile(d), JSON.stringify({ whisper: ['../../etc', 'ok', 5], diarize: 'x' }));
    expect(intent.readIntents(d)).toEqual({ whisper: ['ok'], diarize: [] });
    writeFileSync(intent.intentFile(d), '{');
    expect(intent.readIntents(d)).toEqual({ whisper: [], diarize: [] });
    intent.clearIntents(d);
    expect(existsSync(intent.intentFile(d))).toBe(false);
  });
  it('chỉ mất mạng giữ ý định', () => {
    expect(['ok', 'http', 'checksum', 'network', 'aborted'].filter(k => intent.keepIntent(k as any))).toEqual(['network']);
  });
});
