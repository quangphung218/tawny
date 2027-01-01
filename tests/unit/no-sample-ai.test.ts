// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from '@typescript/typescript6'; // TS 7 không có JS API; gói tương thích chính thức giữ API 6.0
import { describe, expect, it } from 'vitest';
import { localSummary, sentences } from '../../src/ai/local-summary';
import { makeNotes } from '../../src/data/sample';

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

/* #66: tóm tắt nhanh trên máy được phép, vì nó chỉ chọn lại câu của chính ghi chú. Chữ mẫu thì vẫn không. */
describe('tóm tắt nhanh (src/ai/local-summary.ts) không có chữ mẫu', () => {
  it('mọi câu ở kết quả là câu có thật trong ghi chú tay hoặc lời thoại (chạy trên mọi ghi chú mẫu)', () => {
    let checked = 0;
    for (const n of makeNotes()) {
      const src = [n.raw, ...n.transcript.map(l => l[1])].join('\n');
      const e = localSummary(n as any, 0);
      for (const s of [...e.points, ...e.decisions, ...e.actions.map(a => a.text), ...e.questions]) { expect(src, n.id).toContain(s); checked++; }
      // Tổng quan là vài câu của ghi chú nối bằng dấu cách: bỏ hết các câu đó thì không còn chữ nào
      const rest = sentences(src).reduce((acc, s) => acc.replace(s, ' '), e.summary);
      expect(rest.trim(), n.id).toBe(''); checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('file không có chuỗi chữ nào dài như một câu (chỉ có danh sách từ dừng)', () => {
    const code = readFileSync('src/ai/local-summary.ts', 'utf8');
    const sf = ts.createSourceFile('local-summary.ts', code, ts.ScriptTarget.Latest, true);
    const long: string[] = [];
    const visit = (node: ts.Node) => {
      if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && /\p{L}{2,}(?:\s+\p{L}+){3,}/u.test(node.text) && !node.text.startsWith('và là của có')) long.push(node.text.slice(0, 60));
      ts.forEachChild(node, visit);
    };
    visit(sf);
    expect(long).toEqual([]);
  });
});
