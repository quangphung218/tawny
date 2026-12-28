/* =====================================================================
   CHỮ GỬI CHO MODEL DỊCH VÀ CHỮ NHẬN VỀ (#287). File thuần: test đơn vị và lượt đo với model thật (tests/wer) dùng chung.
   Hy-MT3 không có system prompt; mẫu câu theo README của model (danh sách từ, bối cảnh, câu gốc), viết bằng tiếng Anh vì đích là tiếng Việt.
   ===================================================================== */
export interface TranslateAsk { id: number; text: string; before: string[]; names: string[] }

export const MAX_TEXT = 1200;
export const MAX_BEFORE = 5;
export const MAX_NAMES = 40;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().slice(0, max);
const strs = (v: unknown, count: number, max: number) => (Array.isArray(v) ? v : []).map(x => str(x, max)).filter(Boolean).slice(-count);

/** n có trong s và đứng riêng thành từ: tên "An" không nằm trong "And" */
export function hasWord(s: string, n: string): boolean {
  const word = /[\p{L}\p{N}]/u;
  for (let i = s.indexOf(n); i >= 0; i = s.indexOf(n, i + 1)) if (!word.test(s[i - 1] || '') && !word.test(s[i + n.length] || '')) return true;
  return false;
}
/** Tên người cũng là một từ tiếng Anh thông thường ("My team", "Will you"): không ép model giữ nguyên, không bỏ câu vì thiếu */
const COMMON = new Set('a an art bill can dan do grant hope hung in is it joy lane long mark may my on own pat rich rose so sue the thing to van will'.split(' '));

/** Dữ liệu từ renderer: sai kiểu hay câu rỗng thì null */
export function parseAsk(raw: unknown): TranslateAsk | null {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>; const text = str(c.text, MAX_TEXT);
  return text && Number.isSafeInteger(c.id) ? { id: c.id as number, text, before: strs(c.before, MAX_BEFORE, 400), names: strs(c.names, MAX_NAMES, 80).filter(n => !COMMON.has(n.toLowerCase()) && hasWord(text, n)) } : null;
}

export function promptOf({ text, before, names }: Omit<TranslateAsk, 'id'>): string {
  const terms = names.length ? `Reference the following translations:\n${names.map(n => `${n} translates to ${n}`).join('\n')}\n\n` : '';
  if (!before.length) return `${terms}Translate the following text into Vietnamese. Note that you should only output the translated result without any additional explanation:\n\n${text}`;
  return `${terms}[Background Information]\n${before.join('\n')}\n\nPlease translate the following text into Vietnamese, taking the provided background information into consideration. Only output the translated result.\n\n[Source Text]\n${text}`;
}

/** Thân request /v1/chat/completions. Số token tối đa theo độ dài câu: model lặp chữ thì dừng sớm, không giữ GPU. */
export function requestBody(a: Omit<TranslateAsk, 'id'>) {
  return { messages: [{ role: 'user', content: promptOf(a) }], stream: false, temperature: 0, repeat_penalty: 1.05, max_tokens: Math.min(512, 48 + Math.ceil(a.text.length * 0.8)) };
}

/** Nhãn model tự thêm khi không dịch được mẩu câu quá ngắn: "The" → "Bản gốc: The" (đo với model thật) */
const LABEL = /^(bản gốc|bản dịch|câu gốc|văn bản( gốc| nguồn)?|nguồn|dịch|source( text)?|translation)\s*:/i;
/** Bản dịch dùng được, '' thì giữ câu gốc: rỗng, y hệt câu gốc, nhắc lại đề bài, dài bất thường, hay mất một tên có trong câu gốc. */
export function cleanAnswer(raw: unknown, a: Pick<TranslateAsk, 'text' | 'names'>): string {
  let s = str(raw, 4000);
  if (!/^["“]/.test(a.text)) s = s.replace(/^["“](.*)["”]$/, '$1').trim();
  if (!s || /\[(Source Text|Background Information)\]|translates to|Translate the following/i.test(s)) return '';
  if (s.toLowerCase() === a.text.toLowerCase() || (LABEL.test(s) && !a.text.includes(':'))) return '';
  if (s.length > a.text.length * 3 + 60) return '';
  return a.names.every(n => !hasWord(a.text, n) || hasWord(s, n)) ? s : '';
}
