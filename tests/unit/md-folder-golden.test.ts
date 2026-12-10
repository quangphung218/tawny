// @vitest-environment node
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { MdFolder, type MdSyncNote, type MdSyncResult } from '../../electron/md-folder-core';

/* #216: lần ghi đầu chạy async, không chặn main process. Kết quả trên đĩa phải giống hệt bản đồng bộ cũ.
   Kịch bản dưới chạy qua trùng tên, đổi tên, chỉ khác hoa thường (#193), tiêu đề "(n)", xoá vào .trash/, giữ lại (held), nhận lại
   theo tawny_id, ảnh, file lạ của người dùng. Sau mỗi bước chụp kết quả sync, cây file (cả file tạm) và chỉ mục, rồi so với
   fixtures/md-folder-golden.json. Fixture chụp từ bản đồng bộ cũ (f0a6ae3), một bản cho ổ không phân biệt hoa thường (APFS mặc định,
   "ci") và một bản cho ổ phân biệt hoa thường (ext4 trên CI Linux, "cs"; chụp trên ổ APFS case-sensitive).
   Chụp lại (chỉ khi cố ý đổi hành vi): MD_GOLDEN_WRITE=1 npx vitest run tests/unit/md-folder-golden.test.ts */

const FIXTURE = path.join(__dirname, 'fixtures', 'md-folder-golden.json');
let tmp = '', dir = '', storeFile = '', md: MdFolder;
beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-md-golden-')));
  dir = path.join(tmp, 'vault'); mkdirSync(dir);
  storeFile = path.join(tmp, 'userData', 'md-folder.json');
  md = new MdFolder(storeFile); md.pick(dir);
});
afterEach(() => { rmSync(tmp, { recursive: true, force: true }); });

function caseSensitive(d: string) {
  const p = path.join(d, '.case-probe'); writeFileSync(p, '');
  try { return !existsSync(path.join(d, '.CASE-PROBE')); } finally { unlinkSync(p); }
}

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
const index = () => { const s = JSON.parse(readFileSync(storeFile, 'utf8')); s.dir = s.dir === dir ? '<dir>' : s.dir; return s; };

type Step = { step: string; results: MdSyncResult[]; tree: Record<string, string>; index: unknown };

async function scenario(): Promise<Step[]> {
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
  md.reset(); md = new MdFolder(storeFile); md.pick(dir);
  notes = notes.map(n => n.id === 'f' ? note('f', 'A', 'sửa sau khi mất chỉ mục') : n);
  await twoPass(notes); snap('index lost, adopt by tawny_id');

  // Mở lại app (chỉ mục đọc từ đĩa), không đổi gì: không ghi
  md = new MdFolder(storeFile);
  await twoPass(notes); snap('reopen, nothing changed');

  // Dữ liệu mẫu thay dữ liệu thật: giữ lại (held); người dùng đồng ý thì chuyển hết vào .trash/
  const sample = [note('s1', 'Dữ liệu mẫu')];
  await twoPass(sample); snap('held');
  await twoPass(sample, true); snap('allowTrash');
  return steps;
}

it('cây file, chỉ mục và kết quả sync giống hệt bản đồng bộ cũ (golden)', async () => {
  const mode = caseSensitive(tmp) ? 'cs' : 'ci';
  const got = await scenario();
  if (process.env.MD_GOLDEN_WRITE === '1') {
    const all = existsSync(FIXTURE) ? JSON.parse(readFileSync(FIXTURE, 'utf8')) : {};
    all[mode] = got; mkdirSync(path.dirname(FIXTURE), { recursive: true });
    writeFileSync(FIXTURE, JSON.stringify(all, null, 1) + '\n');
  }
  const want = JSON.parse(readFileSync(FIXTURE, 'utf8'))[mode];
  expect(want, `fixture thiếu bản "${mode}"`).toBeTruthy();
  expect(got.map(s => s.step)).toEqual(want.map((s: Step) => s.step));
  for (let i = 0; i < want.length; i++) expect(got[i], want[i].step).toEqual(want[i]);
});
