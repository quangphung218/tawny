// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { replaceState } from '../../src/core/state';
import { createFolder, FOLDER_NAME_MAX } from '../../src/data/folders';
import { blank } from '../../src/data/store';

// Mục 6 của tài liệu bàn giao phải tả đúng dữ liệu một thư mục (state.folders).
const spec = readFileSync('docs/spec/ban-giao-dev.md', 'utf8');

function foldersSection() {
  const start = spec.indexOf('**Một thư mục (`folders`):**');
  expect(start).toBeGreaterThan(-1);
  const end = spec.indexOf('**Phiên bản dữ liệu', start);
  expect(end).toBeGreaterThan(start);
  return spec.slice(start, end);
}

describe('docs/spec/ban-giao-dev.md: bảng folders', () => {
  it('nằm trong mục 6, ngay sau bảng ghi chú', () => {
    const data = spec.indexOf('## 6. Dữ liệu');
    const note = spec.indexOf('**Một ghi chú (`note`):**');
    const folder = spec.indexOf('**Một thư mục (`folders`):**');
    expect(data).toBeLessThan(note);
    expect(note).toBeLessThan(folder);
    expect(folder).toBeLessThan(spec.indexOf('## 7.'));
  });

  it('nêu đủ các khoá của thư mục do createFolder() tạo', () => {
    replaceState(blank());
    const keys = Object.keys(createFolder('Dự án'));
    const rows = foldersSection().split('\n').filter(l => l.startsWith('| `'));
    const documented = rows.flatMap(l => [...l.split('|')[1].matchAll(/`(\w+)`/g)].map(m => m[1]));
    expect(documented.sort()).toEqual([...keys].sort());
  });

  it('ghi đúng giới hạn tên và việc giữ ghi chú khi xoá thư mục', () => {
    const s = foldersSection();
    expect(s).toContain(`${FOLDER_NAME_MAX} ký tự`);
    expect(s).toMatch(/Xoá thư mục không xoá ghi chú/);
    expect(s).toContain("`folder: ''`");
    expect(s).toContain('Hoàn tác');
  });
});
