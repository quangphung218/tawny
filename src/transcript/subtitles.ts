import type { TranscriptLine } from '../data/types';

/* ---------- Nhập lời thoại có sẵn (#164): phụ đề .vtt (Zoom, Teams, Meet), .srt, .txt ----------
   Mỗi đoạn phụ đề thành một dòng lời thoại [người_nói, câu, giây_bắt_đầu, giây_kết_thúc], mốc giữ tới 0,01 giây.
   Người nói lấy từ thẻ giọng của VTT (`<v Tên>`, Teams) hoặc tiền tố `Tên: ` (Zoom, và file .srt do Tawny xuất).
   Người nói có id `imp1`, `imp2`… theo thứ tự xuất hiện, tên nằm ở note.speakers. File .txt không có mốc thì dòng không có mốc. */

export type TranscriptKind = 'vtt' | 'srt' | 'txt';
export interface ParsedTranscript { lines: TranscriptLine[]; speakers: Record<string, string>; /** giây cuối cùng có lời, 0 khi không có mốc */ end: number }

/** Đuôi file lời thoại nhận được */
export const TRANSCRIPT_EXT = /\.(vtt|srt|txt)$/i;
export function transcriptKind(name: string): TranscriptKind | null {
  const m = TRANSCRIPT_EXT.exec(name); return m ? (m[1].toLowerCase() as TranscriptKind) : null;
}

/** Mốc "HH:MM:SS.mmm", "MM:SS.mmm" (dấu chấm hay phẩy, 1–3 chữ số lẻ) → giây làm tròn 0,01; sai dạng thì null */
export function parseTime(s: string): number | null {
  const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\s*$/.exec(s);
  if (!m) return null;
  const [h, mi, se] = [Number(m[1] || 0), Number(m[2]), Number(m[3])];
  if (mi > 59 || se > 59) return null;
  // Tính bằng mili giây nguyên rồi mới làm tròn: 1,005 giây là 1004,99… nếu nhân số thực
  const ms = ((h * 60 + mi) * 60 + se) * 1000 + (m[4] ? Number(m[4].padEnd(3, '0')) : 0);
  return Math.round(ms / 10) / 100;
}

/** Chuẩn hoá chữ vào: bỏ BOM, xuống dòng kiểu Unix, NFC (file từ macOS có thể là NFD) */
function clean(text: string): string { return String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').normalize('NFC'); }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'", lrm: '', rlm: '' };
function decode(s: string): string {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(c) && c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''; }
    return e.toLowerCase() in ENTITIES ? ENTITIES[e.toLowerCase()] : all;
  });
}

/** Tiền tố "Tên: câu" (Zoom, .srt của Tawny). Tên: 1–40 ký tự, tối đa 5 từ, không mở đầu bằng chữ số (tránh "10:30 họp"),
    không phải URL. Không khớp thì cả dòng là câu. */
export function splitSpeaker(text: string): { name: string; text: string } {
  const m = /^([^:\n]{1,40}?):\s+(\S[\s\S]*)$/.exec(text);
  if (!m) return { name: '', text };
  const name = m[1].trim();
  if (!name || /^\d/.test(name) || name.split(/\s+/).length > 5 || /^(https?|ftp|mailto)$/i.test(name)) return { name: '', text };
  return { name, text: m[2].trim() };
}

/** Một đoạn VTT/SRT: người nói từ thẻ <v> (thẻ đầu tiên), bỏ mọi thẻ khác, gộp các dòng bằng dấu cách */
function cueText(payload: string[], vtt: boolean): { name: string; text: string } {
  let voice = '';
  const joined = payload.map(l => l.trim()).filter(Boolean).join(' ');
  const raw = vtt ? joined.replace(/<v(?:\.[^\s>]*)?\s+([^>]*)>/gi, (_a, n: string) => { if (!voice) voice = decode(n.trim()); return ''; }) : joined;
  const text = decode(raw.replace(/<\/?[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  if (voice) return { name: voice, text };
  return splitSpeaker(text);
}

const ARROW = /^(\S+)\s+-->\s+(\S+)/;

/** VTT hoặc SRT: các khối cách nhau dòng trống; khối có dòng mốc "a --> b" là một đoạn. Khối WEBVTT, NOTE, STYLE, REGION bỏ qua. */
function parseCues(text: string, vtt: boolean): { name: string; text: string; start: number; end: number }[] {
  const out: { name: string; text: string; start: number; end: number }[] = [];
  for (const block of clean(text).split(/\n[ \t]*\n/)) {
    const rows = block.split('\n').filter(r => r.trim() !== '');
    if (!rows.length || (vtt && /^(WEBVTT|NOTE|STYLE|REGION)\b/.test(rows[0]))) continue;
    const at = rows.findIndex(r => ARROW.test(r.trim()));
    if (at < 0 || at > 1) continue;
    const [, a, b] = ARROW.exec(rows[at].trim())!;
    const start = parseTime(a); const end = parseTime(b);
    if (start == null || end == null) continue;
    const { name, text: said } = cueText(rows.slice(at + 1), vtt);
    if (!said) continue;
    out.push({ name, text: said, start, end: Math.max(start, end) });
  }
  return out;
}

/** Người nói → id imp1, imp2… theo thứ tự xuất hiện. Đoạn không có tên dùng tên của unknown (một id chung). */
function build(cues: { name: string; text: string; start?: number; end?: number }[], unknown: string): ParsedTranscript {
  const ids = new Map<string, string>(); const speakers: Record<string, string> = {};
  const idOf = (name: string) => {
    const key = name || '\u0000';
    let id = ids.get(key);
    if (!id) { id = `imp${ids.size + 1}`; ids.set(key, id); speakers[id] = name || unknown; }
    return id;
  };
  let end = 0;
  const lines: TranscriptLine[] = cues.map(c => {
    const id = idOf(c.name);
    if (typeof c.start !== 'number') return [id, c.text];
    end = Math.max(end, c.end ?? c.start);
    return typeof c.end === 'number' ? [id, c.text, c.start, c.end] : [id, c.text, c.start];
  });
  return { lines, speakers, end };
}

/** File .txt: mỗi dòng không trống là một dòng lời thoại; "[mm:ss] Tên: câu" (bản .txt Tawny xuất) giữ mốc bắt đầu */
function parseTxtCues(text: string) {
  const out: { name: string; text: string; start?: number; end?: number }[] = [];
  for (const row of clean(text).split('\n')) {
    let s = row.trim(); if (!s) continue;
    let start: number | undefined;
    const m = /^\[([\d:.,]+)\]\s*(.*)$/.exec(s);
    if (m && parseTime(m[1]) != null) { start = parseTime(m[1])!; s = m[2]; }
    const sp = splitSpeaker(s);
    if (!sp.text) continue;
    out.push(start == null ? { name: sp.name, text: sp.text } : { name: sp.name, text: sp.text, start });
  }
  return out;
}

/** Đọc file lời thoại theo đuôi. File .txt bắt đầu bằng WEBVTT thì đọc như VTT. unknown: tên cho đoạn không có người nói. */
export function parseTranscript(kind: TranscriptKind, text: string, unknown: string): ParsedTranscript {
  const body = clean(text);
  const k: TranscriptKind = /^WEBVTT\b/.test(body) ? 'vtt' : kind;
  if (k === 'txt') return build(parseTxtCues(body), unknown);
  return build(parseCues(body, k === 'vtt'), unknown);
}
