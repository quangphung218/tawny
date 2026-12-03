import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ollamaStream, stubChat, sumJSON } from './helpers/llm';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { folderPromptRule, suggestionFrom } from '../../src/ai/folder-suggest';
import { useFor } from '../../src/ai/providers';
import { enhancePair, enhanceReal, runSummary, sumSchema } from '../../src/ai/summary';

/* Gợi ý thư mục đi kèm lần gọi tóm tắt (P9): trường thu_muc trong JSON, tuỳ chọn, không bao giờ làm hỏng bản tóm tắt. */
const USE = { provider: 'ollama', model: 'qwen2.5:7b' };
/** Ghi chú chưa thuộc thư mục nào, có vài dòng lời thoại */
function looseNote(): any {
  const n: any = state.notes.find(x => x.id === 'n-retro');
  n.folder = ''; n.enhanced = null; delete n.versions; delete n.vActive; delete n.chunkCache; delete n.folderSuggest;
  return n;
}
/** JSON tóm tắt kèm thu_muc (bỏ trường khi folder là undefined) */
const withFolder = (folder: unknown) => JSON.stringify({ ...JSON.parse(sumJSON()), ...(folder === undefined ? {} : { thu_muc: folder }) });

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  aiCfg().llm.model = USE.model;
  Object.assign(rec, { active: false, noteId: null });
  ui.noteTab = 'mine'; ui.viewVer = {};
  history.replaceState(null, '', '#/note/n-retro');
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('folderPromptRule', () => {
  it('liệt kê tên thư mục hiện có trong ngoặc kép, nêu giới hạn 30 ký tự và chuỗi rỗng', () => {
    const rule = folderPromptRule(state.folders);
    expect(rule).toContain('"Product", "Hiring", "Customers", "Personal"');
    expect(rule).toContain('thu_muc');
    expect(rule).toContain('30 ký tự');
    expect(rule).toContain('chuỗi rỗng');
    // Cuộc họp tiếng Anh: cùng luật trong prompt English
    const en = folderPromptRule(state.folders, 'en');
    expect(en).toContain('"Product", "Hiring", "Customers", "Personal"');
    expect(en).toContain('at most 30 characters');
    expect(en).toContain('empty string');
  });
  it('tối đa 30 tên; chưa có thư mục nào thì vẫn cho gợi ý thư mục mới', () => {
    const many = Array.from({ length: 35 }, (_, i) => ({ id: 'f' + i, name: `TM ${i}`, color: '' }));
    const rule = folderPromptRule(many);
    expect(rule).toContain('"TM 29"');
    expect(rule).not.toContain('"TM 30"');
    expect(folderPromptRule([])).toContain('chưa có thư mục nào');
  });
});

describe('suggestionFrom', () => {
  it('thu_muc khớp thư mục có sẵn (không phân biệt hoa thường) thì trả folderId và model đã gợi ý', () => {
    const s = suggestionFrom({ thu_muc: ' cUSTOMERS ' }, looseNote(), USE);
    expect(s).toMatchObject({ folderId: 'khach-hang', name: 'Customers', by: USE });
    expect(typeof s!.at).toBe('number');
  });
  it('thu_muc là tên mới thì chỉ có name', () => {
    const s = suggestionFrom({ thu_muc: 'Đối tác' }, looseNote(), USE);
    expect(s).toMatchObject({ name: 'Đối tác' });
    expect(s!.folderId).toBeUndefined();
  });
  it('thiếu, rỗng, sai kiểu hoặc dài quá 30 ký tự thì không gợi ý', () => {
    const n = looseNote();
    for (const j of [{}, { thu_muc: '' }, { thu_muc: '   ' }, { thu_muc: 3 }, { thu_muc: ['Product'] }, { thu_muc: 'x'.repeat(31) }, null]) expect(suggestionFrom(j, n, USE)).toBeNull();
  });
  it('ghi chú đã có thư mục thì không gợi ý', () => {
    const n = looseNote(); n.folder = 'san-pham';
    expect(suggestionFrom({ thu_muc: 'Customers' }, n, USE)).toBeNull();
  });
});

describe('runSummary và enhanceReal: thu_muc đi cùng lần gọi tóm tắt', () => {
  it('sumSchema có thu_muc; system prompt có danh sách thư mục; vẫn một lần gọi model', async () => {
    expect(sumSchema('vi')).toContain('"thu_muc":"tên thư mục hoặc rỗng"}');
    // Ghi chú mẫu n-retro tiếng Anh: prompt và schema bản English
    expect(sumSchema('en')).toContain('"thu_muc":"folder name or empty"}');
    const { calls } = stubChat(() => ollamaStream(withFolder('Customers')));
    const r = await runSummary(looseNote(), useFor('ollama', USE.model));
    expect(calls).toHaveLength(1);
    expect(calls[0].body.messages[0].content).toContain('"Product", "Hiring", "Customers", "Personal"');
    expect(calls[0].body.messages[0].content).toContain(sumSchema('en'));
    expect(r.suggestion).toMatchObject({ folderId: 'khach-hang' });
    // thu_muc không vào bản tóm tắt
    expect(JSON.stringify(r.e)).not.toContain('Customers');
  });
  it('enhanceReal ghi folderSuggest khi có gợi ý', async () => {
    stubChat(() => ollamaStream(withFolder('Customers')));
    const n = looseNote();
    await enhanceReal(n, null);
    expect(n.enhanced.summary).toBe('Tổng quan A.');
    expect(n.folderSuggest).toMatchObject({ folderId: 'khach-hang', name: 'Customers', by: USE });
  });
  it('thiếu thu_muc hay quá dài: tóm tắt vẫn xong, gợi ý cũ giữ nguyên', async () => {
    const n = looseNote(); const old = { name: 'Cũ', at: 1 }; n.folderSuggest = old;
    stubChat(() => ollamaStream(withFolder(undefined)));
    await enhanceReal(n, null);
    expect(n.enhanced.summary).toBe('Tổng quan A.');
    expect(n.folderSuggest).toBe(old);
    stubChat(() => ollamaStream(withFolder('y'.repeat(40))));
    await enhanceReal(n, null);
    expect(n.versions).toHaveLength(2);
    expect(n.folderSuggest).toBe(old);
  });
  it('ghi chú đã có thư mục: không ghi folderSuggest', async () => {
    const n = looseNote(); n.folder = 'san-pham';
    stubChat(() => ollamaStream(withFolder('Customers')));
    await enhanceReal(n, null);
    expect(n.enhanced).not.toBeNull();
    expect(n.folderSuggest).toBeUndefined();
  });
});

describe('enhancePair: lấy gợi ý của bên thành công đầu tiên', () => {
  it('cả hai xong thì lấy Bản 1', async () => {
    stubChat(c => ollamaStream(withFolder(c.body.model === 'a:1' ? 'Customers' : 'Personal')));
    const n = looseNote();
    await enhancePair(n, [useFor('ollama', 'a:1'), useFor('ollama', 'b:1')]);
    expect(n.folderSuggest).toMatchObject({ folderId: 'khach-hang', by: { model: 'a:1' } });
  });
  it('Bản 1 lỗi thì lấy Bản 2', async () => {
    stubChat(c => { if (c.body.model === 'a:1') throw new TypeError('Failed to fetch'); return ollamaStream(withFolder('Đối tác')); });
    const n = looseNote();
    await enhancePair(n, [useFor('ollama', 'a:1'), useFor('ollama', 'b:1')]);
    expect(n.folderSuggest).toMatchObject({ name: 'Đối tác', by: { model: 'b:1' } });
  });
  it('Bản 1 xong mà không có gợi ý thì lấy gợi ý của Bản 2', async () => {
    stubChat(c => ollamaStream(withFolder(c.body.model === 'a:1' ? undefined : 'Customers')));
    const n = looseNote();
    await enhancePair(n, [useFor('ollama', 'a:1'), useFor('ollama', 'b:1')]);
    expect(n.versions).toHaveLength(2);
    expect(n.folderSuggest).toMatchObject({ folderId: 'khach-hang', by: { model: 'b:1' } });
  });
});
