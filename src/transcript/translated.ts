import type { LineTranslation, Note, TranscriptLine } from '../data/types';

/* =====================================================================
   BẢN DỊCH ĐÃ LƯU CỦA LỜI THOẠI (#287 mục 3): đọc, chọn chữ để hiện, sao chép và xuất. Thuần, không DOM, không gọi model.
   Bản dịch nằm ở phần tử thứ 6 của dòng lời thoại, kèm chữ của dòng lúc dịch. Dòng đổi chữ (sửa tay, Tìm và thay) thì bản dịch cũ hết hiệu lực
   ngay; dòng mới (chép lại, gộp dòng) thì chưa có bản dịch. Đổi người nói không đụng tới phần tử này.
   ===================================================================== */
export type TrView = 'orig' | 'tr' | 'both';
type Lines = Pick<Note, 'transcript' | 'tr'>;

/** Lời thoại bị thay hay xoá hẳn: việc dịch và phụ đề của lời thoại cũ không áp cho lời thoại mới */
export function dropTranslation(n: Note) { delete n.tr; delete n.captions; }
/** Bản dịch còn đúng với chữ hiện tại của dòng */
export function lineTranslation(l: TranscriptLine): LineTranslation | null { const x = l[5]; return x && x.s === l[1] ? x : null; }
/** Dòng chưa được dịch hay chờ dịch lại. Dòng không có chữ cái nào thì không cần */
export const needsTranslation = (l: TranscriptLine) => (!lineTranslation(l) || !!l[5]?.old) && /\p{L}/u.test(l[1]);
/** Có công tắc cách xem: đã dịch hết ít nhất một lần, hay người dùng đã dừng giữa chừng (open: rồi dịch tiếp), và còn dòng có bản dịch */
export function trReady(n: Lines): boolean { return !!(n.tr?.done || n.tr?.stopped || n.tr?.open) && n.transcript.some(l => lineTranslation(l)?.t); }
export function trView(n: Lines): TrView { return n.tr?.view && trReady(n) ? n.tr.view : 'orig'; }

export interface ShownLine { text: string; /** bản dịch đi kèm, chỉ khi xem song song */ tr: string }
/** Chữ của một dòng theo cách xem. Dòng không có bản dịch thì hiện bản gốc. */
export function shownLine(l: TranscriptLine, view: TrView): ShownLine {
  const tr = view === 'orig' ? '' : lineTranslation(l)?.t || '';
  return view === 'both' ? { text: l[1], tr } : { text: tr || l[1], tr: '' };
}
/** Hàm đọc chữ từng dòng để sao chép và xuất, theo cách xem đang chọn của ghi chú. sep: chỗ nối bản gốc và bản dịch khi xem song song */
export function lineReader(n: Lines, sep = '\n'): (l: TranscriptLine) => string {
  const view = trView(n); return l => { const x = shownLine(l, view); return x.tr ? x.text + sep + x.tr : x.text; };
}
/** Số dòng có bản dịch khác phụ đề đã hiện lúc họp */
export const changedLines = (n: Lines) => n.transcript.reduce((k, l) => k + (lineTranslation(l)?.c ? 1 : 0), 0);

/** Chỉ còn chữ và số, để đổi dấu câu hay hoa thường không tính là khác */
const words = (s: string) => ` ${(s.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []).join(' ')} `;
type Caption = NonNullable<Note['captions']>[number];
/** Bản dịch cuối của dòng khác phụ đề đã hiện trong cùng khoảng giây. Chép lại cắt dòng khác lúc họp, nên một dòng có thể ứng với nhiều phụ đề hay
    một phần của phụ đề. Dòng chưa từng có phụ đề thì không tính là khác. */
export function differsFromCaption(l: TranscriptLine, tr: string, captions: Caption[] | undefined): boolean {
  const from = l[2]; if (!tr || typeof from !== 'number' || !captions?.length) return false;
  const to = Math.max(from, l[3] ?? from);
  const near = captions.filter(([a, b]) => { const common = Math.min(b, to) - Math.max(a, from); return common >= Math.min(b - a, to - from) / 2 && common >= 0; });
  if (!near.length) return false;
  const was = words(near.sort((a, b) => a[0] - b[0]).map(x => x[2]).join(' ')); const now = words(tr);
  return !was.includes(now) && !now.includes(was);
}

/* ---------- Thứ tiếng của câu ---------- */
const JA = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const VI = /[ăâđêôơưáàảãạắằẳẵặấầẩẫậéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;
const EN = /\b(the|and|is|are|was|were|be|to|of|in|it|you|we|they|he|she|that|this|for|with|on|have|has|do|does|did|not|will|can|what|how|yes|thanks|please|my|your|our|at|from|but|if|so|just|about)\b/i;
/** Thứ tiếng đích của câu: câu tiếng Việt thì sang tiếng Anh, còn lại sang tiếng Việt. App đoán theo chữ, vì một người có thể nói xen hai thứ
    tiếng và đoạn chép có thể khác ngôn ngữ của track. names: tên riêng bỏ qua khi đoán. track: ngôn ngữ đã chép, dùng khi câu không có dấu nào */
export function targetOf(text: string, names: string[] = [], track = ''): 'vi' | 'en' {
  const s = names.reduce((x, n) => x.split(n).join(' '), text.normalize('NFC')); const letters = (s.match(/\p{L}/gu) || []).length;
  if ((s.match(JA) || []).length > letters * 0.2) return 'vi';
  const all = s.split(/\s+/).filter(w => /\p{L}/u.test(w)); const marked = all.filter(w => VI.test(w)).length;
  if (marked > all.length * 0.25) return 'en';
  return track === 'vi' && !EN.test(s) ? 'en' : 'vi';
}

const DAYS = [['hai', 'Monday'], ['ba', 'Tuesday'], ['tư', 'Wednesday'], ['năm', 'Thursday'], ['sáu', 'Friday'], ['bảy', 'Saturday']] as const;
const SPELLED = `[2-7](?![\\d.,]?\\d)|(?:${DAYS.map(d => d[0]).join('|')})(?![\\p{L}\\p{M}])`;
const WEEKDAY = new RegExp(`(?<![\\p{L}\\p{M}])(?:([\\p{L}\\p{M}]+)(\\s+))?(thứ)\\s+(${SPELLED})`, 'giu');
/** Từ đứng trước thứ trong tuần. Từ khác ("tuần thứ hai", "lần thứ 3") thì là số thứ tự */
const DAY_BEFORE = new Set('vào sáng trưa chiều tối đêm trước sau từ tới đến hết hôm qua sang và hoặc hay mỗi cả là ngay ngày'.split(' '));
/** Chữ gửi cho model và thứ trong tuần phải có trong bản dịch tiếng Anh. Model hay dịch "thứ 6" thành Saturday (đo với model thật, #287): viết số bằng chữ và
    gửi kèm "thứ sáu" là Friday. Bản dịch không có đúng thứ đó thì bị bỏ như bản dịch mất tên (electron/translate-text.ts). */
export function forModel(text: string, to: 'vi' | 'en'): { text: string; days: [string, string, string][] } {
  const days = new Map<string, [string, string, string]>(); if (to !== 'en') return { text, days: [] };
  const out = text.normalize('NFC').replace(WEEKDAY, (all: string, prev: string | undefined, gap: string | undefined, w: string, d: string) => {
    // Mở đầu câu mà viết bằng chữ ("Thứ hai, ta cần…") thì có thể là "điều thứ hai"
    const digit = /\d/.test(d); if (prev ? !DAY_BEFORE.has(prev.toLowerCase()) : !digit) return all;
    const [name, day] = digit ? DAYS[Number(d) - 2]! : DAYS.find(x => x[0] === d.toLowerCase())!; const from = `${w} ${name}`;
    days.set(from, [from, day, '']); return `${prev || ''}${gap || ''}${from}`;
  });
  return { text: out, days: [...days.values()] };
}
/** Câu dài thì chia theo dấu câu: model nhỏ bỏ sót chữ khi câu dài, và tiến trình chính có giới hạn chữ mỗi câu */
export function pieces(text: string): string[] {
  const max = text.search(JA) >= 0 ? 160 : 480; if (text.length <= max) return [text];
  const out: string[] = []; let cur = '';
  for (let part of text.split(/(?<=[.!?…]\s+)|(?<=[。！？])/u)) {
    if (cur && cur.length + part.length > max) { out.push(cur); cur = ''; }
    // Một câu đã dài hơn giới hạn: cắt ở dấu cách gần nhất
    while (part.length > max) { const at = part.lastIndexOf(' ', max); const cut = at > max / 2 ? at + 1 : max; out.push(part.slice(0, cut)); part = part.slice(cut); }
    cur += part;
  }
  return [...out, cur].map(x => x.trim()).filter(Boolean);
}
