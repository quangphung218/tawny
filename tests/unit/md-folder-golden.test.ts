// @vitest-environment node
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { MdFolder, type MdSyncNote, type MdSyncResult } from '../../electron/md-folder-core';
import { MdFolder as MdFolderSync } from './fixtures/md-folder-core-sync';

/* #216: lần ghi đầu chạy async, không chặn main process. Kết quả trên đĩa phải giống hệt bản đồng bộ cũ.
   Kịch bản dưới chạy qua trùng tên, đổi tên, chỉ khác hoa thường (#193), tiêu đề "(n)", xoá vào .trash/, giữ lại (held), nhận lại
   theo tawny_id, ảnh, file lạ của người dùng. Sau mỗi bước chụp kết quả sync, cây file (cả file tạm) và chỉ mục.
   Bản cũ (fixtures/md-folder-core-sync.ts, nguyên văn f0a6ae3) và bản mới chạy cùng kịch bản trên hai thư mục cùng ổ, nên cùng luật
   hoa thường (APFS trên macOS, ext4 trên CI Linux). */

const temps: string[] = [];
afterEach(() => { for (const t of temps.splice(0)) rmSync(t, { recursive: true, force: true }); });

const fm = (id: string) => `---\ntawny_id: "${id}"\n---\n`;
type N = MdSyncNote;
const note = (id: string, title: string, body = 'nội dung', date = '2026-12-08', assets?: N['assets']): N => {
  const content = fm(id) + `# ${title}\n\n${body}\n`;
  return { id, date, title, hash: `${content.length}:${content}`, content, assets };
};
const meta = (n: N): N => ({ id: n.id, date: n.date, title: n.title, hash: n.hash });

/** Cây file dưới d: đường dẫn tương đối → nội dung (file .md: chữ, file khác: base64). Không bỏ file nào, kể cả `.tawny-*.tmp`. */
function tree(d: string, pre = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(d).sort()) {
    const p = path.join(d, name); const rel = pre + name; const st = lstatSync(p);
    if (st.isDirectory()) Object.assign(out, tree(p, rel + '/'));
    else if (st.isSymbolicLink()) out[rel] = 'symlink';
    else out[rel] = /\.md$/i.test(name) ? readFileSync(p, 'utf8') : 'b64:' + readFileSync(p).toString('base64');
  }
  return out;
}

interface Impl { pick(d: string): string; reset(): void; sync(d: string, n: N[], a?: boolean): MdSyncResult | Promise<MdSyncResult> }
type Step = { step: string; results: MdSyncResult[]; tree: Record<string, string>; index: unknown };

async function scenario(make: (storeFile: string) => Impl): Promise<Step[]> {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-md-golden-'))); temps.push(tmp);
  const dir = path.join(tmp, 'vault'); mkdirSync(dir);
  const storeFile = path.join(tmp, 'userData', 'md-folder.json');
  let md = make(storeFile); md.pick(dir);
  const index = () => { const s = JSON.parse(readFileSync(storeFile, 'utf8')); s.dir = s.dir === dir ? '<dir>' : s.dir; return s; };
  const steps: Step[] = [];
  let results: MdSyncResult[] = [];
  const call = async (notes: N[], allowTrash = false) => { const r = await md.sync(dir, notes, allowTrash); results.push(r); return r; };
  const twoPass = async (notes: N[], allowTrash = false) => {
    const r1 = await call(notes.map(meta), allowTrash);
    const need = new Set(r1.ok ? r1.need : []);
    await call(notes.map(n => (need.has(n.id) ? n : meta(n))), allowTrash);
  };
  const snap = (step: string) => { steps.push({ step, results, tree: tree(dir), index: index() }); results = []; };

  // File lạ của người dùng có sẵn: trùng tên, chỉ khác hoa thường, không phải ghi chú
  writeFileSync(path.join(dir, 'ghi-chu-rieng.md'), 'của tôi');
  writeFileSync(path.join(dir, '2026-12-08 A.md'), 'file A của tôi');
  writeFileSync(path.join(dir, '2026-12-08 Weekly sync.md'), 'weekly của tôi');
  const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  let notes: N[] = [
    note('a', 'Standup'), note('b', 'Standup'), note('c', 'STANDUP'),
    note('d', 'Sprint review (2)'), note('e', 'Kế hoạch (2026)'), note('f', 'A'),
    note('g', 'weekly sync'), note('h', '../../thoat-ra'), note('i', 'Có ảnh', 'x', '2026-12-08', [{ name: 'img-1.png', data: png }, { name: '../bad.png', data: png }]),
    note('j', 'Phỏng vấn'.normalize('NFD')), note('k', '', 'không tiêu đề', ''),
  ];
  await twoPass(notes); snap('first write');

  // Sửa nội dung, đổi tiêu đề, đổi chỉ hoa/thường (#193)
  notes = notes.map(n => n.id === 'a' ? note('a', 'Standup', 'đã sửa') : n.id === 'b' ? note('b', 'Retro') : n.id === 'g' ? note('g', 'Weekly sync') : n);
  await twoPass(notes); snap('edit, rename, case-only rename');

  // Xoá 2 ghi chú (không quá nửa): vào .trash/
  notes = notes.filter(n => n.id !== 'c' && n.id !== 'e');
  await twoPass(notes); snap('delete two');

  // Ghi chú mới cùng tên một file đã vào .trash/, rồi xoá luôn: tên trong .trash/ thêm số
  notes = [...notes, note('l', 'STANDUP', 'mới')];
  await twoPass(notes); snap('add same name as trashed');
  notes = notes.filter(n => n.id !== 'l');
  await twoPass(notes); snap('delete it again');

  // Chỉ mục mất: nhận lại theo tawny_id, không sinh " (2)"
  md.reset(); md = make(storeFile); md.pick(dir);
  notes = notes.map(n => n.id === 'f' ? note('f', 'A', 'sửa sau khi mất chỉ mục') : n);
  await twoPass(notes); snap('index lost, adopt by tawny_id');

  // Mở lại app (chỉ mục đọc từ đĩa), không đổi gì: không ghi
  md = make(storeFile);
  await twoPass(notes); snap('reopen, nothing changed');

  // Dữ liệu mẫu thay dữ liệu thật: giữ lại (held); người dùng đồng ý thì chuyển hết vào .trash/
  const sample = [note('s1', 'Dữ liệu mẫu')];
  await twoPass(sample); snap('held');
  await twoPass(sample, true); snap('allowTrash');
  return steps;
}

it('cây file, chỉ mục và kết quả sync giống hệt bản đồng bộ cũ', async () => {
  const want = await scenario(f => new MdFolderSync(f));
  const got = await scenario(f => new MdFolder(f));
  expect(got.map(s => s.step)).toEqual(want.map(s => s.step));
  for (let i = 0; i < want.length; i++) expect(got[i], want[i].step).toEqual(want[i]);
  // Kịch bản có chạm đủ các nhánh: đổi tên, .trash, held, ảnh, nhận lại
  const all = want.flatMap(s => s.results).filter(r => r.ok) as Extract<MdSyncResult, { ok: true }>[];
  expect(all.some(r => r.renamed.length)).toBe(true);
  expect(all.some(r => r.trashed.length)).toBe(true);
  expect(all.some(r => r.held)).toBe(true);
  expect(Object.keys(want[0].tree)).toContain('assets/img-1.png');
});
