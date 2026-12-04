import { aiCfg, LLM_PROVIDERS } from '../config/ai';
import { recCfg } from '../config/recording';
import type { DocSection, Note, NoteDoc, Template } from '../data/types';
import type { Locale } from '../i18n';
import { llmChat } from '../ai/llm';
import { meetingLang, outputRule, p } from '../ai/prompts';
import { meetingContext } from '../ai/summary';

/* ---------- Viết tài liệu theo mẫu (#57) ----------
   Mỗi mục một lần gọi model, prompt ngắn: model nhỏ chạy trên máy làm theo prompt dài có cấu trúc kém. Model trả đúng
   NONE khi cuộc họp không có thông tin cho mục, app ghi mục đó là "Chưa có thông tin" thay vì để model bịa.
   Tài liệu luôn có đúng các mục của mẫu, theo đúng thứ tự (docFromTemplate). */

/** Chữ model trả khi mục không có thông tin */
export const NONE = 'NONE';
/** Ngữ cảnh cuộc họp gửi kèm mỗi mục: nhỏ hơn tóm tắt vì gửi lại cho từng mục */
export const DOC_CTX_CHARS = 16000;

/** Phần system của prompt: luật không bịa, văn phong của mẫu, Từ điển riêng, ngôn ngữ đầu ra */
export function docSystem(tpl: Pick<Template, 'style'>, l: Locale, vocab = ''): string {
  const words = String(vocab || '').split('\n').map(x => x.trim()).filter(Boolean).join(', ');
  return [p(l, 'prompts.docSystem'), tpl.style && tpl.style.trim() ? p(l, 'prompts.docStyle', { style: tpl.style.trim() }) : '', words ? p(l, 'prompts.docVocab', { vocab: words }) : '', outputRule(l)].filter(Boolean).join('\n');
}
/** Tin nhắn gửi model cho một mục. ctx: ngữ cảnh cuộc họp (meetingContext), summary: tổng quan đã có (nếu có). */
export function docSectionMessages(tpl: Pick<Template, 'name' | 'sections' | 'guide' | 'style'>, section: string, l: Locale, ctx: string, opts: { vocab?: string; summary?: string } = {}) {
  const guide = (tpl.guide && tpl.guide[section] && tpl.guide[section].trim()) || p(l, 'prompts.docNoGuide');
  const sum = opts.summary && opts.summary.trim() ? `\n\n${p(l, 'prompts.currentSummary', { summary: opts.summary.trim() })}` : '';
  return [
    { role: 'system', content: `${docSystem(tpl, l, opts.vocab)}\n\n${ctx}${sum}` },
    { role: 'user', content: p(l, 'prompts.docSection', { doc: tpl.name, all: tpl.sections.join(' · '), section, guide }) },
  ];
}
/** Câu trả lời của model thành nội dung mục: bỏ khối ``` bọc ngoài và dòng tiêu đề lặp lại tên mục; NONE hay rỗng là mục trống. */
export function parseSection(text: string, title: string): { body: string; empty: boolean } {
  let s = String(text || '').trim();
  const fence = /^```[a-z]*\n([\s\S]*?)\n```$/i.exec(s); if (fence) s = fence[1].trim();
  const lines = s.split('\n');
  const head = lines[0] ? lines[0].replace(/^#+\s*/, '').replace(/[*:]/g, '').trim().toLowerCase() : '';
  if (lines.length && /^#+\s/.test(lines[0]) && head === title.trim().toLowerCase()) s = lines.slice(1).join('\n').trim();
  if (!s || new RegExp(`^\\W*${NONE}\\W*$`, 'i').test(s)) return { body: '', empty: true };
  return { body: s, empty: false };
}
/** Khung tài liệu theo đúng các mục của mẫu, mục nào cũng chưa có chữ */
export function docFromTemplate(tpl: Template): NoteDoc {
  return { tpl: tpl.id, name: tpl.name, sections: tpl.sections.map(title => ({ title, body: '', empty: true })), at: Date.now() };
}

type Opts = { use?: any; signal?: AbortSignal; onSection?: (i: number, st: 'active' | 'done') => void; onToken?: (i: number, count: number) => void };
/** Viết một mục. Ném lỗi của llmChat (net, http, ctx, local-only…) như Tóm tắt. */
export async function writeSection(n: Note, tpl: Template, i: number, { use, signal, onToken }: Opts = {}): Promise<DocSection> {
  const l = meetingLang(n); const title = tpl.sections[i];
  const { ctx } = meetingContext(n, DOC_CTX_CHARS);
  const messages = docSectionMessages(tpl, title, l, ctx, { vocab: recCfg().vocab, summary: n.enhanced ? n.enhanced.summary : '' });
  const text = await llmChat({ use, messages, signal, onToken: (_, all) => onToken && onToken(i, all.length) });
  return { title, ...parseSection(text, title) };
}
/** Viết cả tài liệu, từng mục một theo thứ tự. only: chỉ viết lại các mục này (các mục khác giữ nguyên từ prev). */
export async function writeDoc(n: Note, tpl: Template, opts: Opts & { prev?: NoteDoc | null; only?: number[] } = {}): Promise<NoteDoc> {
  const use = opts.use || aiCfg().llm;
  const base = opts.only && opts.prev && opts.prev.tpl === tpl.id ? opts.prev : null;
  const doc: NoteDoc = base ? { ...base, sections: base.sections.map(s => ({ ...s })) } : docFromTemplate(tpl);
  // Viết lại một mục: theo đúng các mục của tài liệu đang có, kể cả khi mẫu đã bị sửa sau đó
  const shape: Template = base ? { ...tpl, name: base.name, sections: base.sections.map(s => s.title) } : tpl;
  const todo = base ? opts.only!.filter(i => i >= 0 && i < doc.sections.length) : tpl.sections.map((_, i) => i);
  for (const i of todo) {
    opts.onSection && opts.onSection(i, 'active');
    doc.sections[i] = await writeSection(n, shape, i, { ...opts, use });
    opts.onSection && opts.onSection(i, 'done');
  }
  doc.by = { provider: use.provider, model: use.model }; doc.at = Date.now();
  return doc;
}
/** Tên hiển thị của model đã viết */
export function docByLabel(doc: NoteDoc): string {
  if (!doc.by) return '';
  const pr = LLM_PROVIDERS.find(x => x.id === doc.by!.provider);
  return `${pr ? pr.name : doc.by.provider} · ${doc.by.model}`;
}
