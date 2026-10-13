import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Canh đường trả kết quả mẫu đã xoá (src/ai/sample.ts) và test nháp không quay lại.
// src/data/sample.ts là dữ liệu mẫu lần đầu mở app, được phép import.
const GONE = ['src/ai/sample.ts', 'tests/unit/tmp-debug.test.ts'];
const SKIP = new Set(['node_modules', 'dist']);
const AI_SAMPLE = resolve('src/ai/sample');

function codeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(f => {
    if (SKIP.has(f)) return [];
    const p = join(dir, f);
    return statSync(p).isDirectory() ? codeFiles(p) : /\.[cm]?[jt]s$/.test(p) ? [p] : [];
  });
}
// Đường dẫn trong import/export … from, import('…') và require('…').
function specifiers(code: string): string[] {
  return [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)].map(m => m[1]);
}
function importsAiSample(file: string, spec: string) {
  if (/ai\/sample/.test(spec)) return true;
  return spec.startsWith('.') && resolve(dirname(file), spec).replace(/\.[cm]?[jt]s$/, '') === AI_SAMPLE;
}

describe('không còn module trả kết quả mẫu', () => {
  it('src/ai/sample.ts và tests/unit/tmp-debug.test.ts không có trong repo', () => {
    for (const file of GONE) expect(existsSync(file), file).toBe(false);
  });

  it('không file nào trong src/ và electron/ import ai/sample', () => {
    const files = ['src', 'electron'].flatMap(codeFiles);
    expect(files.length).toBeGreaterThan(0);
    const hits = files.flatMap(file => specifiers(readFileSync(file, 'utf8'))
      .filter(spec => importsAiSample(file, spec))
      .map(spec => `${relative('.', file)} → ${spec}`));
    expect(hits).toEqual([]);
  });

  it('bộ dò nhận ra import ai/sample nhưng bỏ qua data/sample', () => {
    expect(specifiers(`import { a } from '../ai/sample';\nconst m = await import("./sample");\nexport * from './x';`))
      .toEqual(['../ai/sample', './sample', './x']);
    expect(importsAiSample('src/screens/home.ts', '../ai/sample')).toBe(true);
    expect(importsAiSample('src/ai/chat.ts', './sample')).toBe(true);
    expect(importsAiSample('src/ai/chat.ts', './sample.js')).toBe(true);
    expect(importsAiSample('src/data/store.ts', './sample')).toBe(false);
    expect(importsAiSample('src/main.ts', './data/sample')).toBe(false);
  });
});
