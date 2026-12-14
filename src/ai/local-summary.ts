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
/** Khung "nguyên từ" quanh một nhóm từ khoá viết bằng regex literal */
const word = (r: RegExp, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${r.source})(?![\\p{L}\\p{N}])`, flags);
const DECISION_WORDS = /chốt|quyết định|thống nhất|đồng ý|duyệt|phê duyệt|decide|decided|decision|agree|agreed|approve|approved|go with/;
const DECISION = word(DECISION_WORDS);
// Từ quyết định đứng sau "cần, phải, need to, must, have to" (cách tối đa một từ) là việc còn phải làm, chưa phải quyết định (#234).
// "sẽ", "will" không tính: "We will go with vendor B." vẫn là quyết định.
const PENDING = word(new RegExp(`(?:${/cần|phải|need to|needs to|must|have to|has to/.source})${/\s+(?:[\p{L}\p{N}]+\s+)?/u.source}(?:${DECISION_WORDS.source})`, 'u'));
const ACTION = /(?<![\p{L}\p{N}])(?:sẽ|cần|phải|giao|nhờ|phụ trách|deadline|hạn chót|hạn|trước thứ|trước ngày|thứ hai|thứ ba|thứ tư|thứ năm|thứ sáu|thứ bảy|thứ [2-7]|chủ nhật|ngày mai|tuần sau|cuối tuần|cuối tháng|todo|to do|will|need to|needs to|must|follow up|action item|assign|assigned|due|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|next week)(?![\p{L}\p{N}])/iu;
const DATE = /(?<!\d)\d{1,2}[/-]\d{1,2}(?!\d)/;
// Tiếng đệm: bỏ hết các từ này mà câu còn dưới 2 từ thì là câu đệm
const FILLER = /(?<![\p{L}\p{N}])(?:ừ+|ừm+|ờ+|à+|ạ|ok|oke|okay|vâng|dạ|uh+|um+|hmm+|yeah|yep|right|đúng rồi|được rồi|thế nhé|vậy nhé|bắt đầu nhé|bắt đầu thôi|xin chào|chào|mọi người|hello|hi)(?![\p{L}\p{N}])/giu;
/** Câu xã giao khi chào, cảm ơn, kết thúc họp (#234), theo ngôn ngữ. Bỏ các cụm này (và tiếng đệm) mà câu còn dưới 2 từ thì là câu đệm:
    không vào mục nào, nhất là Việc cần làm ("See you next week." có "next week"). Câu còn nội dung thì giữ ("See you next week, Linda will send the deck."). */
const SMALL_TALK: Record<'en' | 'vi', RegExp> = {
  en: /good (?:morning|afternoon|evening)|let(?:[’']s| us) (?:get started|begin|start)|(?:see|talk to|catch|speak to) you(?: (?:all|guys|everyone|everybody|later|soon|again|then|there))*(?: (?:on |next |this |in )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|tomorrow|time|the next meeting))?|thanks?(?: you)?(?: (?:all|everyone|everybody|guys|so much|very much|again|a lot))*(?: for (?:joining|coming|your time|the meeting|today|listening))?(?: today)?|have a (?:good|great|nice) (?:day|weekend|week|one|evening)|good ?bye|bye|take care|that[’']s (?:all|it)(?: for today)?|(?:good|great) (?:job|work|meeting)(?: everyone| all)?/,
  vi: /(?:hẹn )?gặp lại(?: (?:mọi người|cả nhà|các bạn|anh chị|anh|chị|em|sau|vào))*(?: (?:tuần sau|tuần tới|ngày mai|hôm sau|lần sau|buổi sau|thứ (?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ nhật))?|(?:xin )?(?:cảm|cám) ơn(?: (?:mọi người|cả nhà|các bạn|anh chị|anh|chị|em|nhiều|rất nhiều|vì|đã tham gia|đã đến|hôm nay|buổi họp|nhé|nha))*|tạm biệt(?: (?:mọi người|cả nhà|các bạn))?|chúc(?: (?:mọi người|cả nhà|các bạn))?(?: (?:cuối tuần|một ngày|buổi tối|ngày))? vui vẻ|(?:hôm nay |buổi họp |họp )?(?:đến|tới) đây (?:thôi|là hết)|vậy thôi|thế thôi|(?:xin )?chào(?: (?:mọi người|cả nhà|các bạn|anh chị))?/,
};
const SMALL_TALK_ALL = word(new RegExp(Object.values(SMALL_TALK).map(r => r.source).join('|'), 'u'), 'giu');
/** Regex khớp nguyên từ (tên người dự trong câu) */
const wholeWord = (w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu');

const MIN_WORDS = 4;
const MAX = { summary: 2, points: 5, decisions: 5, actions: 8, questions: 5 };
/** Khoảng lặng tối đa (giây) giữa hai đoạn whisper để ghép thành một câu */
const JOIN_GAP = 2;
/** Câu kết thúc bằng dấu kết câu (có thể theo sau là nháy, ngoặc đóng) */
const ENDS = /[.!?…。？！]["'”’)\]]*$/u;

/** t: giây bắt đầu của đoạn lời thoại chứa chữ đầu câu (null: câu của ghi chú tay) */
type Item = { text: string; speaker: string | null; order: number; tokens: string[]; t: number | null };

const tokensOf = (s: string) => ((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) as string[]).filter(w => w.length > 1 && !STOP.has(w));
const words = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) || []).length;
/** Câu chỉ có tiếng đệm hay câu xã giao (bỏ hết các cụm đó thì còn dưới 2 từ) hoặc quá ngắn */
function isFiller(s: string) {
  if (words(s) < MIN_WORDS) return true;
  const rest = s.replace(SMALL_TALK_ALL, ' ').replace(FILLER, ' ');
  return words(rest) < 2;
}
/** Tách đoạn văn thành câu: xuống dòng, rồi dấu kết câu theo sau là khoảng trắng. Bỏ gạch đầu dòng, số thứ tự, mốc giờ [mm:ss]. */
export function sentences(text: string): string[] {
  return String(text || '').normalize('NFC').split(/\n+/)
    .map(l => l.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').replace(/^\s*\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/, '').trim())
    .flatMap(l => l.split(/(?<=[.!?…])\s+(?=\S)/))
    .map(s => s.trim()).filter(Boolean);
}

/** Khối lời thoại đã ghép: chữ ghép và vị trí bắt đầu của từng đoạn gốc trong chữ đó */
type Block = { speaker: string; text: string; parts: { at: number; t: number }[] };

/** Lời thoại có dấu câu: ít nhất nửa số đoạn có chữ kết thúc bằng dấu kết câu (whisper.cpp). Lời thoại của trình duyệt không có dấu câu. */
function punctuated(lines: Note['transcript']) {
  const texts = lines.map(l => String(l[1] || '').trim()).filter(Boolean);
  return texts.length > 0 && texts.filter(x => ENDS.test(x)).length * 2 >= texts.length;
}

/** Ghép các đoạn liền nhau của cùng người nói khi đoạn trước chưa hết câu (whisper.cpp hay cắt một câu làm hai, #234):
    đoạn trước không kết thúc bằng dấu kết câu, đoạn sau bắt đầu không quá JOIN_GAP giây sau khi đoạn trước kết thúc (thiếu mốc kết thúc thì bỏ điều kiện này).
    Đoạn thiếu mốc bắt đầu không ghép. Mỗi phần giữ mốc của đoạn gốc để câu lấy mốc của đoạn chứa chữ đầu câu. */
function blocksOf(lines: Note['transcript'], join: boolean): Block[] {
  const out: Block[] = [];
  let prev: Note['transcript'][number] | null = null;
  lines.forEach((l, i) => {
    const text = String(l[1] || '').normalize('NFC').trim(); if (!text) return;
    const speaker = String(l[0] || ''); const t = typeof l[2] === 'number' ? l[2] : i * 24 + 6;
    const b = out[out.length - 1];
    const pEnd = prev ? (typeof prev[3] === 'number' ? prev[3] : null) : null;
    if (join && b && prev && b.speaker === speaker && !ENDS.test(b.text) && typeof prev[2] === 'number' && typeof l[2] === 'number' && (pEnd === null || l[2] - pEnd <= JOIN_GAP)) {
      b.text += ' '; b.parts.push({ at: b.text.length, t }); b.text += text;
    } else out.push({ speaker, text, parts: [{ at: 0, t }] });
    prev = l;
  });
  return out;
}

function itemsOf(n: Pick<Note, 'raw' | 'transcript'>): Item[] {
  const out: Item[] = []; const seen = new Set<string>();
  const add = (text: string, speaker: string | null, t: number | null) => {
    const key = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!key || seen.has(key) || isFiller(text)) return;
    seen.add(key); out.push({ text, speaker, order: out.length, tokens: tokensOf(text), t });
  };
  sentences(n.raw || '').forEach(s => add(s, null, null));
  const lines = n.transcript || [];
  const punct = punctuated(lines);
  for (const b of blocksOf(lines, punct)) {
    let from = 0;
    for (const s of sentences(b.text)) {
      const at = b.text.indexOf(s, from); if (at >= 0) from = at + s.length;
      // Lời thoại có dấu câu mà câu không có dấu kết: câu bị cắt dở (đổi người nói, lặng lâu), không đưa vào tóm tắt
      if (punct && !ENDS.test(s)) continue;
      const part = [...b.parts].reverse().find(p => p.at <= Math.max(at, 0)) || b.parts[0];
      add(s, b.speaker || null, part.t);
    }
  }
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
  // Một câu chỉ ở một mục: câu quyết định (kể cả câu quá MAX.decisions) không vào Việc cần làm
  const isDecision = (it: Item) => !isQuestion(it) && DECISION.test(it.text) && !PENDING.test(it.text);
  const decisions = items.filter(isDecision).slice(0, MAX.decisions);
  const actions = items.filter(it => !isQuestion(it) && !isDecision(it) && (ACTION.test(it.text) || DATE.test(it.text))).slice(0, MAX.actions);
  const questions = items.filter(isQuestion).slice(0, MAX.questions);
  const top = inOrder(ranked.filter(it => !isQuestion(it)).slice(0, MAX.summary));
  const used = new Set([...decisions, ...actions, ...questions]);
  const points = inOrder(ranked.filter(it => !used.has(it)).slice(0, MAX.points));
  const e: Enhanced = {
    // Tổng quan nối các câu bằng dấu cách: câu không có dấu kết (gạch đầu dòng, lời thoại của trình duyệt) thì dừng ở đó,
    // để hai câu không liên quan không đọc thành một câu (#234)
    summary: top.filter((it, i) => i === 0 || ENDS.test(top[i - 1].text)).map(it => it.text).join(' '),
    points: points.map(it => it.text),
    decisions: decisions.map(it => it.text),
    actions: actions.map(it => ({ text: it.text, owner: ownerOf(n, it), done: false })),
    questions: questions.map(it => it.text),
  };
  attachTimes(n, e);
  // Câu lời thoại: mốc của đoạn chứa chữ đầu câu (câu ghép từ nhiều đoạn vẫn bấm về đúng chỗ bắt đầu). Câu ghi chú tay giữ mốc đoán.
  const known: Record<string, Item[]> = { points, decisions, actions, questions };
  Object.entries(known).forEach(([key, arr]) => arr.forEach((it, i) => { if (it.t !== null) e.times[key][i] = it.t; }));
  e.generated = true; e.by = { provider: LOCAL_PROVIDER, model: '', at: now };
  return e;
}
