// @vitest-environment node
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MdFolder, SCAN_LIMITS, type MdSyncNote } from '../../electron/md-folder-core';

/* #310: người dùng đổi tên file Markdown hay chuyển vào thư mục con. Tawny tìm lại file theo tawny_id rồi cập nhật tiếp đúng file đó,
   không tạo bản thứ hai, không đụng file ngoài thư mục đã chọn. */

/** Chạy khi file tạm đã ghi xong, ngay trước fsync: test đổi thư mục giữa lúc ghi */
const io = vi.hoisted(() => ({ beforeSync: null as null | (() => void) }));
vi.mock('node:fs/promises', async importOriginal => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  const open = async (...a: Parameters<typeof real.open>) => {
    const fh = await real.open(...a); const sync = fh.sync.bind(fh);
    fh.sync = async () => { io.beforeSync?.(); await sync(); };
    return fh;
  };
  return { ...real, default: { ...real, open }, open };
});

const limits = { ...SCAN_LIMITS };
let tmp = '', dir = '', storeFile = '', md: MdFolder;
beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-md-moved-')));
  dir = path.join(tmp, 'vault'); mkdirSync(dir);
  storeFile = path.join(tmp, 'userData', 'md-folder.json');
  md = new MdFolder(storeFile); md.pick(dir);
});
afterEach(() => { io.beforeSync = null; Object.assign(SCAN_LIMITS, limits); rmSync(tmp, { recursive: true, force: true }); });

const D = '2026-12-01';
const head = (id: string, title: string) => `---\ntawny_id: "${id}"\ntitle: ${JSON.stringify(title)}\ndate: "${D}"\n---\n`;
type Assets = MdSyncNote['assets'];
const note = (id: string, title: string, body = 'cũ', assets?: Assets): MdSyncNote => {
  const content = `${head(id, title)}# ${title}\n\n${body}\n${(assets || []).map(a => `![ảnh](assets/${a.name})\n`).join('')}`;
  return { id, date: D, title, hash: `${content.length}:${content}`, content, assets };
};
const three = (body = 'cũ') => [note('a', 'Alpha', body), note('b', 'Beta', body), note('c', 'Gamma', body)];
const meta = ({ id, date, title, hash }: MdSyncNote): MdSyncNote => ({ id, date, title, hash });
const at = (...p: string[]) => path.join(dir, ...p);
const read = (...p: string[]) => readFileSync(at(...p), 'utf8');
/** Mọi file dưới d (đường dẫn tương đối), không đi theo symlink */
const tree = (d = dir, pre = ''): string[] => readdirSync(d, { withFileTypes: true }).flatMap(x => (x.isDirectory() ? tree(path.join(d, x.name), `${pre}${x.name}/`) : [pre + x.name])).sort();
const sync = async (notes: MdSyncNote[], allowTrash = false) => { const r = await md.sync(dir, notes, allowTrash); if (r.ok === false) throw new Error(r.kind); return r; };
const twoPass = async (notes: MdSyncNote[], allowTrash = false) => {
  const r1 = await sync(notes.map(meta), allowTrash); const need = new Set(r1.need);
  return { r1, r2: await sync(notes.map(n => (need.has(n.id) ? n : meta(n))), allowTrash) };
};
const index = () => JSON.parse(readFileSync(storeFile, 'utf8')).files;

describe('đổi tên, chuyển thư mục', () => {
  it('đúng các bước của issue: không có bản thứ hai; lần sửa sau vào đúng file đã đổi tên và đã chuyển', async () => {
    await twoPass(three());
    renameSync(at(`${D} Alpha.md`), at('Alpha client meeting.md'));
    mkdirSync(at('Projects')); renameSync(at(`${D} Beta.md`), at('Projects', `${D} Beta.md`));
    const want = [`${D} Gamma.md`, 'Alpha client meeting.md', `Projects/${D} Beta.md`].sort();
    await twoPass([three()[0], three()[1], note('c', 'Gamma', 'mới')]);
    expect(tree()).toEqual(want);
    await twoPass(three('mới'));
    expect(tree()).toEqual(want);
    expect(read('Alpha client meeting.md')).toContain('mới');
    expect(read('Projects', `${D} Beta.md`)).toContain('mới');
    // Mở lại app: chỉ mục trên đĩa giữ chỗ mới và tên người dùng đặt
    md = new MdFolder(storeFile);
    await twoPass(three('lần ba'));
    expect(tree()).toEqual(want);
    expect(read('Alpha client meeting.md')).toContain('lần ba');
  });

  it('chỉ đổi tên hay chuyển chỗ (không sửa ghi chú, không có ảnh): không ghi lại file', async () => {
    await twoPass(three());
    mkdirSync(at('P')); renameSync(at(`${D} Alpha.md`), at('P', 'x.md'));
    const old = new Date('2026-01-01T00:00:00Z'); utimesSync(at('P', 'x.md'), old, old);
    const { r1, r2 } = await twoPass(three());
    expect([r1.need, r2.written, r1.renamed]).toEqual([[], [], []]);
    expect(statSync(at('P', 'x.md')).mtimeMs).toBe(old.getTime());
  });

  it('đổi tiêu đề sau đó: tên người dùng đặt giữ nguyên; file chỉ chuyển chỗ thì đổi tên ngay trong thư mục đó', async () => {
    await twoPass(three());
    renameSync(at(`${D} Alpha.md`), at('Của tôi.md'));
    mkdirSync(at('P')); renameSync(at(`${D} Beta.md`), at('P', `${D} Beta.md`));
    await twoPass(three());
    await twoPass([note('a', 'Alpha 2'), note('b', 'Beta 2'), note('c', 'Gamma')]);
    expect(tree()).toEqual([`${D} Gamma.md`, 'Của tôi.md', `P/${D} Beta 2.md`].sort());
    expect(read('Của tôi.md')).toContain('# Alpha 2');
  });

  it('đổi tên lại lần hai, rồi trả về tên Tawny đặt: vẫn theo; sau đó đổi tiêu đề lại đổi tên file', async () => {
    await twoPass(three());
    renameSync(at(`${D} Alpha.md`), at('x.md')); await twoPass(three('2'));
    renameSync(at('x.md'), at('y.md')); await twoPass(three('3'));
    expect(read('y.md')).toContain('3');
    renameSync(at('y.md'), at(`${D} Alpha.md`)); await twoPass(three('4'));
    await twoPass([note('a', 'Alpha 2', '4'), ...three('4').slice(1)]);
    expect(tree()).toEqual([`${D} Alpha 2.md`, `${D} Beta.md`, `${D} Gamma.md`]);
  });

  it('người dùng xoá hẳn file: ghi lại ở chỗ cũ như trước; thư mục con cũng bị xoá thì ghi ở thư mục đã chọn', async () => {
    await twoPass(three());
    mkdirSync(at('P')); renameSync(at(`${D} Beta.md`), at('P', 'b.md')); await twoPass(three());
    unlinkSync(at(`${D} Alpha.md`)); rmSync(at('P'), { recursive: true });
    await twoPass(three());
    expect(tree()).toEqual([`${D} Alpha.md`, `${D} Beta.md`, `${D} Gamma.md`]);
  });

  it('ảnh: file vào thư mục con thì link thành ../assets/, chuyển về thì lại là assets/; ảnh vẫn ở assets/', async () => {
    const pic = () => [note('a', 'Alpha', 'x', [{ name: 'img-1.png', data: new Uint8Array([1, 2]) }])];
    const linked = (rel: string) => { const m = /!\[ảnh\]\(([^)]+)\)/.exec(read(rel))!; return path.join(path.dirname(at(rel)), m[1]); };
    await twoPass(pic());
    mkdirSync(at('P', 'Q'), { recursive: true }); renameSync(at(`${D} Alpha.md`), at('P', 'Q', 'a.md'));
    await twoPass(pic());
    expect(read('P/Q/a.md')).toContain('](../../assets/img-1.png)');
    expect(existsSync(linked('P/Q/a.md'))).toBe(true);
    expect((await twoPass(pic())).r1.need).toEqual([]);
    renameSync(at('P', 'Q', 'a.md'), at('a.md'));
    await twoPass(pic());
    expect(linked('a.md')).toBe(at('assets', 'img-1.png'));
    expect(tree()).toEqual(['a.md', 'assets/img-1.png']);
  });
});

describe('xoá ghi chú, hai file cùng id, chỉ mục mất', () => {
  it('xoá ghi chú sau khi đổi tên và chuyển thư mục (chưa sync lần nào ở giữa): file vào .trash/', async () => {
    await twoPass(three());
    mkdirSync(at('P')); renameSync(at(`${D} Alpha.md`), at('P', 'Alpha client.md'));
    const { r1 } = await twoPass(three().slice(1));
    expect(r1.trashed).toEqual(['a']);
    expect(tree()).toEqual(['.trash/Alpha client.md', `${D} Beta.md`, `${D} Gamma.md`]);
    expect(index().a).toBeUndefined();
  });

  it('hai file cùng tawny_id: cập nhật một, file kia giữ nguyên từng byte, cả khi xoá ghi chú', async () => {
    await twoPass(three());
    const text = read(`${D} Alpha.md`);
    mkdirSync(at('P')); writeFileSync(at('P', 'bản sao.md'), text); renameSync(at(`${D} Alpha.md`), at('Alpha client.md'));
    await twoPass(three('mới'));
    expect(tree()).toEqual([`${D} Beta.md`, `${D} Gamma.md`, 'Alpha client.md', 'P/bản sao.md'].sort());
    expect(read('Alpha client.md')).toContain('mới');
    expect(read('P', 'bản sao.md')).toBe(text);
    await twoPass(three('mới').slice(1));
    expect(read('P', 'bản sao.md')).toBe(text);
    expect(tree(at('.trash'))).toEqual(['Alpha client.md']);
  });

  it('hai file cùng id, một file giữ tên cũ ở thư mục con: chọn file đó, không chọn bản sao ở gần hơn', async () => {
    await twoPass(three());
    mkdirSync(at('P')); writeFileSync(at('Alpha copy.md'), read(`${D} Alpha.md`)); renameSync(at(`${D} Alpha.md`), at('P', `${D} Alpha.md`));
    await twoPass(three('mới'));
    expect(read('P', `${D} Alpha.md`)).toContain('mới');
    expect(read('Alpha copy.md')).not.toContain('mới');
  });

  it('chỉ mục mất: nhận lại file trong thư mục con; tên người dùng đặt giữ, tên Tawny đặt theo tiêu đề cũ thì đổi theo tiêu đề mới', async () => {
    await twoPass(three());
    renameSync(at(`${D} Alpha.md`), at('Của tôi.md')); mkdirSync(at('P')); renameSync(at(`${D} Beta.md`), at('P', `${D} Beta.md`));
    md.reset(); md = new MdFolder(storeFile); md.pick(dir);
    await twoPass([note('a', 'Alpha', 'mới'), note('b', 'Beta 2', 'mới'), note('c', 'Gamma', 'mới')]);
    expect(tree()).toEqual([`${D} Gamma.md`, 'Của tôi.md', `P/${D} Beta 2.md`].sort());
  });
});

describe('file khác lấy chỗ, lượt đầu bị ngắt, không đọc được, Xoá toàn bộ', () => {
  const S = `${D} S.md`, S2 = `${D} S (2).md`;
  const pair = (body = 'cũ') => [note('a', 'S', `của a ${body}`), note('b', 'S', `của b ${body}`), note('c', 'Gamma', body)];
  /** id của mọi file .md ngoài .trash/ */
  const ids = () => tree().filter(f => f.endsWith('.md') && !f.startsWith('.trash/')).map(f => /tawny_id: "(\w+)"/.exec(read(f))![1]).sort();

  it.each(['không sửa gì thêm', 'sửa cả hai'])('xoá file của a rồi đổi tên file của b thành tên đó (%s): mỗi ghi chú đúng một file, b giữ file đã đổi tên', async how => {
    await twoPass(pair()); expect(tree()).toContain(S2);
    unlinkSync(at(S)); renameSync(at(S2), at(S));
    const next = pair(how === 'sửa cả hai' ? 'mới' : 'cũ');
    await twoPass(next);
    expect(ids()).toEqual(['a', 'b', 'c']);
    expect(read(S)).toBe(next[1].content);
    expect(read(S2)).toBe(next[0].content);
    expect((await twoPass(next)).r1).toMatchObject({ need: [], failed: [], renamed: [] });
  });

  it('như trên rồi xoá ghi chú a: file của b không vào .trash/', async () => {
    await twoPass(pair());
    unlinkSync(at(S)); renameSync(at(S2), at(S));
    await twoPass(pair().slice(1));
    expect(ids()).toEqual(['b', 'c']);
    expect(existsSync(at('.trash')) ? readdirSync(at('.trash')) : []).toEqual([]);
  });

  it('đổi chéo tên hai file, rồi xoá một ghi chú: đúng file của ghi chú đó vào .trash/', async () => {
    await twoPass(pair());
    renameSync(at(S), at('t')); renameSync(at(S2), at(S)); renameSync(at('t'), at(S2));
    await twoPass(pair().slice(1));
    expect(ids()).toEqual(['b', 'c']);
    expect(read('.trash', S2)).toContain('của a');
  });

  it('chỉ mục mất, lượt đầu bị ngắt (flush) sau vài file: mở lại không có bản thứ hai ở gốc', async () => {
    const all = (body: string) => Array.from({ length: 30 }, (_, i) => note(`n${i}`, `N${i}`, body));
    await twoPass(all('cũ'));
    mkdirSync(at('P')); for (const i of [27, 28, 29]) renameSync(at(`${D} N${i}.md`), at('P', `N${i}.md`));
    md.reset(); md = new MdFolder(storeFile); md.pick(dir);
    let n = 0; io.beforeSync = () => { if (++n === 3) md.flush(); };
    expect((await md.sync(dir, all('mới'))).ok).toBe(false);
    io.beforeSync = null; expect(Object.keys(index()).length).toBeLessThan(30);
    md = new MdFolder(storeFile);
    await twoPass(all('mới'));
    expect(ids()).toEqual(all('').map(x => x.id).sort());
    expect(read('P', 'N29.md')).toContain('mới');
    expect(JSON.parse(readFileSync(storeFile, 'utf8')).adopting).toBeUndefined();
  });

  // root (một số máy CI) đọc được cả thư mục chmod 000
  it.skipIf(process.getuid?.() === 0)('thư mục con không đọc được: báo failed, không ghi bản thứ hai, không bỏ mục; đọc lại được thì cập nhật tiếp', async () => {
    await twoPass(three());
    mkdirSync(at('P')); renameSync(at(`${D} Alpha.md`), at('P', 'a.md')); renameSync(at(`${D} Beta.md`), at('P', 'b.md'));
    chmodSync(at('P'), 0);
    try {
      const { r2 } = await twoPass([note('a', 'Alpha', 'mới'), note('c', 'Gamma', 'mới')]);
      expect(r2.failed.sort()).toEqual(['a', 'b']);
      expect(readdirSync(dir).filter(f => f.endsWith('.md'))).toEqual([`${D} Gamma.md`]);
      expect(read(`${D} Gamma.md`)).toContain('mới');
    } finally { chmodSync(at('P'), 0o755); }
    await twoPass([note('a', 'Alpha', 'mới'), note('c', 'Gamma', 'mới')]);
    expect(tree()).toEqual(['.trash/b.md', `${D} Gamma.md`, 'P/a.md'].sort());
    expect(read('P', 'a.md')).toContain('mới');
  });

  it('Xoá toàn bộ ngay sau khi đổi tên (chưa sync): xoá đúng file đó, giữ bản sao cùng id và file của người dùng', async () => {
    await twoPass(three());
    mkdirSync(at('P')); renameSync(at(`${D} Alpha.md`), at('P', 'a.md')); mkdirSync(at('P', 'Q')); writeFileSync(at('P', 'Q', 'bản sao.md'), read('P', 'a.md'));
    writeFileSync(at('P', 'của tôi.md'), 'của tôi');
    expect(md.wipe(true)).toBe(3);
    expect(tree()).toEqual(['P/Q/bản sao.md', 'P/của tôi.md']);
  });
});

describe('file của người dùng (không có tawny_id) mang tên cũ của file đã đổi tên', () => {
  const A = `${D} Alpha.md`;
  const swap = async () => { await twoPass(three()); mkdirSync(at('P')); renameSync(at(A), at('P', 'a.md')); writeFileSync(at(A), 'của tôi'); };

  it('sửa ghi chú: ghi vào file đã đổi tên, file của người dùng giữ nguyên', async () => {
    await swap();
    const { r2 } = await twoPass(three('mới'));
    expect(r2.failed).toEqual([]);
    expect(read(A)).toBe('của tôi');
    expect(read('P', 'a.md')).toContain('mới');
    expect(tree()).toEqual([A, `${D} Beta.md`, `${D} Gamma.md`, 'P/a.md'].sort());
  });

  it('đổi tiêu đề: không đổi tên file của người dùng', async () => {
    await swap();
    await twoPass([note('a', 'Alpha 2'), ...three().slice(1)]);
    expect(read(A)).toBe('của tôi');
    expect(read('P', 'a.md')).toContain('Alpha 2');
  });

  it('xoá ghi chú: file đã đổi tên vào .trash/, file của người dùng ở lại', async () => {
    await swap();
    await twoPass(three().slice(1));
    expect(tree()).toEqual(['.trash/a.md', A, `${D} Beta.md`, `${D} Gamma.md`].sort());
    expect(read(A)).toBe('của tôi');
  });

  it('Xoá toàn bộ: xoá file đã đổi tên, giữ file của người dùng', async () => {
    await swap();
    expect(md.wipe(true)).toBe(3);
    expect(tree()).toEqual([A]);
  });

  it('người dùng xoá front matter, không có file nào khác mang id: vẫn ghi vào file đó, không báo lỗi, không có bản thứ hai', async () => {
    await twoPass(three());
    for (const t of ['Alpha', 'Beta']) writeFileSync(at(`${D} ${t}.md`), `# ${t}`);
    const { r2 } = await twoPass(three('mới'));
    expect(r2.failed).toEqual([]);
    expect(tree()).toEqual([A, `${D} Beta.md`, `${D} Gamma.md`].sort());
    expect(read(A)).toContain('mới'); expect(read(`${D} Beta.md`)).toContain('mới');
  });

  it('file đã đổi tên bị trình soạn YAML bỏ dấu nháy ở tawny_id: vẫn tìm được', async () => {
    await swap();
    writeFileSync(at('P', 'a.md'), read('P', 'a.md').replace('tawny_id: "a"', 'tawny_id: a'));
    await twoPass(three('mới'));
    expect(read(A)).toBe('của tôi'); expect(read('P', 'a.md')).toContain('mới');
  });

  it.skipIf(process.getuid?.() === 0)('thư mục chứa file đã đổi tên không đọc được: báo failed, không ghi, không chuyển, không xoá file của người dùng', async () => {
    await swap(); chmodSync(at('P'), 0);
    try {
      expect((await twoPass(three('mới'))).r2.failed).toEqual(['a']);
      expect((await twoPass(three('mới').slice(1))).r1.failed).toEqual(['a']);
      expect(read(A)).toBe('của tôi');
      md.wipe(true); expect(read(A)).toBe('của tôi');
    } finally { chmodSync(at('P'), 0o755); }
  });

  it.each(['depth', 'entries'] as const)('file đã đổi tên nằm ngoài giới hạn quét (%s): file của người dùng giữ nguyên, ghi chú ghi vào file khác', async k => {
    await swap(); SCAN_LIMITS[k] = k === 'depth' ? 0 : 4;
    const { r2 } = await twoPass(three('mới'));
    expect(r2.failed).toEqual([]); expect(read(A)).toBe('của tôi');
    expect(read(`${D} Alpha (2).md`)).toContain('mới');
    expect((await twoPass(three('mới'))).r1).toMatchObject({ need: [], failed: [], renamed: [] });
  });

  it('ngoài giới hạn quét, Xoá toàn bộ: file của người dùng ở lại', async () => {
    await swap(); SCAN_LIMITS.depth = 0;
    md.wipe(true); expect(read(A)).toBe('của tôi');
  });
});

describe('giới hạn quét và symlink', () => {
  it('bỏ qua thư mục ẩn và symlink: không nhận, không đổi file ở đó', async () => {
    await twoPass(three());
    const text = read(`${D} Alpha.md`); const outside = path.join(tmp, 'ngoài'); mkdirSync(outside);
    writeFileSync(path.join(outside, 'a.md'), text); symlinkSync(outside, at('link')); symlinkSync(path.join(outside, 'a.md'), at('a-link.md'));
    for (const d of ['.obsidian', '.git', '.trash']) { mkdirSync(at(d)); writeFileSync(at(d, 'a.md'), text); }
    unlinkSync(at(`${D} Alpha.md`));
    await twoPass(three('mới'));
    expect(read(`${D} Alpha.md`)).toContain('mới');
    for (const f of [path.join(outside, 'a.md'), at('.obsidian', 'a.md'), at('.git', 'a.md'), at('.trash', 'a.md')]) expect(readFileSync(f, 'utf8'), f).toBe(text);
  });

  it('thư mục con đã có trong chỉ mục bị thay bằng symlink: không ghi, không chuyển, không xoá file ở đích', async () => {
    await twoPass(three());
    mkdirSync(at('P')); renameSync(at(`${D} Alpha.md`), at('P', 'a.md')); renameSync(at(`${D} Beta.md`), at('P', 'b.md'));
    await twoPass(three());
    const outside = path.join(tmp, 'ngoài'); renameSync(at('P'), outside); symlinkSync(outside, at('P'));
    const before = tree(outside).map(f => readFileSync(path.join(outside, f), 'utf8'));
    const same = () => { expect(tree(outside)).toEqual(['a.md', 'b.md']); expect(tree(outside).map(f => readFileSync(path.join(outside, f), 'utf8'))).toEqual(before); };
    // Xoá toàn bộ khi chỉ mục còn trỏ vào P/
    const saved = readFileSync(storeFile, 'utf8');
    md.wipe(true); same();
    writeFileSync(storeFile, saved); writeFileSync(at(`${D} Gamma.md`), three()[2].content!); md = new MdFolder(storeFile);
    // Xoá ghi chú b, sửa ghi chú a
    await twoPass([note('a', 'Alpha', 'mới'), three()[2]]);
    same();
    expect(read(`${D} Alpha.md`)).toContain('mới');
  });

  it.each([['không có ảnh', undefined], ['có ảnh', [{ name: 'i.png', data: new Uint8Array([1]) }]]] as [string, Assets][])('thư mục con bị thay bằng symlink đúng lúc đang ghi (%s): không ghi qua link, không còn file tạm', async (_n, assets) => {
    const v = (body: string) => [note('a', 'Alpha', body, assets)];
    await twoPass(v('cũ'));
    mkdirSync(at('P')); renameSync(at(`${D} Alpha.md`), at('P', 'a.md')); await twoPass(v('cũ'));
    const outside = path.join(tmp, 'ngoài'); const text = read('P', 'a.md');
    io.beforeSync = () => { io.beforeSync = null; renameSync(at('P'), outside); symlinkSync(outside, at('P')); };
    expect((await sync(v('mới'))).failed).toEqual(['a']);
    expect(readFileSync(path.join(outside, 'a.md'), 'utf8')).toBe(text);
    expect(tree().filter(f => f.includes('.tawny-'))).toEqual([]);
    await twoPass(v('mới'));
    expect(read(`${D} Alpha.md`)).toContain('mới');
  });

  it('giới hạn độ sâu và số mục: ngoài giới hạn thì coi như không thấy, ghi file mới', async () => {
    await twoPass(three());
    mkdirSync(at('1', '2', '3'), { recursive: true });
    renameSync(at(`${D} Alpha.md`), at('1', '2', 'a.md')); renameSync(at(`${D} Beta.md`), at('1', '2', '3', 'b.md'));
    SCAN_LIMITS.depth = 2;
    await twoPass(three('mới'));
    expect(read('1', '2', 'a.md')).toContain('mới');
    expect(read('1', '2', '3', 'b.md')).not.toContain('mới');
    expect(existsSync(at(`${D} Beta.md`))).toBe(true);
    Object.assign(SCAN_LIMITS, limits, { entries: 2 });
    renameSync(at('1', '2', 'a.md'), at('1', '2', 'a2.md'));
    await twoPass(three('ba'));
    expect(read('1', '2', 'a2.md')).not.toContain('ba');
    // Thư mục của file cũ còn: ghi lại đúng chỗ cũ
    expect(read('1', '2', 'a.md')).toContain('ba');
  });

  it('chỉ quét thư mục con khi có mục mất file: ghi chú mới không nhận file trong thư mục con; file bị xoá không gây quét lại ở lượt hai', async () => {
    await twoPass(three());
    mkdirSync(at('P')); writeFileSync(at('P', 'd.md'), head('d', 'Delta'));
    await twoPass([...three(), note('d', 'Delta')]);
    expect(existsSync(at(`${D} Delta.md`))).toBe(true);
    unlinkSync(at(`${D} Alpha.md`));
    await sync(three().map(meta));
    expect(index().a.hash).toBe('');
  });
});
