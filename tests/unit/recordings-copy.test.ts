// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { tIn } from '../../src/i18n';

/* #172: chỗ trống của màn Ghi âm liệt kê đủ định dạng mà nhập file nhận (transcript.drop.types), ở mọi ngôn ngữ. */
describe('màn Ghi âm trống: định dạng file khớp nhập file', () => {
  for (const l of ['en', 'vi'] as const) {
    it(l, () => {
      const types = tIn(l, 'transcript.drop.types').split(',').map(s => s.trim());
      expect(types.length).toBe(10);
      const body = tIn(l, 'recordings.empty.body');
      for (const ext of types) expect(body).toContain(ext);
    });
  }
});
