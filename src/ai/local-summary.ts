import type { Enhanced, Note } from '../data/types';
import { whoName } from '../data/query';
import { attachTimes } from '../transcript/times';

/* =====================================================================
   TÓM TẮT NHANH TRÊN MÁY (#66): không cần model, không gửi gì ra ngoài.
   Chỉ chọn lại câu có sẵn trong ghi chú tay và lời thoại: mọi chữ ở kết quả đều là câu (đã bỏ gạch đầu dòng) của chính ghi chú,
   không có câu mẫu nào (tests/unit/no-sample-ai.test.ts canh điều này). Kết quả đánh dấu by.provider = 'local'.
   ===================================================================== */
export const LOCAL_PROVIDER = 'local';

/** Bản tóm tắt này do tóm tắt nhanh tạo (không phải model AI). */
export const isLocalSummary = (e: { by?: { provider?: string }; [k: string]: any } | null | undefined) => !!(e && e.by && e.by.provider === LOCAL_PROVIDER);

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
const ACTION = /(?<![\p{L}\p{N}])(?:sẽ|cần|phải|giao|nhờ|phụ trách|deadline|hạn chót|hạn|trước thứ|trước ngày|thứ hai|thứ ba|thứ tư|thứ năm|thứ sáu|thứ bảy|thứ [2-7]|chủ nhật|ngày mai|tuần sau|cuối tuần|cuối tháng|todo|to do|will|need to|needs to|must|follow up|action item|assign|assigned|due|monday|tuesday|wednesday|thursday|friday|tomorrow|next week)(?![\p{L}\p{N}])/iu;
const DATE = /(?<!\d)\d{1,2}[/-]\d{1,2}(?!\d)/;
// Tiếng đệm: bỏ hết các từ này mà câu còn dưới 2 từ thì là câu đệm
const FILLER = /(?<![\p{L}\p{N}])(?:ừ+|ừm+|ờ+|à+|ạ|ok|oke|okay|vâng|dạ|uh+|um+|hmm+|yeah|yep|right|đúng rồi|được rồi|thế nhé|vậy nhé|bắt đầu nhé|bắt đầu thôi|xin chào|chào|mọi người|hello|hi)(?![\p{L}\p{N}])/giu;
/** Regex khớp nguyên từ (tên người dự trong câu) */
const wholeWord = (w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu');

const MIN_WORDS = 4;
const MAX = { summary: 2, points: 5, decisions: 5, actions: 8, questions: 5 };

type Item = { text: string; speaker: string | null; order: number; tokens: string[] };

const tokensOf = (s: string) => ((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) as string[]).filter(w => w.length > 1 && !STOP.has(w));
const words = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) || []).length;
/** Câu chỉ có tiếng đệm (bỏ hết chữ đệm thì còn dưới 2 từ) hoặc quá ngắn */
function isFiller(s: string) {
  if (words(s) < MIN_WORDS) return true;
  const rest = s.replace(FILLER, ' ');
  return words(rest) < 2;
}
/** Tách đoạn văn thành câu: xuống dòng, rồi dấu kết câu theo sau là khoảng trắng. Bỏ gạch đầu dòng, số thứ tự, mốc giờ [mm:ss]. */
export function sentences(text: string): string[] {
  return String(text || '').normalize('NFC').split(/\n+/)
    .map(l => l.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').replace(/^\s*\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/, '').trim())
    .flatMap(l => l.split(/(?<=[.!?…])\s+(?=\S)/))
    .map(s => s.trim()).filter(Boolean);
}

function itemsOf(n: Pick<Note, 'raw' | 'transcript'>): Item[] {
  const out: Item[] = []; const seen = new Set<string>();
  const add = (text: string, speaker: string | null) => {
    const key = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!key || seen.has(key) || isFiller(text)) return;
    seen.add(key); out.push({ text, speaker, order: out.length, tokens: tokensOf(text) });
  };
  sentences(n.raw || '').forEach(s => add(s, null));
  (n.transcript || []).forEach(l => sentences(String(l[1] || '')).forEach(s => add(s, String(l[0] || '') || null)));
  return out;
}

/** Người được giao: tên người dự có trong câu, không thì người nói (nếu là người dự), cuối cùng là chính mình. */
function ownerOf(n: Note, it: Item) {
  const lower = it.text.toLowerCase();
  const named = (n.attendees || []).find(id => { const nm = String(whoName(n, id) || '').toLowerCase().trim(); if (!nm) return false; const last = nm.split(/\s+/).pop()!; return lower.includes(nm) || (last.length > 1 && wholeWord(last).test(lower)); });
  if (named) return named;
  if (it.speaker && (it.speaker === 'me' || (n.attendees || []).includes(it.speaker))) return it.speaker;
  return 'me';
}

/** Có đủ chữ để tóm tắt nhanh không (ít nhất một câu không phải câu đệm). */
export function canSummarizeLocally(n: Pick<Note, 'raw' | 'transcript'>) { return itemsOf(n).length > 0; }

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
  const decisions = items.filter(it => !isQuestion(it) && DECISION.test(it.text)).slice(0, MAX.decisions);
  const actions = items.filter(it => !isQuestion(it) && (ACTION.test(it.text) || DATE.test(it.text))).slice(0, MAX.actions);
  const questions = items.filter(isQuestion).slice(0, MAX.questions);
  const top = inOrder(ranked.filter(it => !isQuestion(it)).slice(0, MAX.summary));
  const used = new Set([...decisions, ...actions, ...questions]);
  const points = inOrder(ranked.filter(it => !used.has(it)).slice(0, MAX.points));
  const e: Enhanced = {
    summary: top.map(it => it.text).join(' '),
    points: points.map(it => it.text),
    decisions: decisions.map(it => it.text),
    actions: actions.map(it => ({ text: it.text, owner: ownerOf(n, it), done: false })),
    questions: questions.map(it => it.text),
  };
  attachTimes(n, e);
  e.generated = true; e.by = { provider: LOCAL_PROVIDER, model: '', at: now };
  return e;
}
