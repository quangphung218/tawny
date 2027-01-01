// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/* #71: chỉ data/save.ts ghi khoá STORE_KEY. Ghi ở chỗ khác thì đi vòng qua lưu gộp: lần lưu gộp đang chờ sẽ ghi đè
   bằng state trong bộ nhớ, hoặc chỗ đó ghi đè chữ vừa gõ chưa lưu. Muốn ghi thì gọi save() hay saveSoon().
   Quét thô theo file: file nào vừa nhắc tới khoá (tên STORE_KEY, kể cả alias khi import, hay chuỗi khoá) vừa gọi setItem là vi phạm. */
const KEY = 'tawny-v1';
/** Khoá nháp khi gõ (store.ts DRAFT_KEY): cũng chỉ save.ts ghi */
const DRAFT = 'tawny-draft-v1';
/** File được phép, kèm lý do */
const ALLOWED: Record<string, string> = {
  'src/data/save.ts': 'chỗ ghi duy nhất khi app đang chạy (save, saveSoon, flushSave)',
  'src/data/store.ts': 'persist() trong load(): chạy lúc core/state tạo state, trước khi có state và trước mọi hẹn lưu gộp',
  'src/data/compact.ts': '#136 ghi lại các khoá sau khi tiến trình chính xoá localStorage: khoá chính qua save(); chỉ ghi thẳng bản chụp khi save() không ghi được (kho đang trống)',
};

export function storeKeyWriters(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([path]) => !(path in ALLOWED))
    .filter(([, text]) => (/\b(STORE_KEY|DRAFT_KEY)\b/.test(text) || text.includes(KEY) || text.includes(DRAFT)) && /\bsetItem\b/.test(text))
    .map(([path]) => path);
}

function walk(dir: string, out: Record<string, string> = {}) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|js|mjs)$/.test(name)) out[p] = readFileSync(p, 'utf8');
  }
  return out;
}

describe('chỉ data/save.ts ghi localStorage khoá STORE_KEY và DRAFT_KEY', () => {
  it('quét src/: không file nào khác gọi setItem với STORE_KEY', () => {
    expect(storeKeyWriters(walk('src'))).toEqual([]);
  });

  it('file được phép vẫn còn và vẫn là chỗ ghi (danh sách ngoại lệ không lỗi thời)', () => {
    for (const path of Object.keys(ALLOWED)) {
      const text = readFileSync(path, 'utf8');
      expect(/\bsetItem\(STORE_KEY\b/.test(text), path).toBe(true);
    }
  });

  // Mọi cách viết bắt được: mỗi dòng là một đoạn mã có thể thêm vào một file trong src/
  const MUTANTS: [string, string][] = [
    ['gọi thẳng', `import { STORE_KEY } from '../data/store';\nlocalStorage.setItem(STORE_KEY, JSON.stringify(state));`],
    ['xuống dòng sau dấu mở ngoặc', `import { STORE_KEY } from '../data/store';\nlocalStorage.setItem(\n  STORE_KEY,\n  raw,\n);`],
    ['alias lúc import', `import { STORE_KEY as K } from '../data/store';\nlocalStorage.setItem(K, raw);`],
    ['gán qua biến', `import { STORE_KEY } from '../data/store';\nconst k = STORE_KEY;\nwindow.localStorage.setItem(k, raw);`],
    ['import cả module', `import * as store from '../data/store';\nlocalStorage.setItem(store.STORE_KEY, raw);`],
    ['chuỗi khoá viết tay', `localStorage.setItem('${KEY}', raw);`],
    ['khoá nháp', `import { DRAFT_KEY } from '../data/store';\nlocalStorage.setItem(DRAFT_KEY, raw);`],
    ['chuỗi khoá nháp viết tay', `localStorage.setItem('${DRAFT}', raw);`],
    ['truy cập bằng ngoặc vuông', `import { STORE_KEY } from '../data/store';\nlocalStorage['setItem'](STORE_KEY, raw);`],
  ];
  for (const [name, code] of MUTANTS) {
    it(`bắt được: ${name}`, () => { expect(storeKeyWriters({ 'src/x.ts': code })).toEqual(['src/x.ts']); });
  }

  it('không bắt nhầm: đọc hay xoá khoá, ghi khoá khác', () => {
    expect(storeKeyWriters({
      'src/a.ts': `import { STORE_KEY } from '../data/store';\nlocalStorage.removeItem(STORE_KEY); localStorage.getItem(STORE_KEY);`,
      'src/b.ts': `localStorage.setItem(PENDING_KEY, raw);`,
    })).toEqual([]);
  });
});
