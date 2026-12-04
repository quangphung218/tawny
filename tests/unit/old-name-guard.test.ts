// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* Guard đổi tên: app tên Tawny, repo không còn tên cũ nào ngoài các mục phát hành cũ của CHANGELOG.md.
   Quét mọi file đã track hoặc mới thêm (git ls-files, bỏ file nhị phân), mỗi dòng chuẩn hoá NFC rồi về chữ thường trước
   khi so, nên bắt được cả chữ có dấu viết hoa và chuỗi NFD (git grep -i bỏ sót hai kiểu này). Mẫu ghép từ nhiều mảnh
   để chính file này không khớp. */

const ROOT = path.resolve(import.meta.dirname, '../..');

/** Tên cũ (đã về chữ thường, NFC): tên hiển thị, tên mã, tên repo, khoá localStorage tiếng Việt của prototype */
export const OLD_NAME = new RegExp([
  'cú[ _-]?nốt',
  'cu[ _-]?n' + 'ot',
  'hoot' + 'note',
  'hat-ghi' + '-chu',
].join('|'));

/** Chỗ duy nhất được giữ tên cũ: các mục phát hành cũ của CHANGELOG.md ở gốc repo, từ tiêu đề 0.1.0 trở xuống (ghi đúng
    tên lúc phát hành, không viết lại). Mục Unreleased và các bản sau 0.1.0 nằm phía trên tiêu đề đó nên vẫn bị quét. */
export const HISTORY_FILE = 'CHANGELOG.md';
/** "## [0.1.0]", "## 0.1.0", "## [0.1.0] - 2026-12-04" */
const HISTORY_FROM = /^## \[?0\.1\.0\]?(?:\s.*)?$/;

/** Chỉ số dòng (từ 0) mà từ đó trở xuống được bỏ qua. File khác, hay CHANGELOG không có tiêu đề 0.1.0, thì quét cả file. */
export function historyStart(file: string, lines: string[]): number {
  if (file !== HISTORY_FILE) return Infinity;
  const i = lines.findIndex(l => HISTORY_FROM.test(l.trimEnd()));
  return i < 0 ? Infinity : i;
}

export interface OldNameHit { file: string; line: number; text: string }

/** Dòng còn tên cũ trong các file cho trước (đường dẫn tương đối tới gốc repo) */
export function oldNames(files: Iterable<[string, string]>): OldNameHit[] {
  const hits: OldNameHit[] = [];
  for (const [file, text] of files) {
    if (OLD_NAME.test(file.normalize('NFC').toLowerCase())) hits.push({ file, line: 0, text: file });
    const lines = text.split('\n');
    const from = historyStart(file, lines);
    lines.forEach((raw, i) => {
      if (i >= from || !OLD_NAME.test(raw.normalize('NFC').toLowerCase())) return;
      hits.push({ file, line: i + 1, text: raw.trim() });
    });
  }
  return hits;
}

function repoFiles(): [string, string][] {
  const list = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0').filter(Boolean);
  const out: [string, string][] = [];
  for (const f of new Set(list)) {
    let buf: Buffer;
    try { buf = readFileSync(path.join(ROOT, f)); } catch { continue; } // file đã xoá khỏi đĩa nhưng chưa git rm
    if (buf.includes(0)) continue;
    out.push([f, buf.toString('utf8')]);
  }
  return out;
}

/** Tên kênh IPC trong các lời gọi ipcMain/ipcRenderer/webContents (chuỗi literal), theo thứ tự gặp, không trùng */
export function ipcChannels(files: Iterable<[string, string]>): string[] {
  const call = /\b(?:ipcMain\.(?:handle|on)|ipcRenderer\.(?:send|sendSync|invoke|on)|webContents\.send|sender\.send|sender\.postMessage|wc\.send)\(\s*['"`]([^'"`]+)['"`]/g;
  const out = new Set<string>();
  for (const [, text] of files) for (const m of text.matchAll(call)) out.add(m[1]);
  return [...out];
}

describe('không còn tên cũ trong repo', () => {
  it('quét mọi file ngoài các mục cũ của CHANGELOG: không dòng nào còn tên cũ', () => {
    const files = repoFiles();
    expect(files.length).toBeGreaterThan(100);
    expect(oldNames(files).map(h => `${h.file}:${h.line}: ${h.text}`)).toEqual([]);
  });

  it('kênh IPC trong electron/ và src/ đều bắt đầu bằng tawny:', () => {
    const code = repoFiles().filter(([f]) => /^(electron|src)\/.*\.ts$/.test(f));
    const channels = ipcChannels(code);
    expect(channels.length).toBeGreaterThan(30);
    expect(channels.filter(c => !c.startsWith('tawny:'))).toEqual([]);
  });

  it('bộ quét kênh IPC bắt mọi cách gửi, kể cả xuống dòng', () => {
    const sample = [
      "ipcMain.handle('a:1', f); ipcMain.on(\"a:2\", f);",
      "ipcRenderer.send('a:3'); ipcRenderer.sendSync('a:4'); ipcRenderer.invoke('a:5'); ipcRenderer.on('a:6', f);",
      "win.webContents.send(\n  'a:7', x); e.sender.send('a:8'); e.sender.postMessage('a:9', {}, [p]); wc.send(`a:10`);",
    ].join('\n');
    expect(ipcChannels([['electron/x.ts', sample]])).toEqual(['a:1', 'a:2', 'a:3', 'a:4', 'a:5', 'a:6', 'a:7', 'a:8', 'a:9', 'a:10']);
  });
});

/* Mẫu thử ghép từ nhiều mảnh (J) để chính file này không khớp OLD_NAME */
const J = (...parts: string[]) => parts.join('');

describe('bộ quét bắt mọi cách viết tên cũ', () => {
  const NFD = (s: string) => s.normalize('NFD');
  const cases: [string, string][] = [
    ['tên hiển thị', J('Bắt đầu với C', 'ú Nốt')],
    ['viết hoa có dấu', J('/* C', 'Ú NỐT — HỆ THIẾT KẾ */')],
    ['NFD', NFD(J('Mở C', 'ú Nốt'))],
    ['NFD viết hoa', NFD(J('C', 'Ú NỐT'))],
    ['không dấu, cách', J('desc.name = "Cu', ' Not audio tap"')],
    ['tên gói', J('/Applications/Cu', 'Not.app')],
    ['bridge', J('window.cu', 'Not.whisper')],
    ['kiểu', J('type X = Cu', 'NotBridge')],
    ['IPC', J("ipcMain.handle('cu", "-not:http')")],
    ['biến môi trường', J('process.env.CU', '_NOT_HELPER')],
    ['helper', J('native/cu', 'not-helper')],
    ['repo', J('https://github.com/quangphung218/hoot', 'note')],
    ['repo viết hoa', J('HOOT', 'NOTE')],
    ['khoá localStorage cũ', J("const STORE_KEY = 'hat-ghi", "-chu-proto-v1';")],
    ['định dạng sao lưu cũ', J("format: 'cu", "-not-backup'")],
  ];
  it.each(cases)('%s', (_name, line) => {
    expect(oldNames([['src/x.ts', `ok\n${line}\n`]])).toEqual([{ file: 'src/x.ts', line: 2, text: line.trim() }]);
  });

  it('tên file cũ bị bắt', () => {
    expect(oldNames([[J('assets/icon/cu', 'not-a.svg'), '<svg/>']]).map(h => h.line)).toEqual([0]);
  });

  describe('CHANGELOG.md: chỉ các mục từ 0.1.0 trở xuống được giữ tên cũ', () => {
    const old = J('C', 'ú Nốt');
    const log = (head: string) => ['# Changelog', '', '## [Unreleased]', '', `- ${old} mới`, `- ngay trên ${old}`, head, '', `- ${old} cũ`, '## [0.0.9]', `- ${old} cũ hơn`].join('\n');
    const lines = (file: string, text: string) => oldNames([[file, text]]).map(h => h.line);
    it.each(['## [0.1.0]', '## 0.1.0', '## [0.1.0] - 2026-12-04', '## [0.1.0]  '])('tiêu đề "%s": quét Unreleased và dòng ngay trên, bỏ qua từ tiêu đề trở xuống', head => {
      expect(lines('CHANGELOG.md', log(head))).toEqual([5, 6]);
    });
    it('không có tiêu đề 0.1.0 (đổi tên, xoá): quét cả file', () => {
      expect(lines('CHANGELOG.md', log('## [0.1.1]'))).toEqual([5, 6, 9, 11]);
      expect(lines('CHANGELOG.md', log('### [0.1.0]'))).toEqual([5, 6, 9, 11]);
      expect(lines('CHANGELOG.md', old)).toEqual([1]);
    });
    it('CHANGELOG ở thư mục khác và các thư mục báo cáo đã bỏ: quét như file thường', () => {
      expect(lines('docs/a/CHANGELOG.md', log('## [0.1.0]'))).toEqual([5, 6, 9, 11]);
      for (const f of ['docs/reports/p28/a.md', 'tests/e2e/evidence/a.spec.ts', 'docs/thu-nghiem/a.md', 'docs/p13-evidence/README.md']) {
        expect(lines(f, old), f).toEqual([1]);
      }
    });
  });

  it('chữ thường gặp không bị bắt nhầm', () => {
    expect(oldNames([['src/x.ts', 'Tawny · focus not · document · cuộc họp · hat-ghi · notes']])).toEqual([]);
  });
});
