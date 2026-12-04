// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* Guard link tài liệu: mọi link tương đối trong file Markdown đã track (docs/, README và các file .md khác của repo) trỏ tới
   file hay thư mục có trong repo. Bắt link còn sót khi xoá hay đổi tên tài liệu. Link ra ngoài (http:, mailto:…) và link chỉ
   có #anchor không kiểm. Bỏ qua khối code và `code` trong dòng: đó là ví dụ, không phải link. */

const ROOT = path.resolve(import.meta.dirname, '../..');

export interface BrokenLink { file: string; line: number; target: string }

/** Đích của mọi link trong một file Markdown, kèm số dòng: [a](x), ![a](x), [a](<x y>), [a](x "tiêu đề"), [a]: x, href/src HTML */
export function linkTargets(text: string): { line: number; target: string }[] {
  const out: { line: number; target: string }[] = [];
  let fence: string | null = null;
  text.split('\n').forEach((raw, i) => {
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(raw);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length) fence = null;
      return;
    }
    if (open) { fence = open[1]; return; }
    const line = raw.replace(/(`+)[^`]*?\1/g, '');
    const push = (t: string) => out.push({ line: i + 1, target: t.trim() });
    for (const m of line.matchAll(/\]\(\s*(?:<([^>]*)>|([^)\s]+))/g)) push(m[1] ?? m[2]);
    for (const m of line.matchAll(/^\s{0,3}\[[^\]]+\]:\s*(?:<([^>]*)>|(\S+))/g)) push(m[1] ?? m[2]);
    for (const m of line.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) push(m[1] ?? m[2]);
  });
  return out;
}

/** Đường dẫn (từ gốc repo) mà link trỏ tới, hoặc null nếu không phải link tương đối tới file */
export function resolveTarget(file: string, target: string): string | null {
  if (!target || target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) return null;
  let p = target.replace(/[?#].*$/, '');
  if (!p) return null;
  try { p = decodeURIComponent(p); } catch { /* giữ nguyên nếu không giải mã được */ }
  const joined = p.startsWith('/') ? p.slice(1) : path.posix.join(path.posix.dirname(file), p);
  return path.posix.normalize(joined).replace(/\/$/, '');
}

/** Link tương đối hỏng trong các file Markdown cho trước. `exists` nhận đường dẫn từ gốc repo (file hoặc thư mục). */
export function brokenLinks(files: Iterable<[string, string]>, exists: (p: string) => boolean): BrokenLink[] {
  const hits: BrokenLink[] = [];
  for (const [file, text] of files) {
    for (const { line, target } of linkTargets(text)) {
      const p = resolveTarget(file, target);
      if (p === null) continue;
      if (!exists(p)) hits.push({ file, line, target });
    }
  }
  return hits;
}

/** File đã track hoặc mới thêm. Xoá tài liệu bằng git rm, không thì file vẫn được tính là còn. */
function repoPaths(): string[] {
  const list = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0').filter(Boolean);
  return [...new Set(list)];
}

/** Tập file và mọi thư mục cha của chúng (link tới thư mục cũng hợp lệ). Đích ra ngoài repo (../ ở gốc) không có trong tập. */
function existsIn(files: string[]): (p: string) => boolean {
  const all = new Set<string>(['', '.']);
  for (const f of files) {
    all.add(f);
    for (let d = path.posix.dirname(f); d !== '.'; d = path.posix.dirname(d)) all.add(d);
  }
  return p => all.has(p);
}

describe('link tương đối trong tài liệu', () => {
  it('mọi link tương đối trong file .md đã track trỏ tới file có thật', () => {
    const paths = repoPaths();
    const md = paths.filter(f => f.endsWith('.md'));
    expect(md).toEqual(expect.arrayContaining(['README.md', 'docs/README.md', 'docs/phat-trien.md']));
    const files = md.map(f => [f, readFileSync(path.join(ROOT, f), 'utf8')] as [string, string]);
    const broken = brokenLinks(files, existsIn(paths));
    expect(broken.map(h => `${h.file}:${h.line}: ${h.target}`)).toEqual([]);
  });
});

describe('bộ quét link bắt mọi cách viết', () => {
  const exists = existsIn(['docs/a.md', 'docs/img/x.png', 'README.md', 'tests/T.md', 'docs/thư mục/b.md']);
  const check = (text: string, file = 'docs/README.md') => brokenLinks([[file, text]], exists).map(h => h.target);

  it.each([
    ['link thường', '[a](gone.md)', 'gone.md'],
    ['ảnh', '![a](img/gone.png)', 'img/gone.png'],
    ['kèm anchor', '[a](gone.md#muc-1)', 'gone.md#muc-1'],
    ['kèm tiêu đề', '[a](gone.md "Tiêu đề")', 'gone.md'],
    ['ngoặc nhọn', '[a](<gone file.md>)', 'gone file.md'],
    ['tham chiếu', '[a]: gone.md', 'gone.md'],
    ['tham chiếu ngoặc nhọn', '   [a]: <gone.md> "t"', 'gone.md'],
    ['HTML href', '<a href="gone.md">a</a>', 'gone.md'],
    ['HTML src nháy đơn', "<img src='img/gone.png'>", 'img/gone.png'],
    ['thư mục cha', '[a](../gone.md)', '../gone.md'],
    ['từ gốc repo', '[a](/docs/gone.md)', '/docs/gone.md'],
    ['thư mục đã xoá', '[a](p3-evidence/)', 'p3-evidence/'],
    ['ra ngoài repo', '[a](../../x.md)', '../../x.md'],
    ['trong bảng', '| [a](gone.md) | x |', 'gone.md'],
    ['sau code trong dòng', '`x` [a](gone.md)', 'gone.md'],
  ])('%s', (_name, text, target) => {
    expect(check(`ok\n${text}\n`)).toEqual([target]);
  });

  it('link đúng không bị bắt', () => {
    const ok = [
      '[a](a.md)', '[a](./a.md#x)', '[a](img/x.png)', '[a](../README.md)', '[a](../tests/T.md)', '[a](/README.md)',
      '[a](img/)', '[a](img)', '[a](thư%20mục/b.md)', '[a](<thư mục/b.md>)', '[a](a.md?raw=1)', '[a](..)',
    ].join('\n');
    expect(check(ok)).toEqual([]);
  });

  it('link ra ngoài, anchor và ví dụ trong code không kiểm', () => {
    const skip = [
      '[a](https://x.y/gone.md)', '[a](mailto:a@b.c)', '[a](#muc)', '[a](//cdn/x.md)', '`[a](gone.md)`',
      '```md', '[a](gone.md)', '```', '~~~', '<a href="gone.md">', '~~~',
    ].join('\n');
    expect(check(skip)).toEqual([]);
  });

  it('khối code chưa đóng: phần sau không kiểm, khối khác loại không đóng nhau', () => {
    expect(check('```\n~~~\n[a](gone.md)\n```\n[b](gone2.md)')).toEqual(['gone2.md']);
  });

  it('số dòng và file đúng', () => {
    expect(brokenLinks([['tests/T.md', 'x\n\n[a](gone.md)']], exists)).toEqual([{ file: 'tests/T.md', line: 3, target: 'gone.md' }]);
  });
});
