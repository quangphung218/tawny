// @vitest-environment node
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Inbox, isDataless, placeholderName, READ_MAX, RETRY_MS, STABLE_MS, type InboxNext, type InboxState } from '../../electron/inbox-core';

/* Thư mục nhập tự động (#157), phía tiến trình chính, trên thư mục tạm thật: nhận file đủ điều kiện, một lượt nhập một lúc,
   không mất file, không ghi đè, không nhập hai lần kể cả khi app thoát giữa chừng. */

let tmp = '', dir = '', storeFile = '', clock = 0, box: Inbox; let asked: string[][] = []; let events: InboxState[] = [];
const dataless = new Set<string>();
const boxes: Inbox[] = [];
const make = () => { const b = new Inbox({ storeFile, now: () => clock, dataless: st => dataless.has(String(st.ino)), download: f => asked.push(f), onChange: s => events.push(s) }); boxes.push(b); return b; };
beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-inbox-')));
  dir = path.join(tmp, 'Inbox'); mkdirSync(dir);
  storeFile = path.join(tmp, 'userData', 'inbox.json');
  clock = Date.now(); asked = []; events = []; dataless.clear(); box = make();
});
afterEach(async () => { for (const b of boxes.splice(0)) await b.drop(); try { chmodSync(dir, 0o755); } catch { /* đã xoá */ } rmSync(tmp, { recursive: true, force: true }); });

const put = (name: string, data: string | Buffer = name) => { const f = path.join(dir, name); writeFileSync(f, data); return f; };
const ls = (d = dir) => readdirSync(d).sort();
const imported = () => (existsSync(path.join(dir, 'Imported')) ? ls(path.join(dir, 'Imported')) : []);
/** Quét, chờ đủ thời gian ổn định, quét lại */
const settle = async (b = box) => { await b.scan(); clock += STABLE_MS; await b.scan(); };
type File = Extract<InboxNext, { kind: 'file' }>;
const nextFile = async (b = box): Promise<File> => { const r = await b.next(); if (!r || r.kind !== 'file') throw new Error(`không có file: ${JSON.stringify(r)}`); return r; };
const readAll = async (f: File, b = box) => Buffer.from(await b.read(f.id, 0, f.size));
const store = () => JSON.parse(readFileSync(storeFile, 'utf8'));

describe('nhận file', () => {
  it('tắt sẵn: không đọc thư mục nào', async () => {
    put('a.m4a'); await settle();
    expect(box.state()).toMatchObject({ dir: '', status: 'off', ready: 0 }); expect(await box.next()).toBeNull();
  });
  it('đang lớn dần: chưa nhập; đứng yên đủ 3 giây mới nhập', async () => {
    await box.setDir(dir); const f = put('a.m4a', 'x');
    expect(await box.scan()).toBe(true);
    clock += STABLE_MS - 1; await box.scan(); expect(await box.next()).toBeNull();
    appendFileSync(f, 'y'); clock += 1; await box.scan(); expect(await box.next()).toBeNull();
    clock += STABLE_MS; await box.scan();
    expect((await readAll(await nextFile())).toString()).toBe('xy');
  });
  it('0 byte, đuôi lạ, file ẩn, thư mục con, symlink: không nhập', async () => {
    const out = path.join(tmp, 'secret.m4a'); writeFileSync(out, 'bí mật');
    await box.setDir(dir);
    put('empty.m4a', ''); put('note.txt'); put('.hidden.m4a'); symlinkSync(out, path.join(dir, 'link.m4a'));
    mkdirSync(path.join(dir, 'sub.m4a')); writeFileSync(path.join(dir, 'sub.m4a', 'in.m4a'), 'x');
    await settle(); expect(box.state().ready).toBe(0); expect(await box.next()).toBeNull();
  });
  it('file bị thay bằng symlink giữa lúc quét và lúc mở: không đọc đích của link', async () => {
    const out = path.join(tmp, 'secret.m4a'); writeFileSync(out, 'bí mật');
    await box.setDir(dir); const f = put('a.m4a'); await settle();
    unlinkSync(f); symlinkSync(out, f);
    expect(await box.next()).toBeNull();
  });
  it('file giữ chỗ .icloud và file dataless: không nhập, nhờ iCloud tải; có dữ liệu thì nhập', async () => {
    await box.setDir(dir);
    put('.Họp.m4a.icloud', 'plist'); const f = put('b.m4a'); dataless.add(String(lstatSync(f).ino));
    await settle();
    expect(box.state()).toMatchObject({ ready: 0, downloading: 2 });
    expect(asked.at(-1)!.map(x => path.basename(x)).sort()).toEqual(['.Họp.m4a.icloud', 'b.m4a']);
    dataless.clear(); await settle();
    expect((await nextFile()).name).toBe('b.m4a');
    expect(placeholderName('.Họp.m4a.icloud')).toBe('Họp.m4a'); expect(placeholderName('a.m4a')).toBe('');
  });
  it('file có cỡ mà đĩa chưa có khối dữ liệu nào là dataless, chỉ trên macOS', () => {
    const f = put('a.m4a', ''); truncateSync(f, 5_000_000); const real = put('b.m4a', Buffer.alloc(5000, 1));
    expect(isDataless({ size: 5_000_000, blocks: 0 }, 'darwin')).toBe(true);
    expect(isDataless({ size: 5_000_000, blocks: 0 }, 'linux')).toBe(false);
    expect(isDataless(lstatSync(real), 'darwin')).toBe(false);
  });
});

describe('ngày ghi', () => {
  const atom = (type: string, body: Buffer) => { const h = Buffer.alloc(8); h.writeUInt32BE(8 + body.length); h.write(type, 4, 'latin1'); return Buffer.concat([h, body]); };
  const mvhd = (ms: number, v1 = false) => { const b = Buffer.alloc(v1 ? 32 : 20); b[0] = v1 ? 1 : 0; const s = ms ? ms / 1000 + 2_082_844_800 : 0; if (v1) b.writeBigUInt64BE(BigInt(s), 4); else b.writeUInt32BE(s, 4); return atom('mvhd', b); };
  const m4a = (ms: number, v1 = false) => Buffer.concat([atom('ftyp', Buffer.from('M4A ')), atom('mdat', Buffer.alloc(500, 7)), atom('moov', mvhd(ms, v1))]);
  const REC = Date.UTC(2026, 10, 3, 8, 30); const FILE = Date.UTC(2026, 10, 20, 1, 0);
  const dateOf = async (name: string, data: Buffer) => { const f = put(name, data); utimesSync(f, FILE / 1000, FILE / 1000); await box.setDir(dir); await settle(); return (await nextFile()).recordedAt; };
  it('m4a: lấy creation_time trong metadata (bản 0 và bản 1)', async () => {
    expect(await dateOf('a.m4a', m4a(REC))).toBe(REC); unlinkSync(path.join(dir, 'a.m4a'));
    expect(await dateOf('b.m4a', m4a(REC, true))).toBe(REC);
  });
  it('không có creation_time, ở năm 1904 hay ở tương lai, hay không phải m4a: lấy ngày của file', async () => {
    for (const [name, data] of [['a.m4a', m4a(0)], ['b.m4a', m4a(Date.UTC(2090, 0, 1), true)], ['c.mp3', Buffer.from('mp3')], ['d.m4a', Buffer.from('không phải mp4 nhưng dài hơn 8 byte')]] as [string, Buffer][]) {
      expect(await dateOf(name, data), name).toBe(FILE); unlinkSync(path.join(dir, name));
    }
  });
});

describe('không mất file, không nhập hai lần', () => {
  it('chỉ chuyển vào Imported/ sau done; nội dung nguyên vẹn', async () => {
    await box.setDir(dir); put('Họp.m4a', 'âm thanh'); await settle();
    const f = await nextFile(); await readAll(f);
    expect(ls()).toEqual(['Họp.m4a']);
    expect(await box.done(f.id)).toBe(true);
    expect(ls()).toEqual(['Imported']); expect(readFileSync(path.join(dir, 'Imported', 'Họp.m4a'), 'utf8')).toBe('âm thanh');
    expect(await box.next()).toBeNull();
  });
  it('trùng tên trong Imported/: đổi tên, không ghi đè', async () => {
    await box.setDir(dir);
    for (const body of ['một', 'hai', 'ba']) { put('New Recording.m4a', body); await settle(); await box.done((await nextFile()).id); }
    expect(imported()).toEqual(['New Recording (2).m4a', 'New Recording (3).m4a', 'New Recording.m4a']);
    expect(readFileSync(path.join(dir, 'Imported', 'New Recording.m4a'), 'utf8')).toBe('một');
    expect(readFileSync(path.join(dir, 'Imported', 'New Recording (3).m4a'), 'utf8')).toBe('ba');
  });
  it('cùng nội dung, tên khác: không đưa ra nhập lần nữa, chỉ chuyển', async () => {
    await box.setDir(dir); put('a.m4a', 'x'); await settle(); await box.done((await nextFile()).id);
    put('b.m4a', 'x'); await settle();
    expect(await box.next()).toEqual({ kind: 'dup', name: 'b.m4a' });
    expect(imported()).toEqual(['a.m4a', 'b.m4a']);
  });
  it('app thoát trước done: lần sau đưa lại đúng file đó, cùng hash', async () => {
    await box.setDir(dir); put('a.m4a', 'x'); await settle(); const f = await nextFile();
    const again = make(); await settle(again); const g = await nextFile(again);
    expect(g).toMatchObject({ name: 'a.m4a', hash: f.hash });
  });
  it('app thoát giữa ghi hash và chuyển file: lần sau chỉ chuyển', async () => {
    await box.setDir(dir); put('a.m4a', 'x'); await settle(); await box.done((await nextFile()).id);
    renameSync(path.join(dir, 'Imported', 'a.m4a'), path.join(dir, 'a.m4a'));
    const again = make(); await settle(again);
    expect(await again.next()).toEqual({ kind: 'dup', name: 'a.m4a' }); expect(imported()).toEqual(['a.m4a']);
  });
  it('hash ghi xuống đĩa trước khi chuyển: không ghi được thì file ở nguyên, không báo xong', async () => {
    await box.setDir(dir); put('a.m4a'); await settle(); const f = await nextFile();
    rmSync(path.dirname(storeFile), { recursive: true }); writeFileSync(path.dirname(storeFile), 'chặn');
    expect(await box.done(f.id)).toBe(false); expect(ls()).toEqual(['a.m4a']);
  });
  it('file bị ghi tiếp trong lúc nhập: mẩu cuối báo lỗi; sau done thì không chuyển bản đã đổi', async () => {
    await box.setDir(dir); const p = put('a.m4a', 'x'); await settle(); const f = await nextFile();
    appendFileSync(p, 'y');
    await expect(box.read(f.id, 0, f.size)).rejects.toThrow('changed');
    await box.done(f.id);
    expect(ls()).toContain('a.m4a'); expect(imported()).toEqual([]);
    await settle(); expect((await nextFile()).hash).not.toBe(f.hash);
  });
  it('điện thoại ghi đè cùng tên giữa lúc nhập và lúc chuyển: bản mới ở lại và được nhập như file mới', async () => {
    await box.setDir(dir); put('a.m4a', 'cũ'); await settle(); const f = await nextFile(); await readAll(f);
    const t = path.join(tmp, 'moi'); writeFileSync(t, 'mới'); renameSync(t, path.join(dir, 'a.m4a'));
    expect(await box.done(f.id)).toBe(true); expect(imported()).toEqual([]);
    await settle(); expect((await readAll(await nextFile())).toString()).toBe('mới');
  });
  it('file trùng mà Imported/ không ghi được: không báo dup, đi tiếp file sau, Cài đặt ghi move; kể cả sau khi mở lại app', async () => {
    await box.setDir(dir); put('a.m4a', 'x'); await settle(); await box.done((await nextFile()).id);
    chmodSync(path.join(dir, 'Imported'), 0o555);
    try {
      put('b.m4a', 'x'); put('c.m4a', 'khác'); await settle(); events.length = 0;
      expect((await nextFile()).name).toBe('c.m4a'); expect(existsSync(path.join(dir, 'b.m4a'))).toBe(true);
      expect(events.some(s => s.bad.some(b => b.name === 'b.m4a' && b.kind === 'move'))).toBe(true);
      const again = make(); await settle(again); expect((await nextFile(again)).name).toBe('c.m4a'); expect(again.state().bad).toEqual([{ name: 'b.m4a', kind: 'move' }]);
    } finally { chmodSync(path.join(dir, 'Imported'), 0o755); }
    const ok = make(); await settle(ok); expect(await ok.next()).toEqual({ kind: 'dup', name: 'b.m4a' }); expect(existsSync(path.join(dir, 'b.m4a'))).toBe(false);
  });
  it('Imported là symlink: không chuyển ra ngoài, file ở lại, báo lỗi move, không nhập lại', async () => {
    const out = path.join(tmp, 'out'); mkdirSync(out); symlinkSync(out, path.join(dir, 'Imported'));
    await box.setDir(dir); put('a.m4a'); await settle(); await box.done((await nextFile()).id);
    expect(ls(out)).toEqual([]); expect(ls()).toContain('a.m4a');
    expect(box.state().bad).toEqual([{ name: 'a.m4a', kind: 'move' }]);
    await settle(); expect(await box.next()).toBeNull();
  });
  it('trang nạp lại giữa lượt nhập: next() đóng lượt cũ, đưa lại file; mã cũ hết dùng được', async () => {
    await box.setDir(dir); put('a.m4a'); await settle(); const f = await nextFile(); const g = await nextFile();
    expect(g.name).toBe('a.m4a'); expect(g.id).not.toBe(f.id);
    await expect(box.read(f.id, 0, 1)).rejects.toThrow(); expect(await box.done(f.id)).toBe(false); expect(ls()).toEqual(['a.m4a']);
  });
});

describe('file lỗi và thử lại', () => {
  it('fail: ở lại thư mục, không thử lại kể cả sau khi mở lại app; file đổi thì thử lại', async () => {
    await box.setDir(dir); const p = put('a.m4a', 'hỏng'); await settle();
    await box.fail((await nextFile()).id, 'corrupt');
    await settle(); expect(await box.next()).toBeNull(); expect(ls()).toEqual(['a.m4a']);
    const again = make(); await settle(again);
    expect(await again.next()).toBeNull(); expect(again.state().bad).toEqual([{ name: 'a.m4a', kind: 'corrupt' }]);
    writeFileSync(p, 'bản mới đủ'); await settle(again); expect((await nextFile(again)).name).toBe('a.m4a');
  });
  it('xoá file lỗi thì Cài đặt thôi báo', async () => {
    await box.setDir(dir); const p = put('a.m4a'); await settle(); await box.fail((await nextFile()).id, 'corrupt');
    unlinkSync(p); await box.scan(); expect(box.state().bad).toEqual([]);
  });
  it('release nhiều lần: mỗi lần chờ gấp đôi, tối đa RETRY_MAX_MS; file đổi thì tính lại', async () => {
    await box.setDir(dir); put('a.m4a', 'a'); await settle(); const waits: number[] = [];
    for (let i = 0; i < 8; i++) { await box.release((await nextFile()).id); const from = clock; for (;;) { clock += RETRY_MS / 2; await box.scan(); if (box.state().ready) break; } waits.push(Math.floor((clock - from) / RETRY_MS)); }
    expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60]);
    put('a.m4a', 'ab'); await settle(); expect((await nextFile()).size).toBe(2);
  });
  it('release: đưa lại sau RETRY_MS, không sớm hơn', async () => {
    await box.setDir(dir); put('a.m4a'); await settle(); await box.release((await nextFile()).id);
    clock += RETRY_MS - 1; await box.scan(); expect(await box.next()).toBeNull();
    clock += STABLE_MS + 1; await box.scan(); expect((await nextFile()).name).toBe('a.m4a');
  });
});

describe('thư mục và quyền đọc', () => {
  it('read: một lần tối đa READ_MAX, không quá cuối file', async () => {
    const big = path.join(dir, 'to.m4a'); writeFileSync(big, ''); truncateSync(big, READ_MAX + 10);
    const b = new Inbox({ storeFile, now: () => clock, dataless: () => false }); boxes.push(b);
    await b.setDir(dir); await settle(b); const f = await nextFile(b);
    expect((await b.read(f.id, 0, READ_MAX)).length).toBe(READ_MAX);
    const why = (from: number, to: number) => b.read(f.id, from, to).then(x => `đọc được ${x.length}`, e => e.message);
    expect(await why(0, READ_MAX + 1)).toBe('bad range'); expect(await why(READ_MAX, READ_MAX + 11)).toBe('bad range');
  });
  it('read chỉ nhận đúng mã đang mở và khoảng hợp lệ', async () => {
    await box.setDir(dir); put('a.m4a', 'abc'); await settle(); const f = await nextFile();
    for (const [id, a, b] of [['khac', 0, 1], ['../../etc/passwd', 0, 1], [f.id, -1, 1], [f.id, 0, 4], [f.id, 2, 1], [f.id, 0.5, 1], [f.id, 0, READ_MAX + 1]] as [string, number, number][]) await expect(box.read(id, a, b)).rejects.toThrow();
    expect((await readAll(f)).toString()).toBe('abc');
  });
  it('thư mục bị đổi tên: missing; trả lại tên cũ thì chạy tiếp', async () => {
    await box.setDir(dir); put('a.m4a'); renameSync(dir, dir + '2'); await box.scan();
    expect(box.state()).toMatchObject({ status: 'missing', ready: 0 });
    renameSync(dir + '2', dir); await settle(); expect(box.state()).toMatchObject({ status: 'ok', ready: 1 });
  });
  it('thư mục bị thay bằng symlink: missing, không đọc nơi link trỏ tới', async () => {
    await box.setDir(dir); const out = path.join(tmp, 'out'); mkdirSync(out); writeFileSync(path.join(out, 'x.m4a'), 'x');
    rmSync(dir, { recursive: true }); symlinkSync(out, dir); await settle();
    expect(box.state().status).toBe('missing'); expect(await box.next()).toBeNull(); unlinkSync(dir); mkdirSync(dir);
  });
  it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')('hệ điều hành từ chối quyền: denied', async () => {
    await box.setDir(dir); chmodSync(dir, 0o000); await box.scan(); expect(box.state().status).toBe('denied');
  });
  it('tắt: bỏ lượt đang mở, không đọc nữa; bật lại vẫn nhớ file đã nhập', async () => {
    await box.setDir(dir); put('a.m4a', 'x'); await settle(); await box.done((await nextFile()).id);
    put('b.m4a', 'y'); await settle(); const f = await nextFile(); await box.off();
    await expect(box.read(f.id, 0, 1)).rejects.toThrow(); await settle(); expect(await box.next()).toBeNull(); expect(ls()).toContain('b.m4a');
    await box.setDir(dir); put('c.m4a', 'x'); await settle();
    const b = await nextFile(); expect(b.name).toBe('b.m4a'); await box.done(b.id);
    expect(await box.next()).toEqual({ kind: 'dup', name: 'c.m4a' });
  });
  it('reset (Xoá toàn bộ): inbox.json mất, lần ghi đang chờ không tạo lại; file trong thư mục giữ', async () => {
    await box.setDir(dir); put('a.m4a'); await settle(); const f = await nextFile();
    const job = box.fail(f.id, 'corrupt'); await box.reset(); await job;
    expect(existsSync(storeFile)).toBe(false); expect(box.state()).toMatchObject({ dir: '', status: 'off', bad: [] }); expect(ls()).toEqual(['a.m4a']);
  });
  it('inbox.json không chứa tên hay nội dung file đã nhập, chỉ hash', async () => {
    await box.setDir(dir); put('Lương tháng 11.m4a'); await settle(); await box.done((await nextFile()).id);
    expect(JSON.stringify(store())).not.toContain('Lương'); expect(store().done).toHaveLength(1);
  });
});
