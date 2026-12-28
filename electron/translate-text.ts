/* =====================================================================
   CHỮ GỬI CHO MODEL DỊCH VÀ CHỮ NHẬN VỀ (#287). File thuần: test đơn vị và lượt đo với model thật (tests/wer) dùng chung.
   Hy-MT3 không có system prompt; mẫu câu theo README của model (danh sách từ, bối cảnh, câu gốc), viết bằng tiếng Anh vì đích là tiếng Việt hay tiếng Anh.
   ===================================================================== */
/** names: tên có trong câu, giữ nguyên. alias: tên viết bằng chữ Nhật trong câu ("ラン"), tên đúng ("Lan") và cách đọc ("ran"). to: thứ tiếng đích */
export interface TranslateAsk { id: number; text: string; before: string[]; names: string[]; alias?: Alias[]; to?: 'vi' | 'en'; /** Dịch lời thoại của ghi chú: không ai đang chờ câu này, được chạy lâu hơn */ note?: true }
export type Alias = [from: string, name: string, read: string];

export const MAX_TEXT = 1200;
export const MAX_BEFORE = 5;
export const MAX_NAMES = 40;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().slice(0, max);
const strs = (v: unknown, count: number, max: number) => (Array.isArray(v) ? v : []).map(x => str(x, max)).filter(Boolean).slice(-count);

/** Chữ Nhật: viết liền, không có dấu cách giữa các từ. Mỗi chữ khoảng một token, dịch ra tiếng Việt dài gấp vài lần */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u;
const CJK_ALL = new RegExp(CJK.source, 'gu');
/** Độ dài câu quy về chữ Latin */
const size = (s: string) => s.length + (s.match(CJK_ALL) || []).length * 2;
/** Câu tiếng Nhật tốn nhiều token hơn trên mỗi chữ: giới hạn ngắn hơn để đề bài vừa ngữ cảnh */
const cap = (s: string, max: number) => (CJK.test(s) ? s.slice(0, Math.floor(max * 0.4)) : s);
const inWord = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c) && !CJK.test(c);

/** Chỗ n đứng riêng thành từ trong s, -1 khi không có: tên "An" không nằm trong "And". Chữ Nhật liền kề ("Lanさん") không tính là cùng từ */
function wordAt(s: string, n: string): number {
  for (let i = s.indexOf(n); i >= 0; i = s.indexOf(n, i + 1)) if (!inWord(s[i - 1]) && !inWord(s[i + n.length])) return i;
  return -1;
}
export const hasWord = (s: string, n: string) => !!n && wordAt(s, n) >= 0;
/** Bỏ dấu và viết thường, giữ số chữ: "Hùng" → "hung" */
const flat = (s: string) => Array.from(s.normalize('NFC'), c => { const x = c.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase(); return x.length === c.length ? x : c; }).join('');
/** Đưa tên về đúng cách viết khi model viết khác dấu, khác hoa thường ("Hung" → "Hùng") hay viết theo cách đọc ("Ran" → "Lan"). null khi câu không có tên này */
function keepName(s: string, name: string, forms: string[] = []): string | null {
  if (hasWord(s, name)) return s;
  const nfc = s.normalize('NFC'); const low = flat(nfc);
  for (const f of [name, ...forms]) {
    const i = f ? wordAt(low, flat(f)) : -1; if (i < 0) continue;
    // Tên viết hoa mà ở đây viết thường thì là từ khác: "hoa lan"
    if (/^\p{Lu}/u.test(name) && /^\p{Ll}/u.test(nfc.slice(i))) continue;
    return nfc.slice(0, i) + name + nfc.slice(i + f.length);
  }
  return null;
}
/** Tên người cũng là một từ tiếng Anh thông thường ("My team", "Will you"). Tên vẫn có trong đề bài: model thật dịch đúng cả "Hope will join" lẫn "Hope you are well" (#287) */
const COMMON = new Set('a an art bill can dan do grant hope hung in is it joy lane long mark may my on own pat rich rose so sue the thing to van will'.split(' '));
/** Bản dịch thiếu tên này thì chắc chắn sai. Từ thông thường ở đầu câu có thể không phải tên ("Will you join?"): bỏ câu thì người dùng mất một bản dịch đúng.
    Đứng ngay sau một từ khác mà viết hoa thì là tên ("ask Will"), trừ tháng Năm ("in May"). */
function mustKeep(text: string, name: string): boolean {
  if (!COMMON.has(name.toLowerCase())) return true;
  if (name === 'May' || !/^\p{Lu}/u.test(name)) return false;
  for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) if (!inWord(text[i + name.length]) && /[\p{L}\p{N}]\s+$/u.test(text.slice(0, i))) return true;
  return false;
}

/** Dữ liệu từ renderer: sai kiểu hay câu rỗng thì null */
export function parseAsk(raw: unknown): TranslateAsk | null {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>; const text = cap(str(c.text, MAX_TEXT), MAX_TEXT);
  return text && Number.isSafeInteger(c.id) ? { id: c.id as number, text, before: strs(c.before, MAX_BEFORE, 400).map(x => cap(x, 300)), names: strs(c.names, MAX_NAMES, 80).filter(n => hasWord(text, n)),
    alias: (Array.isArray(c.alias) ? c.alias : []).map(x => [str(x?.[0], 80), str(x?.[1], 80), str(x?.[2], 80)] as Alias).filter(([from, name]) => from && name && text.includes(from)).slice(0, MAX_NAMES), to: c.to === 'en' ? 'en' : 'vi', ...(c.note === true ? { note: true as const } : {}) } : null;
}

export function promptOf({ text, before, names, alias = [], to }: Omit<TranslateAsk, 'id'>): string {
  const words = [...names.map(n => `${n} translates to ${n}`), ...alias.map(([from, name]) => `${from} translates to ${name}`)]; const lang = to === 'en' ? 'English' : 'Vietnamese';
  const terms = words.length ? `Reference the following translations:\n${words.join('\n')}\n\n` : '';
  if (!before.length) return `${terms}Translate the following text into ${lang}. Note that you should only output the translated result without any additional explanation:\n\n${text}`;
  return `${terms}[Background Information]\n${before.join('\n')}\n\nPlease translate the following text into ${lang}, taking the provided background information into consideration. Only output the translated result.\n\n[Source Text]\n${text}`;
}

/** Thân request /v1/chat/completions. Số token tối đa theo độ dài câu: model lặp chữ thì dừng sớm, không giữ GPU. */
export function requestBody(a: Omit<TranslateAsk, 'id'>) {
  return { messages: [{ role: 'user', content: promptOf(a) }], stream: false, temperature: 0, repeat_penalty: 1.05, max_tokens: Math.min(512, 48 + Math.ceil(size(a.text) * 0.8)) };
}

/** Nhãn model tự thêm khi không dịch được mẩu câu quá ngắn: "The" → "Bản gốc: The" (đo với model thật) */
const LABEL = /^(bản gốc|bản dịch|câu gốc|văn bản( gốc| nguồn)?|nguồn|dịch|source( text)?|original( text)?|translation|translated text|english|vietnamese)\s*:/i;
/** Từ có dấu tiếng Việt */
const VI_WORD = /[ăâđêôơưáàảãạắằẳẵặấầẩẫậéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;
/** Bản dịch dùng được, '' thì giữ câu gốc: rỗng, y hệt câu gốc, nhắc lại đề bài, dài bất thường, còn chữ Nhật, chưa dịch sang tiếng Anh,
    hay mất một tên có trong câu gốc. */
export function cleanAnswer(raw: unknown, a: Pick<TranslateAsk, 'text' | 'names' | 'alias' | 'to'>): string {
  let s = str(raw, 4000);
  if (!/^["“]/.test(a.text)) s = s.replace(/^["“](.*)["”]$/, '$1').trim();
  if (!s || /\[(Source Text|Background Information)\]|translates to|Translate the following/i.test(s)) return '';
  if (s.toLowerCase() === a.text.toLowerCase() || (LABEL.test(s) && !a.text.includes(':'))) return '';
  if (s.length > size(a.text) * 3 + 60) return '';
  const alias = a.alias || [];
  for (const [name, forms] of [...a.names.filter(n => hasWord(a.text, n) && mustKeep(a.text, n)).map(n => [n, []] as const), ...alias.map(([from, name, read]) => [name, [from, read]] as const)]) {
    const fixed = keepName(s, name, [...forms]); if (fixed === null) return ''; s = fixed;
  }
  const rest = [...a.names, ...alias.map(x => x[1])].reduce((x, n) => x.split(n).join(' '), s);
  if (CJK.test(rest)) return '';
  const words = rest.split(/\s+/).filter(w => /\p{L}/u.test(w));
  return a.to === 'en' && words.filter(w => VI_WORD.test(w)).length > words.length * 0.3 ? '' : s;
}
