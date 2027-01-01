// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '../../src/i18n/en';
import { vi } from '../../src/i18n/vi';

/* #155 mục 6: prototype có handler share-send / integration chờ 900–1100 ms rồi báo "Đã gửi tới Slack/Notion" mà không gửi gì.
   Guard toàn repo: không còn handler giả, không còn chữ "đã gửi/đã kết nối" của chúng, settings không còn integrations.
   Slack và Notion nay gửi thật (mục 1, 2): chữ báo gửi xong là send.done.*, chỉ src/export/send-to.ts dùng (Gửi thử: src/screens/integrations.ts), sau khi tiến trình chính trả ok
   (mọi yêu cầu đều 2xx; tests/unit/send-doc.test.ts, send-electron.test.ts). */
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
  it('chữ báo gửi xong của Slack, Notion chỉ ở một chỗ, sau khi có kết quả ok', () => {
    const used = src.filter(f => /send\.done\.|send\.test\.(slackOk|notionOk)/.test(readFileSync(f, 'utf8'))).map(f => path.relative(ROOT, f).split(path.sep).join('/')).sort();
    expect(used).toEqual(['src/export/send-to.ts', 'src/screens/integrations.ts']);
    const code = readFileSync(path.join(ROOT, 'src/export/send-to.ts'), 'utf8'); expect(code.indexOf("if (!('kind' in r))")).toBeGreaterThan(0); expect(code.indexOf('send.done.')).toBeGreaterThan(code.indexOf("if (!('kind' in r))"));
  });
});
