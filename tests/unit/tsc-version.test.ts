// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* #259 TypeScript 7: gói `typescript` 7 không còn JS API, nên test và script dùng AST import `@typescript/typescript6`.
   Gói đó kéo `@typescript/old` (TypeScript 6) cũng khai bin `tsc`: `node_modules/.bin/tsc` có thể trỏ sang TS 6 tuỳ thứ tự
   npm link. Mọi chỗ chạy tsc phải gọi thẳng `node node_modules/typescript/bin/tsc` (TS 7), không gọi `tsc`/`npx tsc` trần. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const TSC7 = 'node node_modules/typescript/bin/tsc';

/** Lời gọi tsc trần: `npx tsc`; `tsc` đứng đầu lệnh shell (đầu chuỗi, sau `&&`, `||`, `;`, `|`, `run:`); chuỗi lệnh
    đầu tiên của `exec…(`/`spawn…(` bắt đầu bằng `tsc`. */
const BARE = /(?:\bnpx\s+(?:--\S+\s+)*tsc(?![\w-]))|(?:(?:^|&&|\|\||[;|]|\brun:)\s*tsc(?=\s|$))|(?:\b(?:exec|spawn)\w*\(\s*['"`]tsc(?=[\s'"`]))/;
const hasBareTsc = (cmd: string) => BARE.test(cmd);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e.startsWith('.') && e !== '.github') continue;
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|mjs|cjs|js|ya?ml|json)$/.test(e)) out.push(p);
  }
  return out;
}

describe('tsc: luôn chạy TypeScript 7', () => {
  it('node_modules/typescript/bin/tsc là bản 7', () => {
    const v = execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-v'], { cwd: ROOT, encoding: 'utf8' });
    expect(v).toMatch(/^Version 7\./);
  });

  it('bộ dò bắt mọi cách gọi tsc trần, bỏ qua lời gọi đường dẫn đầy đủ', () => {
    for (const bad of ['tsc --noEmit', 'vite build && tsc -p electron', 'npx tsc -p electron', 'npx --yes tsc', "execSync('tsc -p electron')",
      'execSync(`npx tsc -p electron --outDir "x"`)', 'a; tsc', 'a || tsc -b', 'tsc', '- run: tsc -p electron --noEmit', "spawnSync('tsc', ['-p', 'x'])"]) expect(hasBareTsc(bad), bad).toBe(true);
    for (const ok of [`${TSC7} --noEmit`, `vite build && ${TSC7} -p electron`, 'npx tsc6 -v', 'node scripts/ts-strict.mjs',
      '// file này đã có tsc -p electron kiểm', 'tsconfig.json', 'typecheck:strict',
      "path.join(dir, 'bin', 'tsc')", '`tsc --strict (renderer): ${n} lỗi`', "throw new Error(`tsc không chạy được`)"]) expect(hasBareTsc(ok), ok).toBe(false);
  });

  it('script npm không gọi tsc trần', () => {
    const scripts: Record<string, string> = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
    const bad = Object.entries(scripts).filter(([, cmd]) => hasBareTsc(cmd)).map(([k]) => k);
    expect(bad).toEqual([]);
    expect(scripts.typecheck).toBe(`${TSC7} --noEmit`);
    expect(scripts['typecheck:electron']).toBe(`${TSC7} -p electron --noEmit`);
  });

  it('workflow, test, script, electron/ không gọi tsc trần (bỏ dòng comment)', () => {
    const files = ['.github', 'tests', 'scripts', 'electron'].flatMap(d => walk(path.join(ROOT, d)));
    expect(files.length).toBeGreaterThan(50);
    const hits: string[] = [];
    for (const f of files) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|#|\*|\/\*)/.test(line)) return;
        if (path.relative(ROOT, f) === 'tests/unit/tsc-version.test.ts') return;
        if (hasBareTsc(line)) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('không import JS API từ `typescript` (TS 7 chỉ export version): dùng `@typescript/typescript6`', () => {
    const files = ['tests', 'scripts', 'electron', 'src'].flatMap(d => walk(path.join(ROOT, d))).filter(f => /\.(ts|mjs|cjs|js)$/.test(f));
    const hits = files.filter(f => /\bfrom\s+['"]typescript['"]|require\(\s*['"]typescript['"]\s*\)/.test(readFileSync(f, 'utf8')))
      .map(f => path.relative(ROOT, f));
    expect(hits).toEqual([]);
  });
});
