import type { ActionItem, Enhanced, Note } from '../data/types';
import { mentionedNames } from '../data/owner-names';
import { ownerFor } from '../data/people';
import { whoName } from '../data/query';
import { attachTimes, lineTime, TIME_KEYS } from '../transcript/times';

/* =====================================================================
   TÓM TẮT NHANH TRÊN MÁY (#66): không cần model, không gửi gì ra ngoài.
   Chỉ chọn lại câu có sẵn trong ghi chú tay và lời thoại: mọi chữ ở kết quả đều là câu (đã bỏ gạch đầu dòng) của chính ghi chú,
   không có câu mẫu nào (tests/unit/no-sample-ai.test.ts canh điều này). Kết quả đánh dấu by.provider = 'local'.
   ===================================================================== */
export const LOCAL_PROVIDER = 'local';

/** Bản tóm tắt này do tóm tắt nhanh tạo (không phải model AI). */
export const isLocalSummary = (e: { by?: { provider?: string }; [k: string]: any } | null | undefined) => !!(e && e.by && e.by.provider === LOCAL_PROVIDER);
/** Quyết định thật của bản tóm tắt. Tóm tắt nhanh chỉ chép các câu có thể là quyết định (#394), nên không có quyết định nào. */
export const realDecisions = (e: Enhanced | null | undefined): string[] => (isLocalSummary(e) ? [] : e?.decisions || []);

// Từ không mang nội dung, tiếng Việt và tiếng Anh: không tính khi chấm điểm câu
const STOP = new Set(`và là của có cho với các những một này đó thì mà để được không đã đang sẽ rồi cũng như nhưng vì nên khi nếu thế vậy
  ở trong ngoài trên dưới ra vào lại đi đến từ theo về bị hay hoặc cái con người ta tôi mình em anh chị bạn chúng họ nó ạ nhé nha nhỉ à ừ ờ ok
  vâng dạ thôi luôn nữa còn rất lắm quá hơn nhất đây kia gì sao nào ai bao nhiêu mấy thấy biết nói làm việc
  the a an and or of to in on at for with is are was were be been it this that these those i we you he she they them our your my
  do does did have has had will would can could should not no yes so but if then than as by from about into just also very really okay ok`
  .split(/\s+/).filter(Boolean));

// Luật nhận câu, viết bằng regex literal (từ khoá tiếng Việt của người dùng, không phải chữ hiển thị).
// Ranh giới từ tự viết bằng \p{L}: \b của JavaScript chỉ hiểu chữ ASCII nên không dùng được với chữ có dấu.
const DECISION = /(?<![\p{L}\p{N}])(?:chốt|quyết định|thống nhất|đồng ý|duyệt|phê duyệt|decide|decided|decision|agree|agreed|approve|approved|go with)(?![\p{L}\p{N}])/iu;
/** Câu có thể là quyết định, theo chính chữ của câu: đúng cả khi câu nằm ở tóm tắt, vượt MAX.decisions, hay đã bị sửa hoặc xoá ở mục quyết định */
export const maybeDecision = (s: string) => DECISION.test(s.normalize('NFC'));
// Việc cần làm: động từ giao việc (ACTION_DO) hoặc mốc thời gian (ACTION_WHEN). Câu quyết định chỉ là việc khi có động từ giao việc (#234)
const ACTION_DO = /(?<![\p{L}\p{N}])(?:sẽ|cần|phải|giao|nhờ|phụ trách|deadline|hạn chót|todo|to do|will|need to|needs to|must|follow up|action item|assign|assigned)(?![\p{L}\p{N}])/iu;
const ACTION_WHEN = /(?<![\p{L}\p{N}])(?:hạn|trước thứ|trước ngày|thứ hai|thứ ba|thứ tư|thứ năm|thứ sáu|thứ bảy|thứ [2-7]|chủ nhật|ngày mai|tuần sau|cuối tuần|cuối tháng|due|monday|tuesday|wednesday|thursday|friday|tomorrow|next week)(?![\p{L}\p{N}])/iu;
const DATE = /(?<!\d)\d{1,2}[/-]\d{1,2}(?!\d)/;
// Tiếng đệm: bỏ hết các từ này mà câu còn dưới 2 từ thì là câu đệm
const FILLER = /(?<![\p{L}\p{N}])(?:ừ+|ừm+|ờ+|à+|ạ|ok|oke|okay|vâng|dạ|uh+|um+|hmm+|yeah|yep|right|đúng rồi|được rồi|thế nhé|vậy nhé|bắt đầu nhé|bắt đầu thôi|xin chào|chào|mọi người|hello|hi)(?![\p{L}\p{N}])/giu;
// Câu chào kết (#234): xoá các cụm này rồi xoá tiếng đệm, còn dưới 2 từ thì là câu đệm. Câu có việc thật ("Thanks everyone,
// Linda will send the slides Friday.") vẫn còn đủ chữ nên giữ. Đuôi chỉ thời gian ("next week", "tuần sau") đi liền sau cụm chào.
const CLOSING = /(?<![\p{L}\p{N}])(?:see you|talk (?:to you )?(?:soon|later|tomorrow)|catch you|thanks?(?: you)?(?: (?:so|very) much)?(?: for (?:joining|coming|your time))?|bye(?: bye)?|goodbye|have a (?:good|nice|great) (?:day|weekend|week|one)|hẹn gặp lại|cảm ơn(?: (?:mọi người|cả nhà|các bạn|anh chị))?(?: (?:đã|vì) (?:tham gia|đến|dành thời gian))?|tạm biệt)(?:,? (?:all|guys|everyone|team|soon|later|then|tomorrow|again|next (?:week|time|month|monday|tuesday|wednesday|thursday|friday)|on (?:monday|tuesday|wednesday|thursday|friday)|mọi người|cả nhà|các bạn|anh chị|nhé|lần sau|tuần sau|ngày mai|buổi sau))*(?![\p{L}\p{N}])/giu;
/** Regex khớp nguyên từ, đúng chữ hoa thường (tên người dự trong câu) */
const wholeWord = (w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u');

const MIN_WORDS = 4;
const MAX = { summary: 2, points: 5, decisions: 5, actions: 8, questions: 5 };

/** line: dòng lời thoại nơi câu bắt đầu, chỉ đặt khi câu nối từ nhiều dòng (mốc giờ lấy theo dòng đó, không đoán) */
type Item = { text: string; speaker: string | null; order: number; tokens: string[]; line?: number };

const tokensOf = (s: string) => ((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) as string[]).filter(w => w.length > 1 && !STOP.has(w));
const words = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) || []).length;
/** Câu chỉ có tiếng đệm (bỏ hết chữ đệm thì còn dưới 2 từ) hoặc quá ngắn */
function isFiller(s: string) {
  if (words(s) < MIN_WORDS) return true;
  const rest = s.replace(CLOSING, ' ').replace(FILLER, ' ');
  return words(rest) < 2;
}
/** Tách đoạn văn thành câu: xuống dòng, rồi dấu kết câu theo sau là khoảng trắng. Bỏ gạch đầu dòng, số thứ tự, mốc giờ [mm:ss]. */
export function sentences(text: string): string[] {
  return String(text || '').normalize('NFC').split(/\n+/)
    .map(l => l.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').replace(/^\s*\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/, '').trim())
    .flatMap(l => l.split(/(?<=[.!?…])\s+(?=\S)/))
    .map(s => s.trim()).filter(Boolean);
}

/** Độ dài tối đa (ký tự) của một đoạn nối từ nhiều dòng lời thoại (#234): lời thoại không có dấu câu không thành một câu khổng lồ */
export const JOIN_MAX = 240;
// Dòng đã hết câu: dấu kết câu, có thể theo sau là dấu đóng ngoặc, ngoặc kép
const ENDS = /[.!?…。！？][)\]"'”’»]*$/u;
// Dòng sau là phần tiếp của câu: bắt đầu bằng chữ thường hoặc số (whisper.cpp cắt câu thì nửa sau viết thường)
const CONT = /^[\p{Ll}\p{N}]/u;
type Turn = { text: string; speaker: string | null; starts: number[]; lines: number[] };
/** Lời thoại thành các đoạn để tách câu: dòng liền nhau cùng người nói được nối (một dấu cách) khi dòng trước chưa hết câu
    và dòng sau là phần tiếp, miễn đoạn nối không quá JOIN_MAX ký tự. */
function turnsOf(tr: Note['transcript']): Turn[] {
  const out: Turn[] = [];
  (tr || []).forEach((l, i) => {
    const text = String(l[1] || '').normalize('NFC').replace(/\s+/g, ' ').trim(); if (!text) return;
    const speaker = String(l[0] || '') || null; const last = out[out.length - 1];
    if (last && last.speaker === speaker && !ENDS.test(last.text) && CONT.test(text) && last.text.length + 1 + text.length <= JOIN_MAX) {
      last.starts.push(last.text.length + 1); last.lines.push(i); last.text += ' ' + text;
    } else out.push({ text, speaker, starts: [0], lines: [i] });
  });
  return out;
}

function itemsOf(n: Pick<Note, 'raw' | 'transcript'>, max = Infinity): Item[] {
  const out: Item[] = []; const seen = new Set<string>();
  const add = (text: string, speaker: string | null, line?: number) => {
    const key = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!key || seen.has(key) || isFiller(text)) return;
    seen.add(key); out.push({ text, speaker, order: out.length, tokens: tokensOf(text), ...(line != null ? { line } : {}) });
  };
  sentences(n.raw || '').forEach(s => add(s, null));
  for (const tn of out.length >= max ? [] : turnsOf(n.transcript)) {
    let at = 0;
    for (const s of sentences(tn.text)) {
      if (out.length >= max) return out;
      // Vị trí câu trong đoạn: câu trải qua ranh giới dòng thì giữ dòng nơi câu bắt đầu
      const from = Math.max(0, tn.text.indexOf(s, at)); const to = from + s.length; at = to;
      let k = 0; while (k + 1 < tn.starts.length && tn.starts[k + 1] <= from) k++;
      const spans = k + 1 < tn.starts.length && tn.starts[k + 1] < to;
      add(s, tn.speaker, spans ? tn.lines[k] : undefined);
    }
  }
  return out;
}

/** Người được giao: tên trong câu ("Lan", "Phạm Lan", "Lan và Minh"; ownerFor gán người dự hay giữ chữ), không thì người nói, cuối cùng là chính mình. */
function ownerOf(n: Note, it: Item): Pick<ActionItem, 'owner' | 'otherOwner'> {
  const names = (n.attendees || []).map(id => ({ id, name: String(whoName(n, id) || '').toLowerCase().trim() })).filter(x => x.name);
  const said = mentionedNames(it.text, names.map(x => x.name)); if (said) return ownerFor(n, said);
  // Ghi chú gõ toàn chữ thường: "lan gửi báo giá". Tên viết hoa đã xét ở trên, nên chỉ so chữ thường
  const named = names.find(({ name }) => { const last = name.split(/\s+/).pop()!; return it.text.includes(name) || (last.length > 1 && wholeWord(last).test(it.text)); });
  if (named) return { owner: named.id };
  if (it.speaker && (it.speaker === 'me' || (n.attendees || []).includes(it.speaker))) return { owner: it.speaker };
  return { owner: 'me', ...(it.speaker ? { otherOwner: String(whoName(n, it.speaker)) } : {}) };
}

/** Có đủ chữ để tóm tắt nhanh không (ít nhất một câu không phải câu đệm). */
export function canSummarizeLocally(n: Pick<Note, 'raw' | 'transcript'>) { return itemsOf(n, 1).length > 0; }

/** Tóm tắt nhanh: chấm điểm câu theo tần suất từ khoá, kéo câu quyết định, câu việc cần làm và câu hỏi ra mục riêng. Hàm thuần. */
export function localSummary(n: Note, now = Date.now()): Enhanced {
  const items = itemsOf(n);
  const freq = new Map<string, number>();
  items.forEach(it => new Set(it.tokens).forEach(w => freq.set(w, (freq.get(w) || 0) + 1)));
  // Ghi chú tay do người dùng gõ: nặng hơn lời thoại một chút
  const score = (it: Item) => { const u = [...new Set(it.tokens)]; if (!u.length) return 0; return u.reduce((s, w) => s + (freq.get(w) || 0), 0) / Math.sqrt(u.length) * (it.speaker === null ? 1.2 : 1); };
  const ranked = [...items].sort((a, b) => score(b) - score(a) || a.order - b.order);
  const inOrder = (arr: Item[]) => [...arr].sort((a, b) => a.order - b.order);
  const isQuestion = (it: Item) => /[?？]$/.test(it.text);
  const decisions = items.filter(it => !isQuestion(it) && maybeDecision(it.text)).slice(0, MAX.decisions);
  // Câu đã là quyết định chỉ vào việc cần làm khi có động từ giao việc ("An cần chốt… ngày 15/10"), không vì mốc thời gian (#234)
  const decided = new Set(decisions);
  const isAction = (it: Item) => ACTION_DO.test(it.text) || (!decided.has(it) && (ACTION_WHEN.test(it.text) || DATE.test(it.text)));
  const actions = items.filter(it => !isQuestion(it) && isAction(it)).slice(0, MAX.actions);
  const questions = items.filter(isQuestion).slice(0, MAX.questions);
  const top = inOrder(ranked.filter(it => !isQuestion(it)).slice(0, MAX.summary));
  const used = new Set([...decisions, ...actions, ...questions]);
  const points = inOrder(ranked.filter(it => !used.has(it)).slice(0, MAX.points));
  const e: Enhanced = {
    summary: top.map(it => it.text).join(' '),
    points: points.map(it => it.text),
    decisions: decisions.map(it => it.text),
    actions: actions.map(it => ({ text: it.text, done: false, ...ownerOf(n, it) })),
    questions: questions.map(it => it.text),
  };
  attachTimes(n, e);
  // Câu nối từ nhiều dòng: đoán theo từ khớp có thể hụt (mỗi dòng chỉ chứa một phần câu), lấy mốc của dòng nơi câu bắt đầu
  const byKey: Record<string, Item[]> = { points, decisions, actions, questions };
  for (const key of TIME_KEYS) (byKey[key] || []).forEach((it, i) => { if (it.line != null && e.times) e.times[key][i] = lineTime(n.transcript[it.line], it.line); });
  e.generated = true; e.by = { provider: LOCAL_PROVIDER, model: '', at: now };
  return e;
}
