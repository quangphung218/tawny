import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '../../src/i18n/en';
import { vi } from '../../src/i18n/vi';

/* #155 mục 6: prototype có handler share-send / integration chờ 900–1100 ms rồi báo "Đã gửi tới Slack/Notion" mà không gửi gì.
   Guard toàn repo: không còn handler giả, không còn chữ "đã gửi/đã kết nối" của chúng, settings không còn integrations.
   Khi có tích hợp thật (Slack, Notion, Google Docs) thì chữ báo gửi xong phải đi kèm response 2xx: thêm lại khoá ở đây kèm lý do. */
const ROOT = path.resolve(import.meta.dirname, '../..');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => { const p = path.join(dir, n); return statSync(p).isDirectory() ? files(p) : /\.ts$/.test(n) ? [p] : []; });
}
const src = files(path.join(ROOT, 'src')).filter(f => !f.includes(`${path.sep}i18n${path.sep}`));

describe('không còn handler gửi giả (#155)', () => {
  it('không handler nào tên share-send hay integration', () => {
    // mọi cách viết case: 'x', "x", `x`, có hay không dấu cách
    const bad = src.filter(f => /case\s*['"`](share-send|integration)['"`]/.test(readFileSync(f, 'utf8')) || /data-action=\\?["'](share-send|integration)\\?["']/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
  it('không còn khoá chữ báo đã gửi / đã kết nối giả, en và vi', () => {
    for (const dict of [en, vi] as Record<string, any>[]) {
      const keys = Object.keys(dict.events || {});
      expect(keys.filter(k => /^(share\.(sent|emailSent|notConnected)|integration\.)/.test(k))).toEqual([]);
    }
  });
  it('không chỗ nào đọc settings.integrations', () => {
    // Ngoại lệ: migrate.ts (migration v10 xoá trường này khỏi dữ liệu cũ)
    const bad = src.filter(f => !f.endsWith(path.join('data', 'migrate.ts')) && /\.integrations\b|integrations\s*:/.test(readFileSync(f, 'utf8')));
    expect(bad.map(f => path.relative(ROOT, f))).toEqual([]);
  });
});
