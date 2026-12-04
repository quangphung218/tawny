import { noteMarkdown } from '../export';
import type { Note } from '../data/types';
import { t } from '../i18n';

/* ---------- Prompt gửi agent (#55) ----------
   Nội dung cuộc họp là đúng bản Markdown của Xuất file (noteMarkdown): tiêu đề, thư mục, nhãn, bản tóm tắt, việc cần làm kèm
   người làm, ghi chú tay; lời thoại chỉ kèm khi người dùng chọn (dài, và có thể chứa điều không muốn gửi đi). */

export type AgentPreset = 'doc' | 'tasks' | 'free';
export const AGENT_PRESETS: AgentPreset[] = ['doc', 'tasks', 'free'];

/** Markdown của ghi chú gửi cho agent; transcript=false bỏ phần lời thoại */
export function agentNoteMarkdown(n: Note, transcript: boolean): string {
  return noteMarkdown(transcript ? n : { ...n, transcript: [] });
}

/** Prompt đầy đủ: yêu cầu của preset (hay chữ người dùng gõ), rồi ghi chú. Preset free mà chưa gõ gì thì ''. */
export function agentPrompt(n: Note, preset: AgentPreset, opts: { free?: string; transcript?: boolean } = {}): string {
  const ask = preset === 'free' ? String(opts.free || '').trim() : preset === 'doc' ? t('agents.preset.docPrompt') : t('agents.preset.tasksPrompt');
  if (!ask) return '';
  return `${ask}\n\n${t('agents.preset.noteHeader')}\n\n---\n\n${agentNoteMarkdown(n, !!opts.transcript)}`;
}

/** Mục thêm vào cuối ghi chú tay khi bấm Lưu vào ghi chú */
export function appendAgentResult(raw: string, heading: string, text: string): string {
  const body = String(text || '').trim();
  const block = `## ${heading}\n${body}`;
  return raw.trim() ? `${raw.replace(/\s+$/, '')}\n\n${block}\n` : `${block}\n`;
}
