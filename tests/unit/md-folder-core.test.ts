// @vitest-environment node
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileBase, idOfFile, MdFolder, nameFits, stemOf, type MdSyncNote } from '../../electron/md-folder-core';

/* Bản Markdown trong thư mục (#165), phía tiến trình chính: tên file an toàn, ghi tạm rồi rename, không đi theo symlink,
   không ghi đè file lạ, nhận lại file theo tawny_id, giữ lại khi một lần đồng bộ chuyển quá nhiều file vào .trash/. */

let tmp = '', dir = '', storeFile = '', md: MdFolder;
beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-md-')));
  dir = path.join(tmp, 'vault'); mkdirSync(dir);
  storeFile = path.join(tmp, 'userData', 'md-folder.json');
  md = new MdFolder(storeFile); md.pick(dir);
});
afterEach(() => { rmSync(tmp, { recursive: true, force: true }); });

const fm = (id: string) => `---\ntawny_id: "${id}"\n---\n`;
const note = (id: string, title: string, body = 'nội dung', date = '2026-12-08'): MdSyncNote => {
  const content = fm(id) + `# ${title}\n\n${body}\n`;
  return { id, date, title, hash: `${content.length}:${content}`, content };
};
const meta = (n: MdSyncNote): MdSyncNote => ({ id: n.id, date: n.date, title: n.title, hash: n.hash });
const ls = (d = dir) => readdirSync(d).filter(n => !n.startsWith('.tawny-')).sort();
const sync = async (notes: MdSyncNote[], allowTrash = false) => { const r = await md.sync(dir, notes, allowTrash); if (r.ok === false) throw new Error(r.kind); return r; };
/** Như renderer: lần đầu chỉ gửi hash, lần hai gửi nội dung của ghi chú cần ghi */
const twoPass = async (notes: MdSyncNote[], allowTrash = false) => {
  const r1 = await sync(notes.map(meta), allowTrash);
  const need = new Set(r1.need);
  const r2 = await sync(notes.map(n => (need.has(n.id) ? n : meta(n))), allowTrash);
  return { r1, r2 };
};

describe('tên file', () => {
  it('ký tự đường dẫn, "..", dấu chấm đầu, emoji, NFD: một tên an toàn nằm ngay trong thư mục', async () => {
    expect(fileBase('2026-12-08', 'Kế hoạch Q1/Q2: bản nháp')).toBe('2026-12-08 Kế hoạch Q1-Q2- bản nháp');
    expect(fileBase('2026-12-08', '../../etc/passwd')).toBe('2026-12-08 etc-passwd');
    expect(fileBase('', '..')).toBe('Untitled');
    expect(fileBase('x', '.hidden')).toBe('hidden');
    expect(fileBase('2026-12-08', 'Họp 🎉 team')).toBe('2026-12-08 Họp 🎉 team');
    expect(fileBase('2026-12-08', 'Phỏng vấn'.normalize('NFD'))).toBe('2026-12-08 ' + 'Phỏng vấn'.normalize('NFC'));
    expect(fileBase('2026-12-08', 'a\u0000b\nc\td')).toBe('2026-12-08 a-b-c-d');
    // dài: tối đa 200 byte UTF-8, không cắt giữa emoji
    const long = fileBase('2026-12-08', '🎉'.repeat(100));
    expect(Buffer.byteLength(long)).toBeLessThanOrEqual(200);
    expect(long.endsWith('\uD83C')).toBe(false);
    for (const b of [fileBase('2026-12-08', '../../x'), fileBase('', '/'), fileBase('', '\\..\\..')]) {
      expect(b).not.toMatch(/[/\\]/); expect(b.startsWith('.')).toBe(false);
    }
  });

  it('ghi chú tiêu đề xấu: file nằm ngay trong thư mục, không ra ngoài', async () => {
    await twoPass([note('n1', '../../thoat-ra'), note('n2', '/etc/passwd'), note('n3', 'C:\\Windows\\x'), note('n4', '..')]);
    expect(ls(tmp).sort()).toEqual(['userData', 'vault']);
    expect(ls()).toHaveLength(4);
    for (const f of ls()) expect(lstatSync(path.join(dir, f)).isFile()).toBe(true);
  });

  it('hai ghi chú cùng tiêu đề và ngày: hai tên khác nhau; chỉ khác hoa thường cũng khác nhau (macOS không phân biệt)', async () => {
    await twoPass([note('a', 'Standup'), note('b', 'Standup'), note('c', 'STANDUP')]);
    expect(ls()).toEqual(['2026-12-08 STANDUP (3).md', '2026-12-08 Standup (2).md', '2026-12-08 Standup.md']);
    expect(idOfFile(path.join(dir, '2026-12-08 Standup.md'))).toBe('a');
  });
});

describe('tạo, sửa, đổi tên, xoá', () => {
  it('tạo: lần đầu cần nội dung (need), lần hai ghi file', async () => {
    const { r1, r2 } = await twoPass([note('n1', 'Họp tuần')]);
    expect(r1.need).toEqual(['n1']);
    expect(r2.written).toEqual(['n1']);
    expect(readFileSync(path.join(dir, '2026-12-08 Họp tuần.md'), 'utf8')).toContain('# Họp tuần');
  });

  it('không đổi: không ghi lại, mtime giữ nguyên; sửa: chỉ ghi file của ghi chú đã sửa', async () => {
    await twoPass([note('n1', 'A'), note('n2', 'B')]);
    const a = path.join(dir, '2026-12-08 A.md'), b = path.join(dir, '2026-12-08 B.md');
    const old = new Date('2026-01-01T00:00:00Z'); utimesSync(a, old, old); utimesSync(b, old, old);
    const same = await twoPass([note('n1', 'A'), note('n2', 'B')]);
    expect(same.r1.need).toEqual([]);
    expect(statSync(a).mtime.getTime()).toBe(old.getTime());
    const edit = await twoPass([note('n1', 'A', 'đã sửa'), note('n2', 'B')]);
    expect(edit.r2.written).toEqual(['n1']);
    expect(readFileSync(a, 'utf8')).toContain('đã sửa');
    expect(statSync(b).mtime.getTime()).toBe(old.getTime());
  });

  it('đổi tiêu đề: đổi tên file (tìm theo id), không để lại file cũ', async () => {
    await twoPass([note('n1', 'Cũ')]);
    const { r1 } = await twoPass([note('n1', 'Mới')]);
    expect(r1.renamed).toEqual(['n1']);
    expect(ls()).toEqual(['2026-12-08 Mới.md']);
  });

  it('xoá ghi chú: file chuyển vào .trash/, không xoá; trùng tên trong .trash thì thêm số', async () => {
    await twoPass([note('n1', 'X'), note('n2', 'Y'), note('n3', 'Z'), note('n4', 'W')]);
    const { r1 } = await twoPass([note('n2', 'Y'), note('n3', 'Z'), note('n4', 'W')]);
    expect(r1.trashed).toEqual(['n1']);
    expect(ls()).not.toContain('2026-12-08 X.md');
    expect(ls(path.join(dir, '.trash'))).toEqual(['2026-12-08 X.md']);
    await twoPass([note('n5', 'X'), note('n2', 'Y'), note('n3', 'Z'), note('n4', 'W')]);
    await twoPass([note('n2', 'Y'), note('n3', 'Z'), note('n4', 'W')]);
    expect(ls(path.join(dir, '.trash'))).toEqual(['2026-12-08 X (2).md', '2026-12-08 X.md']);
  });

  it('.trash đã có file lạ cùng tên (không phải của app): không ghi đè, thêm số', async () => {
    await twoPass([note('n1', 'X'), note('n2', 'Y'), note('n3', 'Z')]);
    mkdirSync(path.join(dir, '.trash')); writeFileSync(path.join(dir, '.trash', '2026-12-08 X.md'), 'của tôi');
    await twoPass([note('n2', 'Y'), note('n3', 'Z')]);
    expect(readFileSync(path.join(dir, '.trash', '2026-12-08 X.md'), 'utf8')).toBe('của tôi');
    expect(ls(path.join(dir, '.trash'))).toEqual(['2026-12-08 X (2).md', '2026-12-08 X.md']);
  });

  it('file bị xoá ngoài app: lần sau ghi lại', async () => {
    await twoPass([note('n1', 'A')]);
    unlinkSync(path.join(dir, '2026-12-08 A.md'));
    const { r1, r2 } = await twoPass([note('n1', 'A')]);
    expect(r1.need).toEqual(['n1']); expect(r2.written).toEqual(['n1']);
    expect(ls()).toEqual(['2026-12-08 A.md']);
  });
});

/** Ổ của thư mục tạm có phân biệt hoa thường không (APFS mặc định: không; ext4 trên CI Linux: có). Thử bằng file thật, không đoán theo
    process.platform. */
function caseSensitive(d: string) {
  const p = path.join(d, '.case-probe'); writeFileSync(p, '');
  try { return !existsSync(path.join(d, '.CASE-PROBE')); } finally { unlinkSync(p); }
}
/** Ghi chỉ mục trực tiếp (như bản trước #193 đã ghi) */
const legacyIndex = (files: Record<string, string>) => writeFileSync(storeFile, JSON.stringify({ dir, files: Object.fromEntries(Object.entries(files).map(([id, name]) => [id, { name, hash: 'cũ' }])), assets: [], trashed: [] }));

describe('#193: tiêu đề kết thúc bằng "(n)", đổi chỉ hoa/thường', () => {
  it('"Sprint review (2)", "Kế hoạch (2026)": file đúng tên, đồng bộ lại (sửa nội dung, mở lại app) không đổi tên', async () => {
    await twoPass([note('n1', 'Sprint review (2)'), note('n2', 'Kế hoạch (2026)')]);
    const want = ['2026-12-08 Kế hoạch (2026).md', '2026-12-08 Sprint review (2).md'];
    expect(ls()).toEqual(want);
    const { r1 } = await twoPass([note('n1', 'Sprint review (2)', 'sửa'), note('n2', 'Kế hoạch (2026)', 'sửa')]);
    expect(r1.renamed).toEqual([]);
    expect(ls()).toEqual(want);
    // Mở lại app: chỉ mục đọc lại từ đĩa (base phải được giữ)
    md = new MdFolder(storeFile);
    expect((await twoPass([note('n1', 'Sprint review (2)', 'sửa lần hai'), note('n2', 'Kế hoạch (2026)', 'sửa lần hai')])).r1.renamed).toEqual([]);
    expect(ls()).toEqual(want);
    expect(readFileSync(path.join(dir, want[1]), 'utf8')).toContain('sửa lần hai');
  });

  it('đổi chỉ hoa/thường: đổi tên file tại chỗ, không thêm " (2)", không để lại file cũ; nội dung giữ', async () => {
    await twoPass([note('n1', 'weekly sync')]);
    const { r1 } = await twoPass([note('n1', 'Weekly sync')]);
    expect(r1.renamed).toEqual(['n1']);
    expect(ls()).toEqual(['2026-12-08 Weekly sync.md']);
    expect(idOfFile(path.join(dir, '2026-12-08 Weekly sync.md'))).toBe('n1');
    md = new MdFolder(storeFile);
    expect((await twoPass([note('n1', 'Weekly sync', 'sửa')])).r1.renamed).toEqual([]);
    expect(ls()).toEqual(['2026-12-08 Weekly sync.md']);
  });

  it('trùng tên thật: " (2)" vẫn có và giữ ổn định qua nhiều lần đồng bộ và khi mở lại app', async () => {
    await twoPass([note('a', 'Standup'), note('b', 'Standup'), note('c', 'Năm (2026)'), note('d', 'Năm (2026)')]);
    const want = ['2026-12-08 Năm (2026) (2).md', '2026-12-08 Năm (2026).md', '2026-12-08 Standup (2).md', '2026-12-08 Standup.md'];
    expect(ls()).toEqual(want);
    await twoPass([note('a', 'Standup', 'x'), note('b', 'Standup', 'y'), note('c', 'Năm (2026)', 'x'), note('d', 'Năm (2026)', 'y')]);
    md = new MdFolder(storeFile);
    expect((await twoPass([note('a', 'Standup', 'z'), note('b', 'Standup', 'z'), note('c', 'Năm (2026)', 'z'), note('d', 'Năm (2026)', 'z')])).r1.renamed).toEqual([]);
    expect(ls()).toEqual(want);
    expect(idOfFile(path.join(dir, '2026-12-08 Standup (2).md'))).toBe('b');
    expect(idOfFile(path.join(dir, '2026-12-08 Năm (2026) (2).md'))).toBe('d');
  });

  it('file lạ của người dùng chỉ khác hoa/thường: không bị đè (ổ không phân biệt hoa thường thì ghi chú lấy " (2)")', async () => {
    writeFileSync(path.join(dir, '2026-12-08 Weekly sync.md'), 'của tôi');
    await twoPass([note('n1', 'weekly sync')]);
    await twoPass([note('n1', 'Weekly sync')]);
    expect(readFileSync(path.join(dir, '2026-12-08 Weekly sync.md'), 'utf8')).toBe('của tôi');
    expect(ls()).toEqual(['2026-12-08 Weekly sync (2).md', '2026-12-08 Weekly sync.md']);
    expect(idOfFile(path.join(dir, '2026-12-08 Weekly sync (2).md'))).toBe('n1');
  });

  // Chỉ dựng được trên ổ phân biệt hoa thường (CI Linux): hai file "weekly sync.md" và "Weekly sync.md" cùng có. Trên APFS bỏ qua;
  // ca APFS thật (đổi tại chỗ) ở tests/e2e/electron/md-folder.spec.ts.
  it.runIf(caseSensitive(tmpdir()))('ổ phân biệt hoa thường: ghi chú "weekly sync" đổi thành "Weekly sync" khi người dùng đã có file "Weekly sync.md": không đè', async () => {
    await twoPass([note('n1', 'weekly sync')]);
    writeFileSync(path.join(dir, '2026-12-08 Weekly sync.md'), 'của tôi');
    await twoPass([note('n1', 'Weekly sync')]);
    expect(readFileSync(path.join(dir, '2026-12-08 Weekly sync.md'), 'utf8')).toBe('của tôi');
    expect(ls()).toEqual(['2026-12-08 Weekly sync (2).md', '2026-12-08 Weekly sync.md']);
  });

  it('chỉ mục có tên sai từ trước bản sửa ("(2) (2)") "(2) (2)": lần đồng bộ sau sửa về đúng tên; tên " (2)" do trùng thật thì giữ', async () => {
    writeFileSync(path.join(dir, '2026-12-08 Sprint review (2) (2).md'), fm('n1') + '# cũ\n');
    writeFileSync(path.join(dir, '2026-12-08 Standup.md'), fm('a') + '# cũ\n');
    writeFileSync(path.join(dir, '2026-12-08 Standup (2).md'), fm('b') + '# cũ\n');
    legacyIndex({ n1: '2026-12-08 Sprint review (2) (2).md', a: '2026-12-08 Standup.md', b: '2026-12-08 Standup (2).md' });
    md = new MdFolder(storeFile);
    const { r1 } = await twoPass([note('n1', 'Sprint review (2)'), note('a', 'Standup'), note('b', 'Standup')]);
    expect(r1.renamed).toEqual(['n1']);
    expect(ls()).toEqual(['2026-12-08 Sprint review (2).md', '2026-12-08 Standup (2).md', '2026-12-08 Standup.md']);
    expect(idOfFile(path.join(dir, '2026-12-08 Standup (2).md'))).toBe('b');
  });

  it('chỉ mục mất, nhận lại theo tawny_id file "Sprint review (2).md": không đổi tên', async () => {
    await twoPass([note('n1', 'Sprint review (2)')]);
    md.reset(); md = new MdFolder(storeFile); md.pick(dir);
    expect((await twoPass([note('n1', 'Sprint review (2)', 'mới')])).r1.renamed).toEqual([]);
    expect(ls()).toEqual(['2026-12-08 Sprint review (2).md']);
  });

  it('xoá ghi chú "Sprint review (2)": file vào .trash/ giữ nguyên tên', async () => {
    await twoPass([note('n1', 'Sprint review (2)'), note('n2', 'A'), note('n3', 'B')]);
    await twoPass([note('n2', 'A'), note('n3', 'B')]);
    expect(ls(path.join(dir, '.trash'))).toEqual(['2026-12-08 Sprint review (2).md']);
  });

  it('nameFits: so đúng từng ký tự; hậu tố " (n)" do trùng chỉ nhận khi tiêu đề không tự kết thúc bằng " (n)"', async () => {
    expect(nameFits('A.md', 'A')).toBe(true);
    expect(nameFits('A (2).md', 'A')).toBe(true);
    expect(nameFits('A (2).md', 'A (2)')).toBe(true);
    expect(nameFits('A (2) (2).md', 'A (2)')).toBe(false);
    expect(nameFits('a.md', 'A')).toBe(false);
    expect(nameFits('a (2).md', 'A')).toBe(false);
  });
});

describe('không ghi đè, không đi theo symlink', () => {
  it('file lạ của người dùng trùng tên: giữ nguyên, ghi chú lấy tên " (2)"', async () => {
    writeFileSync(path.join(dir, '2026-12-08 A.md'), 'của tôi');
    await twoPass([note('n1', 'A')]);
    expect(readFileSync(path.join(dir, '2026-12-08 A.md'), 'utf8')).toBe('của tôi');
    expect(ls()).toEqual(['2026-12-08 A (2).md', '2026-12-08 A.md']);
  });

  it('tên đích là symlink trỏ ra ngoài: thay chính link, file ngoài thư mục không đổi', async () => {
    const outside = path.join(tmp, 'outside.txt'); writeFileSync(outside, 'bí mật');
    await twoPass([note('n1', 'A')]);
    unlinkSync(path.join(dir, '2026-12-08 A.md'));
    symlinkSync(outside, path.join(dir, '2026-12-08 A.md'));
    await twoPass([note('n1', 'A', 'mới')]);
    expect(readFileSync(outside, 'utf8')).toBe('bí mật');
    expect(lstatSync(path.join(dir, '2026-12-08 A.md')).isSymbolicLink()).toBe(false);
    expect(readFileSync(path.join(dir, '2026-12-08 A.md'), 'utf8')).toContain('mới');
  });

  it('symlink lạ trùng tên lúc tạo mới: không coi là file của mình, không ghi qua link', async () => {
    const outside = path.join(tmp, 'outside.md'); writeFileSync(outside, fm('n1'));
    symlinkSync(outside, path.join(dir, '2026-12-08 A.md'));
    await twoPass([note('n1', 'A', 'mới')]);
    expect(readFileSync(outside, 'utf8')).toBe(fm('n1'));
    expect(ls()).toContain('2026-12-08 A (2).md');
  });

  it('thư mục bị thay bằng symlink, hay bị xoá: không ghi gì (missing)', async () => {
    await twoPass([note('n1', 'A')]);
    const other = path.join(tmp, 'other'); mkdirSync(other);
    rmSync(dir, { recursive: true }); symlinkSync(other, dir);
    expect(await md.sync(dir, [note('n1', 'A', 'mới')])).toEqual({ ok: false, kind: 'missing' });
    expect(readdirSync(other)).toEqual([]);
    unlinkSync(dir);
    expect(await md.sync(dir, [note('n1', 'A')])).toEqual({ ok: false, kind: 'missing' });
    expect(md.state()).toEqual({ dir, missing: true });
  });

  it('.trash là symlink: không chuyển file vào đó, file giữ nguyên chỗ cũ', async () => {
    await twoPass([note('n1', 'A'), note('n2', 'B'), note('n3', 'C')]);
    const outside = path.join(tmp, 'outside-trash'); mkdirSync(outside);
    symlinkSync(outside, path.join(dir, '.trash'));
    const { r1 } = await twoPass([note('n2', 'B'), note('n3', 'C')]);
    expect(r1.failed).toEqual(['n1']);
    expect(readdirSync(outside)).toEqual([]);
    expect(ls()).toContain('2026-12-08 A.md');
  });

  it('assets là symlink: không ghi ảnh; tên ảnh lạ (đường dẫn) bị bỏ', async () => {
    const outside = path.join(tmp, 'outside-assets'); mkdirSync(outside);
    symlinkSync(outside, path.join(dir, 'assets'));
    const n = { ...note('n1', 'A'), assets: [{ name: 'img-1.png', data: new Uint8Array([1]) }] };
    await md.sync(dir, [n]);
    expect(readdirSync(outside)).toEqual([]);
    unlinkSync(path.join(dir, 'assets'));
    await md.sync(dir, [{ ...note('n1', 'A', 'khác'), assets: [{ name: '../thoat.png', data: new Uint8Array([1]) }, { name: 'ok_1.png', data: new Uint8Array([2]) }] }]);
    expect(ls(path.join(dir, 'assets'))).toEqual(['ok_1.png']);
    expect(existsSync(path.join(dir, 'thoat.png'))).toBe(false);
  });

  it('thư mục khác thư mục đã chọn: từ chối (not-picked)', async () => {
    expect(await md.sync(tmp, [note('n1', 'A')])).toEqual({ ok: false, kind: 'not-picked' });
  });
});

describe('chỉ mục mất, tắt rồi bật lại, dữ liệu dự phòng', () => {
  it('chỉ mục mất (cài lại app, Xoá toàn bộ mà giữ file): nhận lại file theo tawny_id, không sinh " (2)"', async () => {
    await twoPass([note('n1', 'A'), note('n2', 'B')]);
    md.reset(); md = new MdFolder(storeFile); md.pick(dir);
    await twoPass([note('n1', 'A', 'mới'), note('n2', 'B')]);
    expect(ls()).toEqual(['2026-12-08 A.md', '2026-12-08 B.md']);
    expect(readFileSync(path.join(dir, '2026-12-08 A.md'), 'utf8')).toContain('mới');
  });

  it('chọn lại cùng thư mục giữ chỉ mục (bật lại không ghi lại file không đổi); thư mục khác thì chỉ mục mới', async () => {
    await twoPass([note('n1', 'A')]);
    md.pick(dir);
    expect((await sync([meta(note('n1', 'A'))])).need).toEqual([]);
    const d2 = path.join(tmp, 'vault2'); mkdirSync(d2); md.pick(d2);
    expect(await md.sync(d2, [meta(note('n1', 'A'))])).toMatchObject({ ok: true, need: ['n1'] });
  });

  it('một lần đồng bộ chuyển hơn nửa chỉ mục vào .trash/: giữ lại, báo held; allowTrash thì chuyển', async () => {
    await twoPass([note('n1', 'A'), note('n2', 'B'), note('n3', 'C'), note('n4', 'D')]);
    const { r1 } = await twoPass([note('s1', 'Dữ liệu mẫu')]);
    expect(r1.held).toBe(4);
    expect(ls()).toEqual(['2026-12-08 A.md', '2026-12-08 B.md', '2026-12-08 C.md', '2026-12-08 D.md', '2026-12-08 Dữ liệu mẫu.md']);
    const again = await twoPass([note('s1', 'Dữ liệu mẫu')], true);
    expect(again.r1.trashed.sort()).toEqual(['n1', 'n2', 'n3', 'n4']);
  });

  it('xoá ít ghi chú (không quá nửa, hay chỉ 1–2 file) thì chuyển ngay', async () => {
    await twoPass([note('n1', 'A'), note('n2', 'B')]);
    expect((await twoPass([])).r1.trashed.sort()).toEqual(['n1', 'n2']);
  });
});

describe('Xoá toàn bộ dữ liệu', () => {
  it('deleteFiles: xoá đúng file app đã ghi (ghi chú, ảnh, .trash), giữ file khác và thư mục của người dùng; bỏ chỉ mục', async () => {
    writeFileSync(path.join(dir, 'ghi-chu-rieng.md'), 'của tôi');
    await md.sync(dir, [{ ...note('n1', 'A'), assets: [{ name: 'img-1.png', data: new Uint8Array([1]) }] }, note('n2', 'B'), note('n3', 'C')]);
    await twoPass([note('n1', 'A'), note('n3', 'C')]);
    expect(md.wipe(true)).toBe(4);
    expect(ls()).toEqual(['ghi-chu-rieng.md']);
    expect(existsSync(storeFile)).toBe(false);
  });

  it('không chọn xoá file: file giữ nguyên, chỉ mục (chứa tiêu đề) bị bỏ', async () => {
    await twoPass([note('n1', 'Họp mật')]);
    expect(md.wipe(false)).toBe(0);
    expect(ls()).toEqual(['2026-12-08 Họp mật.md']);
    expect(existsSync(storeFile)).toBe(false);
    expect(md.state()).toBeNull();
  });
});

describe('ghi an toàn', () => {
  it('không để lại file tạm; chỉ mục ghi bằng rename (JSON đọc được)', async () => {
    await twoPass([note('n1', 'A')]);
    expect(readdirSync(dir).filter(n => n.startsWith('.tawny-'))).toEqual([]);
    expect(JSON.parse(readFileSync(storeFile, 'utf8')).files.n1.name).toBe('2026-12-08 A.md');
    expect(stemOf('2026-12-08 A (12).md')).toBe('2026-12-08 A');
  });
});
