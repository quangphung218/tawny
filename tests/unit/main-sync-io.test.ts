// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASELINE, compare, findSync, fmt, mainFiles, scan, UPDATE_HINT } from '../../scripts/main-sync-io.mjs';

/* #245 (#216): fs/child_process đồng bộ trong tiến trình chính làm mọi cửa sổ đứng. Số lời gọi mỗi file trong electron/ chỉ được giảm.
   Bớt lời gọi thì chạy `npm run lint:sync-io -- --update`. Cố ý thêm: `-- --update --allow-increase` và nêu lý do trong PR. */

const lines = (code: string) => findSync(code, 'x.ts');

describe('main-sync-io: đếm lời gọi đồng bộ', () => {
  it('fs.xxxSync, import tên riêng, alias import, destructuring require, child_process', () => {
    expect(lines("import fs from 'node:fs';\nfs.readFileSync('a');")).toEqual([2]);
    expect(lines("import * as f from 'fs';\nf.promises.readFile('a');\nf.writeFileSync('a', '');")).toEqual([3]);
    expect(lines("import { readFileSync } from 'node:fs';\nreadFileSync('a');")).toEqual([2]);
    expect(lines("import { readFileSync as rf } from 'node:fs';\nrf('a');")).toEqual([2]);
    expect(lines("const { statSync: st } = require('fs');\nst('a');")).toEqual([2]);
    expect(lines("import { execSync, execFileSync, spawnSync } from 'node:child_process';\nexecSync('x');\nexecFileSync('x');\nspawnSync('x');")).toEqual([2, 3, 4]);
    expect(lines("import cp from 'node:child_process';\ncp.execSync('x');")).toEqual([2]);
  });
  it('mọi cách viết hợp lệ: xuống dòng, element access, truyền làm giá trị, gọi qua .call', () => {
    expect(lines("fs\n  .readFileSync(\n    'a',\n  );")).toEqual([2]);
    expect(lines("fs['readFileSync']('a');")).toEqual([1]);
    expect(lines("files.filter(existsSync);")).toEqual([1]);
    expect(lines("function f(exists = existsSync) {}")).toEqual([1]);
    expect(lines("const o = { existsSync };")).toEqual([1]);
    expect(lines("readFileSync.call(null, 'a');")).toEqual([1]);
    expect(lines("const read = fs.readFileSync;\nread('a');")).toEqual([1]);
  });
  it('không đếm import, comment, chuỗi, kiểu, khoá object, bản async', () => {
    expect(lines("import { readFileSync } from 'node:fs';")).toEqual([]);
    expect(lines("// readFileSync('a')\n/* execSync() */\nconst s = 'writeFileSync';")).toEqual([]);
    expect(lines("type R = typeof fs.readFileSync;\nlet x: ReturnType<typeof spawnSync>;")).toEqual([]);
    expect(lines("const o = { readFileSync: 1 };")).toEqual([]);
    expect(lines("await fs.promises.readFile('a'); await readFile('a'); ipcRenderer.sendSync('x');")).toEqual([]);
  });
  it('quét cả thư mục con, bỏ .d.ts và file test', () => {
    const files = mainFiles();
    expect(files).toContain('electron/i18n/en.ts');
    expect(files).toContain('electron/main.ts');
    expect(files.some(f => /\.(d|test|spec)\.ts$/.test(f) || !f.endsWith('.ts'))).toBe(false);
  });
  it('so mốc: file mới có lời gọi là tăng từ 0; giảm được báo riêng', () => {
    const base = { total: 3, files: { 'electron/a.ts': 2, 'electron/b.ts': 1 } };
    const r = compare(base, { total: 3, files: { 'electron/a.ts': 3, 'electron/c.ts': 1 } });
    expect(r.grown).toEqual([{ key: 'electron/a.ts', was: 2, now: 3 }, { key: 'electron/c.ts', was: 0, now: 1 }]);
    expect(r.shrunk).toEqual([{ key: 'electron/b.ts', was: 1, now: 0 }]);
    expect(fmt(r.grown, { 'electron/a.ts': [4, 9, 12] })).toContain('electron/a.ts: 2 → 3 (dòng 4, 9, 12)');
  });
});

describe('main-sync-io: electron/ so với mốc', () => {
  const current = scan();
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const { grown, shrunk } = compare(baseline, current);

  it('không file nào thêm lời gọi đồng bộ (#245)', () => {
    expect(grown, `Lời gọi đồng bộ tăng:\n${fmt(grown, current.where)}\nDùng fs/promises trong tiến trình chính, hoặc nêu lý do trong PR rồi chạy \`${UPDATE_HINT} --allow-increase\`.`).toEqual([]);
  });
  it('mốc khớp số hiện tại (bớt lời gọi thì cập nhật mốc)', () => {
    expect(shrunk, `Ít lời gọi hơn mốc, chạy \`${UPDATE_HINT}\`:\n${fmt(shrunk)}`).toEqual([]);
    expect(baseline.total).toBe(current.total);
  });
});
