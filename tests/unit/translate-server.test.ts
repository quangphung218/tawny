// @vitest-environment node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanAnswer, MAX_NAMES, parseAsk, promptOf } from '../../electron/translate-text';

/* #287: llama-server chỉ sống trong lúc ghi có bật dịch (electron/translate.ts), và model dịch đi qua trình tải model whisper. Server giả: fake-llama-server.mjs */
const ROOT = path.resolve(import.meta.dirname, '../..'); const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-translate-'));
const ipc = vi.hoisted(() => new Map<string, (e: any, ...a: any[]) => any>());
vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => tmp, getAppPath: () => tmp }, BrowserWindow: {}, dialog: {}, ipcMain: { handle(c: string, f: any) { ipc.set(c, f); }, on(c: string, f: any) { ipc.set(c, f); } }, net: { fetch: (u: string, i: any) => fetch(u, i) } }));
const spawned = vi.hoisted(() => ({ n: 0 }));
vi.mock('node:child_process', async real => { const m = await real<typeof import('node:child_process')>(); return { ...m, spawn: (...a: any[]) => { spawned.n++; return (m.spawn as any)(...a); } }; });
const tr = await import('../../electron/translate'); const dl = await import('../../electron/whisper-download');

const LOG = path.join(tmp, 'log'); const HOLD = path.join(tmp, 'hold'); const DIE = path.join(tmp, 'die'); const BYTES = Buffer.alloc(120_000, 7);
const log = () => { try { return readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const pids = () => log().filter(x => x.ev === 'start').map(x => x.pid as number); const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const from = { senderFrame: { url: 'tawny://app' }, sender: { id: 7, isDestroyed: () => false, send: (_c: string, r: any) => { rows.push(r); } } }; const rows: any[] = [];
const call = (c: string, ...a: any[]) => ipc.get(c)!(from, ...a);
const ask = (id: number, text = `Line ${id}.`) => call('tawny:translate-line', { id, text, before: [], names: [] }) as Promise<string>;
const file = path.join(tmp, 'models', 'translate', 'hy.gguf'); let web: Server; let slow = 0; const hits: string[] = [];

describe.runIf(process.platform !== 'win32')('dịch ở tiến trình chính', () => {
  beforeAll(async () => {
    web = createServer((req, res) => {
      hits.push(String(req.headers.range || '')); const at = Number(/bytes=(\d+)/.exec(String(req.headers.range))?.[1] || 0);
      res.writeHead(at ? 206 : 200, { 'Content-Length': BYTES.length - at, ...(at ? { 'Content-Range': `bytes ${at}-${BYTES.length - 1}/${BYTES.length}` } : {}) });
      const body = BYTES.subarray(at); if (!slow) { res.end(body); return; }
      let i = 0; const go = () => { if (res.destroyed) return; if (i >= body.length) { res.end(); return; } res.write(body.subarray(i, i += 20_000)); setTimeout(go, slow); }; go();
    });
    await new Promise<void>(r => web.listen(0, '127.0.0.1', () => r()));
    const bin = path.join(tmp, 'llama-server'); writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${path.join(ROOT, 'tests/e2e/electron/fake-llama-server.mjs')}" "$@"\n`, { mode: 0o755 });
    writeFileSync(path.join(tmp, 'catalog.json'), JSON.stringify([{ id: 'tr', kind: 'translate', file: 'hy.gguf', sizeMB: 1, sha256: createHash('sha256').update(BYTES).digest('hex'), url: `http://127.0.0.1:${(web.address() as AddressInfo).port}/hy` }]));
    for (const [k, v] of Object.entries({ TAWNY_LLAMA_BIN: bin, TAWNY_WHISPER_BIN: 'off', TAWNY_WHISPER_CATALOG: path.join(tmp, 'catalog.json'), FAKE_LLAMA_LOG: LOG, FAKE_LLAMA_HOLD: HOLD, FAKE_LLAMA_DIE: DIE })) vi.stubEnv(k, v);
    await tr.setupTranslate(u => u === 'tawny://app', dl.translateModelFile); dl.setupWhisperModels(() => true);
  });
  afterEach(async () => { rmSync(HOLD, { force: true }); rmSync(DIE, { force: true }); await tr.stopTranslate(); expect(pids().filter(alive)).toEqual([]); rmSync(LOG, { force: true }); });
  afterAll(() => { web.close(); for (const p of pids()) try { process.kill(p, 'SIGKILL'); } catch { /* đã thoát */ } vi.unstubAllEnvs(); rmSync(tmp, { recursive: true, force: true }); });

  it('tải model: dòng riêng ngoài danh sách whisper, tạm dừng giữ phần đã tải, tiếp tục bằng Range, kiểm SHA, không thành model whisper', async () => {
    expect(await call('tawny:translate-start')).toBe(false); expect(pids()).toEqual([]);
    const l = call('tawny:wmodels-list'); expect(l.models).toEqual([]); expect(l.translate).toMatchObject({ id: 'tr', state: 'none', active: false });
    slow = 250; call('tawny:wmodels-download', 'tr'); await vi.waitFor(() => expect(rows.at(-1)).toMatchObject({ id: 'tr', state: 'downloading' }));
    await vi.waitFor(() => expect(rows.at(-1).have).toBeGreaterThan(0), { timeout: 3000 }); expect((await call('tawny:wmodels-pause', 'tr')).translate.state).toBe('partial'); slow = 0;
    call('tawny:wmodels-download', 'tr'); await vi.waitFor(() => expect(existsSync(file)).toBe(true)); expect(hits.at(-1)).toMatch(/^bytes=[1-9]/);
    await vi.waitFor(() => expect(call('tawny:wmodels-list')).toMatchObject({ ready: false, translate: { state: 'ready', active: false } })); expect(await call('tawny:wmodels-use', 'tr')).toMatchObject({ result: 'missing' });
  });
  it('huỷ tải xoá phần đã tải; xoá model rồi tải lại được', async () => {
    expect((await call('tawny:wmodels-remove', 'tr')).result).toBe('ok'); expect(existsSync(file)).toBe(false);
    slow = 40; call('tawny:wmodels-download', 'tr'); await vi.waitFor(() => expect(existsSync(file + '.part')).toBe(true)); await call('tawny:wmodels-cancel', 'tr'); slow = 0; expect(readdirSync(path.dirname(file))).toEqual([]);
    call('tawny:wmodels-download', 'tr'); await vi.waitFor(() => expect(existsSync(file)).toBe(true));
  });
  it('bật: một server trên 127.0.0.1, key không nằm trong tham số, một slot, không giữ prompt trên RAM; dịch được; đang dùng thì không xoá được file', async () => {
    expect(await Promise.all([call('tawny:translate-start'), call('tawny:translate-start')])).toEqual([true, true]); expect(pids()).toHaveLength(1);
    const args: string[] = log()[0].args; const v = (k: string) => args[args.indexOf(k) + 1];
    expect([v('--host'), v('-np'), v('--cache-ram'), v('-c'), v('-m')]).toEqual(['127.0.0.1', '1', '0', '2048', file]); expect(args.join(' ')).not.toMatch(/key/i); expect(Number(v('-t'))).toBeLessThanOrEqual(4);
    expect((await fetch(`http://127.0.0.1:${v('--port')}/v1/chat/completions`, { method: 'POST', body: '{}' })).status).toBe(401);
    expect(await ask(1, 'Hello Lan.')).toBe('VI: Hello Lan.');
    // Câu dịch bị cắt vì hết token, và trang lạ hỏi lúc server đang chạy
    expect(await ask(2, 'Too long.')).toBe(''); expect(await ipc.get('tawny:translate-line')!({ ...from, senderFrame: { url: 'https://x' } }, { id: 3, text: 'x' })).toBeNull();
    expect((await call('tawny:wmodels-remove', 'tr')).result).toBe('active'); expect(existsSync(file)).toBe(true);
  });
  it('xoá model trong lúc dịch ghi chú: server dừng trước, rồi file mới bị xoá', async () => {
    await call('tawny:translate-start', 'note'); expect((await call('tawny:wmodels-remove', 'tr')).result).toBe('ok'); expect(existsSync(file)).toBe(false); await vi.waitFor(() => expect(pids().filter(alive)).toEqual([]));
    call('tawny:wmodels-download', 'tr'); await vi.waitFor(() => expect(existsSync(file)).toBe(true));
  });
  it('chưa bật, trang lạ hay dữ liệu sai: không dịch, không chạy server', async () => {
    expect(await ask(1)).toBeNull(); const other = { ...from, senderFrame: { url: 'https://x' } };
    expect(await ipc.get('tawny:translate-start')!(other)).toBe(false); expect(await ipc.get('tawny:translate-line')!(other, { id: 1, text: 'x' })).toBeNull(); expect(pids()).toEqual([]);
    await call('tawny:translate-start'); expect(await call('tawny:translate-line', { id: 'x', text: 'a' })).toBe(''); expect(await call('tawny:translate-line', null)).toBe('');
  });
  it('huỷ một câu: request bị cắt, server còn chạy và dịch câu sau', async () => {
    await call('tawny:translate-start'); writeFileSync(HOLD, ''); const p = ask(1); await vi.waitFor(() => expect(log().some(x => x.ev === 'ask')).toBe(true)); call('tawny:translate-abort', 1); expect(await p).toBeNull();
    await vi.waitFor(() => expect(log().some(x => x.ev === 'abort')).toBe(true)); rmSync(HOLD); expect(await ask(2)).toBe('VI: Line 2.'); expect(pids()).toHaveLength(1);
  });
  it('server thoát giữa chừng: câu đó rỗng, câu sau chạy lại server; quá 3 lần thì thôi cho tới lượt ghi sau', async () => {
    await call('tawny:translate-start');
    for (let i = 1; i <= 3; i++) { writeFileSync(DIE, ''); expect(await ask(i)).toBeNull(); await vi.waitFor(() => expect(tr.translateRunning()).toBe(false)); if (i < 3) expect(await ask(10 + i)).toBe(`VI: Line ${10 + i}.`); }
    expect(await ask(20)).toBeNull(); expect(pids()).toHaveLength(3); await tr.stopTranslate(); expect(await call('tawny:translate-start')).toBe(true);
  }, 20_000);
  it('dừng: huỷ câu đang dịch, tiến trình thoát; dừng ngay lúc đang nạp model cũng vậy; bật lại liền sau đó thì chạy được', async () => {
    await call('tawny:translate-start'); writeFileSync(HOLD, ''); const p = ask(1); await vi.waitFor(() => expect(log().some(x => x.ev === 'ask')).toBe(true)); await tr.stopTranslate(); expect(await p).toBeNull(); expect(pids().filter(alive)).toEqual([]); rmSync(HOLD);
    vi.stubEnv('FAKE_LLAMA_LOAD_MS', '1500'); const s = call('tawny:translate-start'); await vi.waitFor(() => expect(pids()).toHaveLength(2)); call('tawny:translate-stop'); vi.stubEnv('FAKE_LLAMA_LOAD_MS', '0');
    const again = call('tawny:translate-start'); expect(await s).toBe(false); expect(await again).toBe(true); expect(pids().filter(alive)).toHaveLength(1);
  }, 20_000);
  it('bật rồi tắt ngay: không chạy server nào', async () => {
    const before = spawned.n; const s = call('tawny:translate-start'); call('tawny:translate-stop'); expect(await s).toBe(false); await tr.stopTranslate(); expect(spawned.n).toBe(before);
  });
  it('trạng thái ghi về không ghi: dừng server dù renderer không báo', async () => {
    await call('tawny:translate-start'); tr.translateRec(true); tr.translateRec(true); expect(tr.translateRunning()).toBe(true); tr.translateRec(false); await vi.waitFor(() => expect(pids().filter(alive)).toEqual([]));
  });
  it('dịch ghi chú và dịch lúc ghi dùng chung một server: hết ghi thì server còn cho ghi chú, xong ghi chú thì server dừng', async () => {
    await call('tawny:translate-start', 'note'); await call('tawny:translate-start', 'live'); expect(pids()).toHaveLength(1); tr.translateRec(true); tr.translateRec(false); expect(await ask(1)).toBe('VI: Line 1.');
    call('tawny:translate-stop', 'live'); expect(tr.translateRunning()).toBe(true); call('tawny:translate-stop', 'note'); await vi.waitFor(() => expect(pids().filter(alive)).toEqual([])); expect(spawned.n).toBeGreaterThan(0);
  });
  it('trang giữ server để dịch ghi chú rồi không gửi câu nào nữa: server tự dừng; đang ghi có bật dịch thì không', async () => {
    // Đồng hồ giả tự chạy theo giờ thật (shouldAdvanceTime): server khởi động chậm tới đâu thì hẹn giờ 60 giây cũng không hết trước. Chừa 10 giây cho mỗi câu
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      expect(await call('tawny:translate-start', 'note')).toBe(true);
      await ask(0); await vi.advanceTimersByTimeAsync(tr.NOTE_IDLE_MS - 10_000); await ask(1); await vi.advanceTimersByTimeAsync(tr.NOTE_IDLE_MS - 10_000); expect(tr.translateRunning()).toBe(true); await call('tawny:translate-start', 'live');
      await vi.advanceTimersByTimeAsync(tr.NOTE_IDLE_MS * 2); expect(tr.translateRunning()).toBe(true); call('tawny:translate-stop', 'live');
    } finally { vi.useRealTimers(); }
    await vi.waitFor(() => expect(pids().filter(alive)).toEqual([]));
  }, 20_000);
  it('câu của việc dịch ghi chú được chờ lâu hơn câu lúc ghi', async () => {
    const wait = vi.spyOn(AbortSignal, 'timeout'); await call('tawny:translate-start'); wait.mockClear(); await ask(1); await tr.translateLine({ id: 2, text: 'Line 2.', note: true }); expect(wait.mock.calls.map(x => x[0])).toEqual([10_000, 30_000]); wait.mockRestore();
  });
  it('thoát app: dừng hẳn, không chạy lại', async () => { await call('tawny:translate-start'); await tr.quitTranslate(); expect(pids().filter(alive)).toEqual([]); expect(await call('tawny:translate-start')).toBe(false); });
});

describe('chữ gửi và nhận', () => {
  it('đề bài có tên, bối cảnh và câu gốc; dữ liệu quá dài bị cắt', () => {
    const p = promptOf({ text: 'Lan will send it.', before: ['First.', 'Second.'], names: ['Lan'] }); expect(p).toContain('Lan translates to Lan'); expect(p).toContain('First.\nSecond.'); expect(p.endsWith('[Source Text]\nLan will send it.')).toBe(true);
    expect(promptOf({ text: 'Hi.', before: [], names: [] })).toMatch(/^Translate the following text into Vietnamese[^\n]*\n\nHi\.$/);
    const a = parseAsk({ id: 1, text: ' a\n b ', before: Array(9).fill('x'), names: Array(99).fill('b') })!; expect([a.text, a.before.length, a.names.length]).toEqual(['a b', 5, MAX_NAMES]); expect(parseAsk({ id: 1, text: '  ' })).toBeNull();
  });
  it.each([['An', 'And then we ship it.', 'Rồi mình phát hành.'], ['My', 'My team is done.', 'Nhóm tôi xong rồi.'], ['Will', 'Will you join?', 'Bạn có tham gia không?']])('tên %s trùng một phần hay cả một từ tiếng Anh: "%s" vẫn có bản dịch', (name, text, vi) => {
    const a = parseAsk({ id: 1, text, names: [name] })!; expect(a.names).toEqual(name === 'An' ? [] : [name]); expect(cleanAnswer(vi, a)).toBe(vi); expect(cleanAnswer(vi, { text, names: name === 'An' ? ['An'] : [] })).toBe(vi);
  });
  // #287 mục 4: tên trùng từ thông thường vẫn vào đề bài. Đứng giữa câu và viết hoa thì chắc chắn là tên, bản dịch thiếu tên bị bỏ
  it.each([['Hope', 'Hope will join the call.', 'Hy vọng sẽ tham gia.', false], ['Hope', 'I asked Hope about it.', 'Tôi đã hỏi hy vọng.', true], ['Will', 'Please ask Will.', 'Hãy hỏi đi.', true], ['Long', 'Anh Long gửi báo cáo.', 'He sent the report.', true], ['May', 'We ship in May.', 'Ta phát hành vào tháng Năm.', false], ['Will', 'Done. Will you join?', 'Xong. Bạn tham gia chứ?', false], ['long', 'It is long.', 'Nó dài.', false]])('tên %s trong "%s": gửi cho model; "%s" bị bỏ = %s', (name, text, answer, drop) => {
    const a = parseAsk({ id: 1, text, names: [name], to: name === 'Long' ? 'en' : 'vi' })!; expect(promptOf(a)).toContain(`${name} translates to ${name}`); expect(cleanAnswer(answer, a)).toBe(drop ? '' : answer);
  });
  it.each([['The', 'Bản gốc: The', ''], ['The', 'Translation: Cái', ''], ['OK.', 'ok.', ''], ['Source: the finance team.', 'Nguồn: đội tài chính.', 'Nguồn: đội tài chính.'], ['The source is clear.', 'Nguồn đã rõ.', 'Nguồn đã rõ.']])('mẩu câu %j, trả về %j → %j', (text, raw, want) => { expect(cleanAnswer(raw, { text, names: [] })).toBe(want); });
  it.each([['', ''], ['  Xin chào Lan. ', 'Xin chào Lan.'], ['"Xin chào Lan."', 'Xin chào Lan.'], ['Xin chào chị Hoa lan.', ''], ['[Source Text] Lan', ''], ['Lan '.repeat(60), '']])('câu trả về %j → %j', (raw, want) => { expect(cleanAnswer(raw, { text: 'Hello Lan.', names: ['Lan'] })).toBe(want); });
});
