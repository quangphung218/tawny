// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MdFolder, SLICE_MS, type MdSyncNote, type MdSyncResult } from '../../electron/md-folder-core';

/* #216: lần ghi đầu không chặn tiến trình chính. sync() nhường event loop, nên lệnh khác chen được vào giữa: một lần sync khác
   (sửa ghi chú), tắt (stop), chọn thư mục khác (pick), Xoá toàn bộ (wipe), thư mục bị đổi thành symlink. Các ca dưới kiểm: không ghi
   hai lần, không ghi vào thư mục cũ sau khi dừng, chỉ mục khớp file trên đĩa, lần sau ghi nốt phần còn lại không sinh bản trùng. */

const N = 60;
let tmp = '', dir = '', storeFile = '', md: MdFolder;
beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-md-async-')));
  dir = path.join(tmp, 'vault'); mkdirSync(dir);
  storeFile = path.join(tmp, 'userData', 'md-folder.json');
  md = new MdFolder(storeFile); md.pick(dir);
});
afterEach(() => { MdFolder.sliceMs = SLICE_MS; rmSync(tmp, { recursive: true, force: true }); });

const fm = (id: string) => `---\ntawny_id: "${id}"\n---\n`;
const note = (id: string, title: string, body = 'nội dung'): MdSyncNote => {
  const content = fm(id) + `# ${title}\n\n${body}\n` + 'lorem '.repeat(200);
  return { id, date: '2026-12-08', title, hash: `${content.length}:${content}`, content };
};
const meta = (n: MdSyncNote): MdSyncNote => ({ id: n.id, date: n.date, title: n.title, hash: n.hash });
const many = (body = 'nội dung', n = N) => Array.from({ length: n }, (_, i) => note('n' + i, 'Note ' + i, body));
const ls = (d = dir) => readdirSync(d).sort();
const md_ = (d = dir) => ls(d).filter(n => n.endsWith('.md'));
const ok = (r: MdSyncResult) => { if (r.ok === false) throw new Error(r.kind); return r; };
const twoPass = async (notes: MdSyncNote[]) => {
  const r1 = ok(await md.sync(dir, notes.map(meta)));
  const need = new Set(r1.need);
  return ok(await md.sync(dir, notes.map(n => (need.has(n.id) ? n : meta(n)))));
};
/** Chờ tới khi cond đúng (nhường event loop giữa các lần thử) */
async function until(cond: () => boolean, limit = 5000) {
  const t0 = Date.now();
  while (!cond()) { if (Date.now() - t0 > limit) throw new Error('until: hết giờ'); await nextTurn(); }
}
/** Chỉ mục trên đĩa khớp file: entry có hash thì file có đúng nội dung của hash đó; không có file thì hash rỗng */
function indexMatchesDisk(d = dir) {
  const s = JSON.parse(readFileSync(storeFile, 'utf8'));
  for (const [id, e] of Object.entries<{ name: string; hash: string }>(s.files)) {
    const p = path.join(d, e.name);
    if (!existsSync(p)) { expect(e.hash, `${id}: không có file mà có hash`).toBe(''); continue; }
    if (e.hash) expect(readFileSync(p, 'utf8'), `${id}: hash không khớp nội dung`).toBe(e.hash.slice(e.hash.indexOf(':') + 1));
  }
  return s;
}

describe('không chặn event loop', () => {
  it('sync trả Promise và nhường event loop: setImmediate chạy trước khi ghi xong', async () => {
    let done = false;
    const p = md.sync(dir, many());
    void p.then(() => { done = true; });
    await nextTurn();
    expect(done).toBe(false);
    expect(ok(await p).written).toHaveLength(N);
  });

  it('sync không có gì để ghi (mọi hash khớp) vẫn nhường event loop giữa các lát', async () => {
    await twoPass(many());
    MdFolder.sliceMs = 0;
    let done = false;
    const p = md.sync(dir, many().map(meta));
    void p.then(() => { done = true; });
    await nextTurn();
    expect(done).toBe(false);
    expect(ok(await p).written).toEqual([]);
  });

  it('khoảng hở dài nhất giữa hai tick của setInterval khi ghi 200 file: dưới 100 ms', async () => {
    let last = performance.now(), gap = 0;
    const iv = setInterval(() => { const now = performance.now(); gap = Math.max(gap, now - last); last = now; }, 2);
    // Chờ thêm vài tick sau khi xong: bản đồng bộ cũ chặn suốt lần ghi, tick đầu tiên sau đó mới đo được khoảng hở
    try { ok(await md.sync(dir, many('x', 200))); await new Promise(r => setTimeout(r, 20)); } finally { clearInterval(iv); }
    expect(md_()).toHaveLength(200);
    expect(gap).toBeLessThan(100);
  });
});

describe('một lần sync khác chen vào (sửa ghi chú)', () => {
  it('xếp hàng: lần hai chỉ ghi đúng ghi chú đã sửa, không file trùng, chỉ mục đúng', async () => {
    const all = many();
    const edited = note('n5', 'Note 5', 'đã sửa');
    const p1 = md.sync(dir, all);
    const p2 = md.sync(dir, all.map(n => (n.id === 'n5' ? edited : meta(n))));
    const [r1, r2] = [ok(await p1), ok(await p2)];
    expect(r1.written).toHaveLength(N);
    expect(r2.written).toEqual(['n5']);
    expect(r2.need).toEqual([]);
    expect(md_()).toHaveLength(N);
    expect(readFileSync(path.join(dir, '2026-12-08 Note 5.md'), 'utf8')).toContain('đã sửa');
    expect(indexMatchesDisk().files.n5.hash).toBe(edited.hash);
    expect(ls().filter(n => n.startsWith('.tawny-'))).toEqual([]);
  });
});

describe('tắt giữa chừng (stop)', () => {
  it('không file mới sau khi tắt, không file tạm; chỉ mục khớp đĩa; bật lại ghi nốt, không sinh " (2)"', async () => {
    const p = md.sync(dir, many());
    await until(() => md_().length >= 3);
    md.stop();
    const at = md_();
    expect(at.length).toBeLessThan(N);
    expect(await p).toEqual({ ok: false, kind: 'not-picked' });
    expect(md_()).toEqual(at);
    expect(ls().filter(n => n.startsWith('.tawny-'))).toEqual([]);
    indexMatchesDisk();
    // Sync gửi sau khi tắt (IPC đã đi trước khi renderer biết): không ghi
    expect(await md.sync(dir, many())).toEqual({ ok: false, kind: 'not-picked' });
    expect(md_()).toEqual(at);
    md.pick(dir);
    await twoPass(many());
    expect(md_()).toHaveLength(N);
    expect(md_().some(n => / \(\d+\)\.md$/.test(n))).toBe(false);
    indexMatchesDisk();
  });

  it('tắt khi đang ghi đè ghi chú đã sửa: bật lại thì mọi file có nội dung mới (hash không đổi trước khi ghi xong)', async () => {
    await twoPass(many());
    const p = md.sync(dir, many('bản mới'));
    // Dừng đúng lúc một file đang ghi dở (file tạm đã mở, chưa rename)
    await until(() => readFileSync(path.join(dir, '2026-12-08 Note 2.md'), 'utf8').includes('bản mới') && ls().some(n => n.startsWith('.tawny-')));
    md.stop();
    expect(await p).toEqual({ ok: false, kind: 'not-picked' });
    indexMatchesDisk();
    md.pick(dir);
    await twoPass(many('bản mới'));
    for (const f of md_()) expect(readFileSync(path.join(dir, f), 'utf8'), f).toContain('bản mới');
  });

  it('tắt khi ảnh của ghi chú chưa ghi xong: bật lại thì ghi nốt mọi ảnh', async () => {
    const assets = Array.from({ length: 40 }, (_, i) => ({ name: `img-${i}.png`, data: new Uint8Array(4096).fill(i) }));
    const n = { ...note('a', 'Có ảnh'), assets };
    const p = md.sync(dir, [n]);
    const adir = path.join(dir, 'assets');
    await until(() => existsSync(adir) && ls(adir).filter(x => !x.startsWith('.')).length >= 2 && ls(adir).some(x => x.startsWith('.tawny-')));
    md.stop();
    expect(await p).toEqual({ ok: false, kind: 'not-picked' });
    expect(ls(adir).filter(x => x.startsWith('.tawny-'))).toEqual([]);
    expect(ls(adir).length).toBeLessThan(40);
    md.pick(dir);
    const r1 = ok(await md.sync(dir, [meta(n)]));
    expect(r1.need).toEqual(['a']);
    ok(await md.sync(dir, [n]));
    expect(ls(adir)).toHaveLength(40);
  });

  it('tắt rồi bật lại ngay cùng thư mục: sync xếp hàng từ trước khi tắt không chạy (không chuyển file vào .trash/)', async () => {
    await twoPass(many('cũ', 6));
    const p1 = md.sync(dir, many('mới', 6));
    const p2 = md.sync(dir, [meta(note('n0', 'Note 0', 'mới'))], true);
    await nextTurn();
    md.stop(); md.pick(dir);
    await p1;
    expect(await p2).toEqual({ ok: false, kind: 'not-picked' });
    expect(existsSync(path.join(dir, '.trash'))).toBe(false);
    expect(md_()).toHaveLength(6);
  });

  it('tắt khi đang quét nhận lại theo tawny_id (chỉ mục mất): bật lại không sinh " (2)"', async () => {
    await twoPass(many('cũ', 6));
    md.reset(); md = new MdFolder(storeFile); md.pick(dir);
    MdFolder.sliceMs = 0;
    const p = md.sync(dir, many('mới', 6));
    // sliceMs 0: sync nhường ở mọi điểm kiểm. Lượt 1: sync tới điểm kiểm đầu vòng ghi chú; lượt 2: sync bắt đầu quét rồi nhường;
    // test tắt sau hai lượt; lượt kế tiếp quét thấy đã dừng.
    await nextTurn(); await nextTurn();
    md.stop();
    expect(await p).toEqual({ ok: false, kind: 'not-picked' });
    MdFolder.sliceMs = SLICE_MS;
    md.pick(dir);
    await twoPass(many('mới', 6));
    expect(md_()).toEqual(many('', 6).map(n => `2026-12-08 ${n.title}.md`).sort());
  });

  it('sync đang xếp hàng (gửi trước khi tắt) cũng không ghi', async () => {
    const p1 = md.sync(dir, many());
    const p2 = md.sync(dir, many('lần hai'));
    await until(() => md_().length >= 3);
    md.stop();
    expect(await p1).toEqual({ ok: false, kind: 'not-picked' });
    expect(await p2).toEqual({ ok: false, kind: 'not-picked' });
    for (const f of md_()) expect(readFileSync(path.join(dir, f), 'utf8')).not.toContain('lần hai');
  });
});

describe('chọn thư mục giữa chừng (pick)', () => {
  it('thư mục khác: thư mục cũ không có file mới; chỉ mục là của thư mục mới, rỗng; thư mục mới đồng bộ được', async () => {
    const d2 = path.join(tmp, 'vault2'); mkdirSync(d2);
    const p = md.sync(dir, many());
    await until(() => md_().length >= 3);
    md.pick(d2);
    const at = md_();
    expect(at.length).toBeLessThan(N);
    expect(await p).toEqual({ ok: false, kind: 'not-picked' });
    expect(md_()).toEqual(at);
    expect(ls().filter(n => n.startsWith('.tawny-'))).toEqual([]);
    const s = JSON.parse(readFileSync(storeFile, 'utf8'));
    expect(s).toMatchObject({ dir: d2, files: {} });
    expect(ok(await md.sync(d2, many())).written).toHaveLength(N);
    expect(md_(d2)).toHaveLength(N);
  });

  it('cùng thư mục: lần ghi đang chạy chạy hết, không lỗi', async () => {
    const p = md.sync(dir, many());
    await until(() => md_().length >= 3);
    md.pick(dir);
    expect(ok(await p).written).toHaveLength(N);
    expect(md_()).toHaveLength(N);
    indexMatchesDisk();
  });
});

describe('Xoá toàn bộ giữa chừng (wipe), thư mục bị thay', () => {
  it('wipe(true): không file nào được tạo lại sau khi xoá, kể cả sync đang xếp hàng khi bật lại ngay; file của người dùng giữ', async () => {
    writeFileSync(path.join(dir, 'cua-toi.md'), 'của tôi');
    const p = md.sync(dir, many());
    const queued = md.sync(dir, many('ghi chú cũ'));
    await until(() => md_().length >= 4);
    md.wipe(true);
    expect(await p).toEqual({ ok: false, kind: 'not-picked' });
    // Bật lại ngay cùng thư mục: lần sync gửi trước khi xoá không được ghi lại ghi chú cũ
    md.pick(dir);
    expect(await queued).toEqual({ ok: false, kind: 'not-picked' });
    md.reset();
    expect(ls()).toEqual(['cua-toi.md']);
    expect(existsSync(storeFile)).toBe(false);
  });

  it('thư mục bị đổi thành symlink giữa chừng: dừng (missing), đích của link không có file', async () => {
    const other = path.join(tmp, 'other'); mkdirSync(other);
    const p = md.sync(dir, many());
    await until(() => md_().length >= 3);
    renameSync(dir, path.join(tmp, 'vault-moved')); symlinkSync(other, dir);
    expect(await p).toEqual({ ok: false, kind: 'missing' });
    expect(readdirSync(other)).toEqual([]);
  });
});

describe('app thoát giữa chừng (flush, before-quit) hay bị tắt ngang (crash)', () => {
  /** Tiêu đề mới cho ghi chú 0..27, xoá ghi chú 28, 29 (vào .trash/): lượt 1 có đổi tên và chuyển vào .trash/ */
  const before = () => many('x', 30);
  const after = () => many('x', 28).map(n => note(n.id, 'Đổi ' + n.id.slice(1), 'x'));
  /** Trạng thái đĩa lúc tiến trình kết thúc: chụp file chỉ mục ngay lúc đó, chờ lần sync cũ dừng hẳn, rồi trả file chỉ mục về bản đã chụp */
  async function die(p: Promise<MdSyncResult>, beforeDeath: () => void) {
    beforeDeath();
    const disk = readFileSync(storeFile, 'utf8');
    md.stop(); await p;
    writeFileSync(storeFile, disk);
  }
  async function reopenAndCheck() {
    md = new MdFolder(storeFile);
    await twoPass(after());
    expect(md_()).toEqual(after().map(n => `2026-12-08 ${n.title}.md`).sort());
    for (const f of md_()) expect(readFileSync(path.join(dir, f), 'utf8')).toContain(`tawny_id: "n${f.match(/Đổi (\d+)/)![1]}"`);
    const s = JSON.parse(readFileSync(storeFile, 'utf8'));
    expect(ls(path.join(dir, '.trash')).filter(n => n.endsWith('.md')).sort()).toEqual([...s.trashed].sort());
    expect(s.trashed).toHaveLength(2);
  }

  it('flush giữa lượt có đổi tên và chuyển vào .trash/: mở lại không có " (2)", không còn file cũ, .trash/ có trong chỉ mục', async () => {
    await twoPass(before());
    MdFolder.sliceMs = 0;
    const p = md.sync(dir, after().map(meta));
    await until(() => md_().filter(n => n.includes('Đổi')).length >= 3);
    expect(md_().filter(n => n.includes('Đổi')).length).toBeLessThan(28);
    await die(p, () => md.flush());
    MdFolder.sliceMs = SLICE_MS;
    await reopenAndCheck();
  });

  it('tắt ngang (không qua flush) giữa lượt đổi tên: chỉ mục đã lưu sau mỗi rename, mở lại không có " (2)"', async () => {
    await twoPass(before());
    MdFolder.sliceMs = 0;
    const p = md.sync(dir, after().map(meta));
    await until(() => md_().filter(n => n.includes('Đổi')).length >= 3);
    await die(p, () => {});
    MdFolder.sliceMs = SLICE_MS;
    await reopenAndCheck();
  });

  it('flush khi một file đang ghi dở: file tạm bị xoá ngay', async () => {
    const p = md.sync(dir, many());
    await until(() => ls().some(n => n.startsWith('.tawny-')));
    md.flush();
    expect(ls().filter(n => n.startsWith('.tawny-'))).toEqual([]);
    expect(await p).toEqual({ ok: false, kind: 'not-picked' });
    expect(ls().filter(n => n.startsWith('.tawny-'))).toEqual([]);
    // flush không tắt hẳn: người dùng huỷ thoát thì lần sync sau vẫn chạy
    expect(ok(await md.sync(dir, many())).written.length).toBeGreaterThan(0);
  });

  it('flush giữa lượt ghi lần đầu: mở lại không ghi lại các file đã ghi xong (hash đã lưu)', async () => {
    await md.sync(dir, many().map(meta));
    const p = md.sync(dir, many());
    await until(() => md_().length >= 5);
    await die(p, () => md.flush());
    const done = md_().length;
    expect(done).toBeLessThan(N);
    md = new MdFolder(storeFile);
    expect(ok(await md.sync(dir, many().map(meta))).need).toHaveLength(N - done);
  });

  it('tắt ngang giữa vòng chuyển vào .trash/: chỉ mục biết mọi file đã vào .trash/', async () => {
    await twoPass(many('x', 10));
    MdFolder.sliceMs = 0;
    const p = md.sync(dir, [], true);
    await nextTurn(); await nextTurn(); await nextTurn();
    await die(p, () => {});
    const trashed = ls(path.join(dir, '.trash'));
    expect(trashed.length).toBeGreaterThan(0);
    expect(trashed.length).toBeLessThan(10);
    expect([...JSON.parse(readFileSync(storeFile, 'utf8')).trashed].sort()).toEqual(trashed);
  });

  it('file tạm còn sót ở gốc và assets/ (lần trước bị tắt ngang) được xoá ở đầu lần sync sau; file khác tên giữ', async () => {
    mkdirSync(path.join(dir, 'assets'));
    const t1 = '.tawny-0b6f1c2e-6d3a-4f5b-9c1d-2e3f4a5b6c7d.tmp', t2 = '.tawny-1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.tmp';
    writeFileSync(path.join(dir, t1), 'dở'); writeFileSync(path.join(dir, 'assets', t2), 'dở');
    writeFileSync(path.join(dir, '.tawny-ghi-chu.tmp'), 'của tôi');
    ok(await md.sync(dir, [note('a', 'A')]));
    expect(existsSync(path.join(dir, t1))).toBe(false);
    expect(existsSync(path.join(dir, 'assets', t2))).toBe(false);
    expect(readFileSync(path.join(dir, '.tawny-ghi-chu.tmp'), 'utf8')).toBe('của tôi');
  });
});

describe('vòng chuyển vào .trash/', () => {
  it('nhường event loop và dừng được giữa chừng: chỉ mục khớp đĩa', async () => {
    await twoPass(many('x', 10));
    MdFolder.sliceMs = 0;
    const p = md.sync(dir, [], true);
    await nextTurn(); await nextTurn(); await nextTurn();
    md.stop();
    expect(await p).toEqual({ ok: false, kind: 'not-picked' });
    const s = JSON.parse(readFileSync(storeFile, 'utf8'));
    const trashed = ls(path.join(dir, '.trash'));
    expect(trashed.length).toBeGreaterThan(0);
    expect(trashed.length).toBeLessThan(10);
    expect([...s.trashed].sort()).toEqual(trashed);
    expect(Object.values<{ name: string }>(s.files).map(e => e.name).sort()).toEqual(md_());
  });
});
