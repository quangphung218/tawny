import { esc } from '../core/dom';
import { foldVi } from '../core/fold';
import { state } from '../core/state';
import { allLocales } from '../i18n';
import { myName, personName } from './query';
import type { Note } from './types';

/* ---------- Gợi ý tên người nói (#154, phần 1) ----------
   Nguồn của <datalist> cho ô đặt tên người nói (recording/review.ts, transcript/edit.ts). core/select.ts đổi ô thành combobox:
   lọc không dấu, bàn phím, ARIA và danh sách nổi ngoài hộp thoại. */

/** Số gợi ý tối đa: kho lớn có hàng nghìn tên thì chỉ giữ người dự và các tên dùng nhiều nhất */
const MAX = 200;
export const NAMES_LIST_ID = 'speaker-names';

/** Giới hạn của ô tên (maxlength) và của addSpeaker: tên dài trong lịch được cắt ngay ở gợi ý, hai hộp lưu giống nhau */
const NAME_MAX = 40;
export const cleanName = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
const keyOf = (s: string) => cleanName(s).toLowerCase();
/** Id người nói do app đặt: ghi trực tiếp và tách người nói (spk2), file lời thoại (imp1), người tự thêm (u-…) */
export const isSpeakerId = (id: string) => /^(me|spk\d+|imp\d+|u-[a-z0-9]{1,6})$/.test(id);

/** Nhận tên không phải của một người cụ thể: tên của chính người dùng, "Tôi", "Người khác", "Người bên kia 1", "Người nói 2"… ở mọi ngôn ngữ */
export function placeholderTest(): (key: string) => boolean {
  const fixed = new Set([...allLocales('common.me'), ...allLocales('common.you'), ...allLocales('transcript.otherSide'), ...allLocales('transcript.import.unknownSpeaker'), ...allLocales('recording.other.others')].map(keyOf));
  const numbered = [...allLocales('transcript.otherSideN'), ...allLocales('common.speakerN')]
    .map(s => new RegExp('^' + keyOf(s).split('{n}').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\d+') + '$'));
  // Tên của người dùng trong lịch hay khác dấu với Tên hiển thị (Quang Phung, Quang Phùng)
  const mine = foldVi(keyOf(myName()));
  return key => fixed.has(key) || foldVi(key) === mine || numbered.some(r => r.test(key));
}

/** Tên gợi ý cho ghi chú n: người dự họp trước (theo thứ tự trong lịch), rồi tên đã đặt ở ghi chú khác (dùng nhiều trước).
    taken: tên đang gán cho người nói của ghi chú này, xếp cuối. */
export function speakerNameSuggestions(n: Note, taken: string[] = Object.values(n.speakers || {})): string[] {
  const skip = placeholderTest(); const out = new Map<string, string>();
  for (const id of n.attendees || []) {
    if (isSpeakerId(id) || (n.speakers && id in n.speakers && personName(id) === id)) continue;
    const name = cleanName(personName(id)); const k = keyOf(name);
    if (k && !out.has(k) && !skip(k)) out.set(k, name);
  }
  const used = new Map<string, { name: string; count: number }>();
  for (const o of state.notes) {
    if (o.id === n.id || !o.speakers) continue;
    for (const [id, v] of Object.entries(o.speakers)) {
      if (id === 'me' || typeof v !== 'string') continue;
      const name = cleanName(v); const k = keyOf(name); if (!k) continue;
      const u = used.get(k); if (u) u.count++; else used.set(k, { name, count: 1 });
    }
  }
  const rest = [...used].filter(([k]) => !out.has(k) && !skip(k)).sort((a, b) => b[1].count - a[1].count || a[1].name.localeCompare(b[1].name, 'vi'));
  for (const [k, u] of rest) { if (out.size >= MAX) break; out.set(k, u.name); }
  const busy = new Set(taken.map(keyOf)); const all = [...out];
  return [...all.filter(([k]) => !busy.has(k)), ...all.filter(([k]) => busy.has(k))].map(([, name]) => name);
}

const optionsHtml = (names: string[]) => names.map(v => `<option value="${esc(v)}"></option>`).join('');
/** <datalist> gợi ý và thuộc tính list cho ô nhập; không có gợi ý nào thì cả hai rỗng, ô là ô chữ thường */
export function speakerNameList(n: Note): { attr: string; html: string } {
  const names = speakerNameSuggestions(n);
  return names.length ? { attr: ` list="${NAMES_LIST_ID}"`, html: `<datalist id="${NAMES_LIST_ID}">${optionsHtml(names)}</datalist>` } : { attr: '', html: '' };
}
/** Tên trong các ô của hộp vừa đổi: xếp lại để tên vừa gán xuống cuối */
export function refreshSpeakerNameList(n: Note, taken: string[]) {
  const dl = document.getElementById(NAMES_LIST_ID); if (dl) dl.innerHTML = optionsHtml(speakerNameSuggestions(n, taken));
}
