/* =====================================================================
   TIẾNG CỦA NGƯỜI KHÁC LỌT VÀO MICRO (#287). Không đeo tai nghe thì micro thu lại tiếng loa, và track "Bạn" có câu lặp của track
   "Người khác". Module này nói bước âm thanh nào của micro là tiếng người dùng, bước nào chỉ là tiếng loa lọt vào.
   Cách tính, mỗi bước 32 ms:
   1. Đo năng lượng của micro và của kênh máy trong BANDS dải tần.
   2. Trên vài giây gần nhất mà kênh máy có tiếng, tìm độ trễ làm hai đường năng lượng giống nhau nhất. Giống nhau rõ (MIN_CORR) thì
      có tiếng lọt; mức lọt của từng dải là trung vị của tỉ số. Hai người nói cùng lúc với tai nghe thì hai đường không giống nhau.
   3. Bước micro không to hơn hẳn mức lọt dự đoán thì là tiếng lọt.
   Kênh máy có thể tới trễ hơn micro, nên một bước có thể đổi kết luận trong vài trăm mili giây sau: nơi dùng hỏi lại own().
   Thuần, không DOM.
   ===================================================================== */
import { HOP, PRE_HOPS, SEG_RATE, type Track } from './segmenter';

const BANDS = 8;
/** Mép các dải (Hz), chia đều theo thang log trong vùng tiếng nói */
const EDGES = Array.from({ length: BANDS + 1 }, (_, i) => 150 * (6000 / 150) ** (i / BANDS));
const hops = (sec: number) => Math.round(sec * SEG_RATE / HOP);
/** Kênh máy sớm hay trễ hơn micro tối đa chừng này bước (khoảng 400 ms) */
const MAX_LAG = hops(0.4);
/** Giữ lại chừng này bước để hỏi lại (đoạn dài nhất của segmenter và phần tìm độ trễ) */
const KEEP = hops(16);
/** Cửa sổ tìm mức lọt, số bước kênh máy có tiếng ít nhất để kết luận, và nhịp tính lại */
const WINDOW = hops(6), MIN_ACTIVE = hops(1.2), EVERY = 8;
/** Hệ số tương quan (0–1) tối thiểu để coi là tiếng lọt */
const MIN_CORR = 0.6;
/** Micro có giống kênh máy không, xét riêng từng cửa sổ ngắn chừng này. Đo với giọng giả: tiếng lọt từ 0,51 trở lên, đeo tai nghe mà hai
    người cùng nói thì tối đa 0,36 */
const ALIKE_WINDOW = hops(2), ALIKE_CORR = 0.4;
/** Tiếng vang trong phòng giảm chừng này mỗi bước (năng lượng) */
const DECAY = 0.5;
/** Micro phải to hơn mức lọt dự đoán chừng này lần (năng lượng) thì dải đó mới là tiếng người dùng */
const MARGIN = 6;
/** Phần năng lượng của micro nằm ở các dải trội ít nhất chừng này thì bước đó là tiếng người dùng */
const OWN_SHARE = 0.5;
const EPS = 1e-9;
/** Micro nhỏ hơn năng lượng này (RMS khoảng 0,007) thì không phải tiếng nói */
const FAINT = 5e-5;
/** Kênh máy phải lên xuống ít nhất chừng này (phương sai của log năng lượng) mới so được */
const MIN_VAR = 0.25;
/** Dải của kênh máy nhỏ hơn chừng này lần cả bước (năng lượng, 40 dB) thì không xét: bộ nén hai kênh để lẫn một chút tiếng của micro
    vào đó, nên khi kênh máy kêu đều, tiếng của người dùng giống như tiếng lọt */
const CODEC = 1e-4;
/** Số bước mỗi bên cùng quyết định một bước là tiếng của ai (khoảng 100 ms) */
const NEAR = 3;
/** Kênh máy coi là có tiếng từ năng lượng này (RMS khoảng 0,005) */
const ACTIVE = 2.5e-5;

/* FFT cơ số 2 tại chỗ, đủ cho một bước 512 mẫu */
const COS = Float64Array.from({ length: HOP / 2 }, (_, i) => Math.cos(2 * Math.PI * i / HOP));
const SIN = Float64Array.from({ length: HOP / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / HOP));
const HANN = Float64Array.from({ length: HOP }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / HOP));
const re = new Float64Array(HOP), im = new Float64Array(HOP);
function fft() {
  for (let i = 1, j = 0; i < HOP; i++) { let bit = HOP >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const x = re[i]; re[i] = re[j]; re[j] = x; } }
  for (let len = 2; len <= HOP; len <<= 1) {
    const step = HOP / len; const half = len >> 1;
    for (let i = 0; i < HOP; i += len) for (let k = 0; k < half; k++) {
      const c = COS[k * step], s = SIN[k * step]; const a = i + k, b = a + half;
      const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}
/** Năng lượng của từng dải trong một bước, cùng thang với bình phương RMS */
function bands(x: Float32Array): Float32Array {
  for (let i = 0; i < HOP; i++) { re[i] = x[i] * HANN[i]; im[i] = 0; }
  fft();
  const out = new Float32Array(BANDS);
  for (let b = 0; b < BANDS; b++) {
    const lo = Math.max(1, Math.round(EDGES[b] * HOP / SEG_RATE)), hi = Math.max(lo + 1, Math.round(EDGES[b + 1] * HOP / SEG_RATE));
    let e = 0; for (let k = lo; k < hi; k++) e += re[k] * re[k] + im[k] * im[k];
    out[b] = 16 * e / (3 * HOP * HOP);
  }
  return out;
}
const median = (a: number[]) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };

interface Path { lag: number; gain: Float32Array }
/** Năng lượng từng dải của một bước, và log của nó (dùng lại nhiều lần khi so hai kênh) */
interface Row { e: Float32Array; log: Float32Array }
const row = (e: Float32Array): Row => ({ e, log: e.map(v => Math.log(v + EPS)) });

export class Bleed {
  /** Chỉ số của bước đầu tiên còn giữ */
  private base = 0;
  private mic: Row[] = []; private sys: Row[] = []; private active: boolean[] = [];
  private path: Path | null = null;
  /** Của mọi bước từ đầu, không bỏ bớt: kênh máy có tiếng không, và micro có giống kênh máy không (thiếu: chưa đủ dữ liệu) */
  private sounded: boolean[] = []; private alikeAt: (boolean | undefined)[] = [];
  /** every: số bước giữa hai lần tính lại mức lọt */
  constructor(private every = EVERY) {}

  /** Có tiếng của người khác lọt vào micro */
  get found() { return !!this.path; }

  /** Thêm một bước của hai kênh */
  push(mic: Float32Array, sys: Float32Array) {
    const s = bands(sys); let sum = 0; for (const v of s) sum += v;
    for (let b = 0; b < BANDS; b++) s[b] = Math.max(s[b], sum * CODEC);
    const last = this.sys[this.sys.length - 1];
    if (last) for (let b = 0; b < BANDS; b++) s[b] = Math.max(s[b], last.e[b] * DECAY);
    this.sounded.push(sum > ACTIVE); this.alikeAt.push(undefined);
    this.mic.push(row(bands(mic))); this.sys.push(row(s)); this.active.push(sum > ACTIVE);
    if (this.mic.length > KEEP * 1.5) { const cut = this.mic.length - KEEP; for (const a of [this.mic, this.sys, this.active]) a.splice(0, cut); this.base += cut; }
    if ((this.base + this.mic.length) % this.every === 0) { this.learn(); this.compare(); }
  }
  /** Ghi lại micro có giống kênh máy không trong cửa sổ ngắn vừa qua. Một cửa sổ thấy giống là đủ */
  private compare() {
    const to = this.mic.length - MAX_LAG, from = Math.max(MAX_LAG, to - ALIKE_WINDOW); const idx: number[] = [];
    for (let i = from; i < to; i++) if (this.active[i]) idx.push(i);
    if (idx.length < MIN_ACTIVE) return;
    let same = false; for (let d = -MAX_LAG; d <= MAX_LAG && !same; d++) same = this.alike(idx, d) >= ALIKE_CORR;
    for (let i = from; i < to; i++) this.alikeAt[this.base + i] ||= same;
  }
  /** Tiếng của micro trong khoảng này (giây) có thể là tiếng lọt vào. Không, khi trong phần lớn khoảng đó kênh máy im hoặc micro nghe khác
      hẳn kênh máy (đeo tai nghe). Chưa đủ dữ liệu thì coi là có thể. */
  maybe(from: number, to: number): boolean {
    const a = Math.max(0, Math.floor(from * SEG_RATE / HOP)), b = Math.min(this.sounded.length, Math.ceil(to * SEG_RATE / HOP)); let own = 0;
    for (let i = a; i < b; i++) if (this.alikeAt[i] === false || !this.sounded.slice(Math.max(0, i - MAX_LAG), i + MAX_LAG + 1).includes(true)) own++;
    return own * 2 <= b - a;
  }

  private learn() {
    const n = this.mic.length; const idx: number[] = [];
    for (let i = n - 1 - MAX_LAG; i >= MAX_LAG && i >= n - WINDOW - MAX_LAG; i--) if (this.active[i]) idx.push(i);
    if (idx.length < MIN_ACTIVE) return;
    let lag = 0, corr = -1;
    for (let d = -MAX_LAG; d <= MAX_LAG; d++) { const c = this.alike(idx, d); if (c > corr) { corr = c; lag = d; } }
    const gain = new Float32Array(BANDS).map((_, b) => Math.exp(median(idx.map(i => this.mic[i + lag].log[b] - this.sys[i].log[b]))));
    if (corr >= MIN_CORR) this.path = { lag, gain };
    // Đã đeo tai nghe hay vặn nhỏ loa: micro nhỏ hơn hẳn mức đã học thì mức đó không còn đúng
    else if (this.path && gain.every((g, b) => g < this.path!.gain[b] / 4)) this.path = null;
  }
  /** Tương quan của hai đường năng lượng khi micro trễ `lag` bước, đã bỏ mức trung bình của từng dải. Kênh máy kêu đều (nhạc chờ,
      tiếng ù) thì không có gì để so: 0 */
  private alike(idx: number[], lag: number): number {
    let sxy = 0, sxx = 0, syy = 0;
    for (let b = 0; b < BANDS; b++) {
      let mx = 0, my = 0; for (const i of idx) { mx += this.sys[i].log[b]; my += this.mic[i + lag].log[b]; }
      mx /= idx.length; my /= idx.length;
      for (const i of idx) { const x = this.sys[i].log[b] - mx, y = this.mic[i + lag].log[b] - my; sxy += x * y; sxx += x * x; syy += y * y; }
    }
    return sxx < MIN_VAR * idx.length * BANDS || !syy ? 0 : sxy / Math.sqrt(sxx * syy);
  }

  /** Bước i (tính từ bước đầu tiên đưa vào) của micro có tiếng người dùng, không chỉ là tiếng lọt vào. Xét cả các bước bên cạnh:
      một bước lẻ to hơn dự đoán chưa phải là tiếng nói. */
  own(i: number): boolean {
    if (!this.path) return true;
    const k = i - this.base; let yes = 0, all = 0;
    for (let j = Math.max(0, k - NEAR); j <= k + NEAR && j < this.mic.length; j++) { all++; if (this.louder(j, this.path)) yes++; }
    return yes * 2 > all;
  }
  private louder(k: number, p: Path): boolean {
    const m = this.mic[k].e; const s = this.sys[Math.max(0, Math.min(this.sys.length - 1, k - p.lag))].e;
    let own = 0, all = 0;
    for (let b = 0; b < BANDS; b++) { all += m[b]; if (m[b] > MARGIN * p.gain[b] * s[b]) own += m[b]; }
    return all > FAINT && own >= OWN_SHARE * all;
  }
}

/** Kênh kia to hơn kênh này chừng này lần (RMS): phần nghe được ở kênh này là do bộ mã hoá âm thanh hai kênh để lẫn sang */
const LEAK = 10;
/** Nghe trước chừng này bước rồi mới kết luận khi đọc cả file */
const AHEAD = hops(7);
/** Chỗ phải tắt tiếng của từng track trong một file hai kênh: mỗi phần tử là một bước HOP mẫu, 1 là tắt tiếng. echo: để hỏi maybe(). mic, sys: mẫu thứ i (16 kHz).
    Micro: tiếng của người khác lọt vào. Cả hai: phần kênh kia lẫn sang khi nén. Nhường luồng chính đều đặn, file có thể dài vài giờ. */
export async function trackMutes(mic: (i: number) => number, sys: (i: number) => number, samples: number): Promise<Record<Track, Uint8Array> & { echo: Bleed }> {
  const n = Math.ceil(samples / HOP); const me = new Uint8Array(n), them = new Uint8Array(n); const echo = new Bleed(32);
  const a = new Float32Array(HOP), b = new Float32Array(HOP); const quiet = new Uint8Array(n);
  for (let h = 0; h < n; h++) {
    let ea = 0, eb = 0;
    for (let i = 0; i < HOP; i++) { const x = h * HOP + i; const inside = x < samples; a[i] = inside ? mic(x) : 0; b[i] = inside ? sys(x) : 0; ea += a[i] * a[i]; eb += b[i] * b[i]; }
    if (ea * LEAK * LEAK < eb) me[h] = 1; if (eb * LEAK * LEAK < ea) them[h] = 1;
    if (ea < FAINT * HOP) quiet[h] = 1;
    echo.push(a, b);
    if (h >= AHEAD && !echo.own(h - AHEAD)) me[h - AHEAD] = 1;
    if (h % 2000 === 1999) await new Promise(r => setTimeout(r, 0));
  }
  for (let h = Math.max(0, n - AHEAD); h < n; h++) if (!echo.own(h)) me[h] = 1;
  return { me: spare(me, quiet), them: spare(them), echo };
}
/** Bước cạnh một bước có tiếng thì không tắt tiếng, để không mất đầu và đuôi chữ. quiet: bước nhỏ tiếng, không tính là có tiếng */
function spare(mute: Uint8Array, quiet?: Uint8Array): Uint8Array {
  const out = mute.slice();
  mute.forEach((m, h) => { if (!m && !quiet?.[h]) for (let j = Math.max(0, h - PRE_HOPS); j <= h + PRE_HOPS && j < out.length; j++) out[j] = 0; });
  return out;
}
