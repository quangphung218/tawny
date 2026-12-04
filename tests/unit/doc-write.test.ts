import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ollamaStream, stubChat } from './helpers/llm';
import { aiCfg } from '../../src/config/ai';
import { recCfg } from '../../src/config/recording';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import type { Template } from '../../src/data/types';
import { docMarkdown, docPrintHtml } from '../../src/docs/export';
import { builtinDocTemplates, docTemplateOf, parseSectionLines, sectionLines } from '../../src/docs/templates';
import { docSectionMessages, docSystem, parseSection, writeDoc } from '../../src/docs/write';
import { enDocTemplates } from '../../src/i18n/en/doc-templates';
import { viDocTemplates } from '../../src/i18n/vi/doc-templates';

/* #57 Viết tài liệu theo mẫu: prompt từng mục, mục trống được đánh dấu (không bịa), viết lại một mục không đụng mục khác,
   xuất Markdown có front-matter. Model giả trả stream của Ollama (helpers/llm.ts). */

const TPL: Template = { id: 'tpl-x', name: 'Biên bản', desc: '', sections: ['Mục đích', 'Quyết định', 'Việc cần làm'], guide: { 'Quyết định': 'Mỗi quyết định một dòng, ai chốt, vì sao' }, style: 'Trung lập, câu ngắn' };
const note = () => state.notes.find(x => x.id === 'n-retro')!;
/** Câu trả lời theo mục đang hỏi (đọc từ tin nhắn user) */
const sectionAsked = (body: any) => /"([^"]+)"/.exec(body.messages[1].content)![1];

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  aiCfg().llm.model = 'qwen2.5:7b';
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('prompt từng mục', () => {
  it('system có luật không bịa và NONE, văn phong của mẫu, Từ điển riêng, ngôn ngữ đầu ra', () => {
    const sys = docSystem(TPL, 'vi', 'Tawny\nwhisper.cpp\n');
    expect(sys).toContain('Không bịa');
    expect(sys).toContain('NONE');
    expect(sys).toContain('Văn phong của tài liệu: Trung lập, câu ngắn');
    expect(sys).toContain('Tawny, whisper.cpp');
    expect(sys).toContain('tiếng Việt');
  });
  it('không có văn phong, không có từ điển thì không có dòng đó', () => {
    const sys = docSystem({ style: '  ' }, 'en', '');
    expect(sys).not.toContain('Writing style');
    expect(sys).not.toContain('Spell these terms');
  });
  it('tin nhắn user chỉ hỏi một mục, kèm hướng dẫn của mục và danh sách mọi mục theo thứ tự', () => {
    const [sys, user] = docSectionMessages(TPL, 'Quyết định', 'vi', 'NGỮ CẢNH', { summary: 'Tóm tắt có sẵn' });
    expect(sys.content).toContain('NGỮ CẢNH');
    expect(sys.content).toContain('Tóm tắt có sẵn');
    expect(user.content).toContain('Chỉ viết mục "Quyết định"');
    expect(user.content).toContain('Mỗi quyết định một dòng, ai chốt, vì sao');
    expect(user.content).toContain('Mục đích · Quyết định · Việc cần làm');
  });
  it('mục không có hướng dẫn dùng câu mặc định', () => {
    const [, user] = docSectionMessages(TPL, 'Mục đích', 'en', 'CTX');
    expect(user.content).toContain('Cover what the section title asks for.');
  });
});

describe('parseSection', () => {
  it('NONE (kể cả có dấu chấm, chữ thường, trong ``` ) là mục trống', () => {
    for (const s of ['NONE', 'none.', ' **NONE** ', '```\nNONE\n```', '']) expect(parseSection(s, 'X')).toEqual({ body: '', empty: true });
  });
  it('bỏ dòng tiêu đề lặp lại tên mục và khối ``` bọc ngoài, giữ Markdown bên trong', () => {
    expect(parseSection('## Quyết định\n- Chọn A', 'Quyết định')).toEqual({ body: '- Chọn A', empty: false });
    expect(parseSection('```markdown\n- [ ] Gửi file\n```', 'Việc')).toEqual({ body: '- [ ] Gửi file', empty: false });
  });
  it('dòng tiêu đề khác tên mục thì giữ', () => {
    expect(parseSection('### Chi tiết\nabc', 'Quyết định').body).toBe('### Chi tiết\nabc');
  });
  it('chữ có NONE ở giữa câu không bị coi là trống', () => {
    expect(parseSection('Không ai nói NONE cả', 'X').empty).toBe(false);
  });
});

describe('writeDoc', () => {
  it('mỗi mục một lần gọi model, đúng thứ tự; tài liệu có đúng các mục của mẫu; mục NONE được đánh dấu trống', async () => {
    const chat = stubChat(call => ollamaStream(sectionAsked(call.body) === 'Quyết định' ? 'NONE' : `- nội dung ${sectionAsked(call.body)}`));
    const doc = await writeDoc(note(), TPL);
    expect(chat.calls.map(c => sectionAsked(c.body))).toEqual(TPL.sections);
    expect(doc.sections.map(s => s.title)).toEqual(TPL.sections);
    expect(doc.sections[1]).toEqual({ title: 'Quyết định', body: '', empty: true });
    expect(doc.sections[0]).toEqual({ title: 'Mục đích', body: '- nội dung Mục đích', empty: false });
    expect(doc).toMatchObject({ tpl: 'tpl-x', name: 'Biên bản', by: { provider: aiCfg().llm.provider, model: 'qwen2.5:7b' } });
  });
  it('Từ điển riêng đi vào prompt', async () => {
    recCfg().vocab = 'Tawny';
    const chat = stubChat(() => ollamaStream('x'));
    await writeDoc(note(), { ...TPL, sections: ['A'] });
    expect(chat.calls[0].body.messages[0].content).toContain('Tawny');
  });
  it('viết lại một mục: chỉ gọi model một lần, các mục khác giữ nguyên chữ (kể cả chữ người dùng đã sửa)', async () => {
    stubChat(call => ollamaStream(`v1 ${sectionAsked(call.body)}`));
    const prev = await writeDoc(note(), TPL);
    prev.sections[0].body = 'người dùng sửa tay';
    const chat = stubChat(() => ollamaStream('v2'));
    const doc = await writeDoc(note(), TPL, { prev, only: [2] });
    expect(chat.calls).toHaveLength(1);
    expect(sectionAsked(chat.calls[0].body)).toBe('Việc cần làm');
    expect(doc.sections.map(s => s.body)).toEqual(['người dùng sửa tay', 'v1 Quyết định', 'v2']);
    expect(prev.sections[2].body).toBe('v1 Việc cần làm'); // không sửa bản cũ tại chỗ
  });
  it('viết lại một mục sau khi mẫu đã bị sửa: theo các mục của tài liệu đang có', async () => {
    stubChat(call => ollamaStream(`v1 ${sectionAsked(call.body)}`));
    const prev = await writeDoc(note(), TPL);
    const edited = { ...TPL, sections: ['Khác hẳn'] };
    const chat = stubChat(() => ollamaStream('v2'));
    const doc = await writeDoc(note(), edited, { prev, only: [1] });
    expect(sectionAsked(chat.calls[0].body)).toBe('Quyết định');
    expect(doc.sections.map(s => s.title)).toEqual(TPL.sections);
  });
  it('lỗi model giữa chừng thì ném lỗi, không trả tài liệu dở', async () => {
    stubChat((_, i) => { if (i === 1) throw new TypeError('Failed to fetch'); return ollamaStream('ok'); });
    await expect(writeDoc(note(), TPL)).rejects.toMatchObject({ kind: 'net' });
  });
});

describe('mẫu tài liệu', () => {
  it('ít nhất 4 mẫu có sẵn ở mỗi ngôn ngữ, cùng id; hướng dẫn chỉ cho mục có trong mẫu; có văn phong', () => {
    for (const set of [enDocTemplates, viDocTemplates]) {
      expect(set.length).toBeGreaterThanOrEqual(4);
      for (const tp of set) {
        expect(Object.keys(tp.guide || {}).every(k => tp.sections.includes(k)), tp.id).toBe(true);
        expect(Object.keys(tp.guide || {})).toHaveLength(tp.sections.length);
        expect(tp.style).toBeTruthy();
      }
    }
    expect(enDocTemplates.map(x => x.id)).toEqual(viDocTemplates.map(x => x.id));
  });
  it('mẫu có sẵn không nằm trong Mẫu ghi chú (lưới không đổi); docTemplateOf tìm được cả hai loại', () => {
    expect(state.templates.some(x => x.id.startsWith('doc-'))).toBe(false);
    expect(docTemplateOf('doc-adr')!.sections).toEqual(builtinDocTemplates()[2].sections);
    expect(docTemplateOf('general')!.id).toBe('general');
  });
  it('ô Các mục: "Tên | hướng dẫn" đọc ra mục và hướng dẫn, ghi lại được đúng như cũ', () => {
    const r = parseSectionLines('Bối cảnh\nQuyết định | mỗi dòng một quyết định | có dấu | trong câu\n\n  \nBối cảnh | trùng thì bỏ\n | không tên thì bỏ');
    expect(r).toEqual({ sections: ['Bối cảnh', 'Quyết định'], guide: { 'Quyết định': 'mỗi dòng một quyết định | có dấu | trong câu' } });
    expect(parseSectionLines(sectionLines(r))).toEqual(r);
    expect(sectionLines({ sections: ['A', 'B'] })).toBe('A\nB');
  });
});

describe('xuất tài liệu', () => {
  it('Markdown có front-matter (tiêu đề, ngày, người dự, mẫu, trạng thái, model) rồi các mục; mục trống ghi rõ', async () => {
    const n = note();
    stubChat(call => ollamaStream(sectionAsked(call.body) === 'Quyết định' ? 'NONE' : '- ý "có ngoặc"'));
    n.doc = await writeDoc(n, TPL);
    const md = docMarkdown(n);
    expect(md.startsWith('---\ntitle: ')).toBe(true);
    expect(md).toContain(`title: ${JSON.stringify(n.title)}`);
    expect(md).toContain(`date: "${n.date}"`);
    expect(md).toContain('template: "Biên bản"');
    expect(md).toContain('status: "draft"');
    expect(md).toMatch(/generated_by: ".+ · qwen2\.5:7b"/);
    expect(md).toMatch(/attendees: \[".+"\]/);
    expect(md).toContain('## Quyết định\n\n_No information in the meeting._');
    expect(md).toContain('## Mục đích\n\n- ý "có ngoặc"');
    expect(md.indexOf('## Mục đích')).toBeLessThan(md.indexOf('## Quyết định'));
  });
  it('trang in escape mọi chữ', () => {
    const n = note();
    n.doc = { tpl: 'x', name: '<b>m</b>', sections: [{ title: '<i>t</i>', body: '<script>x</script>' }], at: 0 };
    const html = docPrintHtml(n);
    expect(html).not.toContain('<script>x');
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(html).toContain('&lt;i&gt;t&lt;/i&gt;');
  });
});
