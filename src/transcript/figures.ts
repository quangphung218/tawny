import { foldVi } from '../core/fold';

/* Con số trong lời thoại, để so hai lần nghe (whisper-lines.ts dropKnown, #330). Chữ Việt ở đây chỉ để so khớp, không hiện ra màn.
   Con số nằm hai bên chỗ cắt: "một trăm | hai mươi triệu" nghe riêng là "100." rồi "20 triệu", nghe liền là "120 triệu" */
export const DIGIT = /[\p{Nd}%$€£¥₫]/u;
export const NUMBERS: Record<string, string> = { không: '0', một: '1', mốt: '1', hai: '2', ba: '3', bốn: '4', tư: '4', năm: '5', lăm: '5', sáu: '6', bảy: '7', tám: '8', chín: '9', mười: '10',
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19',
  twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90' };
const UNITS = new Set(['mươi', 'trăm', 'nghìn', 'ngàn', 'triệu', 'tỷ', 'tỉ', 'phẩy', 'rưỡi', 'hundred', 'thousand', 'million', 'billion', 'point']);
const LINKS = new Set(['lẻ', 'linh', 'and']);
/** Đơn vị đi liền con số: "25 | phần trăm", "9 giờ | 30 phút" */
const MEASURES = new Set(['phần', 'đồng', 'giờ', 'phút', 'percent', 'dollars', 'euros', 'yen']);
/** Con số để so: bỏ dấu câu ở hai đầu và dấu ngăn hàng nghìn, giữ % và ký hiệu tiền */
const figure = (w: string) => w.normalize('NFC').toLowerCase().replace(/^[^\p{L}\p{N}%$€£¥₫]+|[^\p{L}\p{N}%$€£¥₫]+$/gu, '').replace(/(?<=\d)[.,](?=\d{3})/g, '');
export const isNumber = (w: string) => { const f = figure(w); return DIGIT.test(f) || Object.hasOwn(NUMBERS, f) || UNITS.has(f); };
export const sameFigure = (a: string, b: string) => { const [x, y] = [figure(a), figure(b)].map(f => (Object.hasOwn(NUMBERS, f) ? NUMBERS[f] : f)); return x === y || (!DIGIT.test(a + b) && foldVi(x) === foldVi(y)); };
/** Số chữ ở cuối `words` là một con số, 0 khi câu không hết ở con số */
export function numberTail(words: string[]): number {
  let k = 0; while (k < words.length && (isNumber(words[words.length - 1 - k]) || LINKS.has(figure(words[words.length - 1 - k])))) k++;
  while (k && LINKS.has(figure(words[words.length - k]))) k--;
  return words.slice(words.length - k).some(isNumber) ? k : 0;
}
/** Hai chữ liền nhau là con số và đơn vị của nó, hay đơn vị rồi tới số nhỏ hơn */
export const betweenFigure = (a: string, b: string) => (isNumber(a) || MEASURES.has(figure(a))) && (DIGIT.test(b) || MEASURES.has(figure(b)));
