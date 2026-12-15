/* ---------- So khung hình cho tự chụp slide (#266) ----------
   Hàm thuần: nhận khung xám FRAME_W×FRAME_H mỗi nhịp, trả việc cần làm với khung đó. Không đụng DOM, media hay ghi chú.

   Mỗi nhịp:
   1. Chia khung thành lưới ô. Ô "đổi" khi độ lệch điểm ảnh trung bình so với nhịp trước vượt CELL_DIFF. Ô đổi dồn dập là ô đang động.
   2. Ô đang động chiếm từ LIVE_MAX khung thì không có slide để chụp (Gallery view, video toàn khung): bỏ qua.
   3. Phần còn lại đứng yên đủ SETTLE nhịp thì so với mọi khung đã giữ:
      - giống, hay chỉ bớt nội dung (quay lại slide đã chụp, kể cả lúc nó chưa hiện hết dòng): bỏ qua;
      - chỉ thêm nội dung (slide hiện từng dòng): thay ảnh đã giữ, vì ảnh mới có đủ mọi thứ của ảnh cũ;
      - khác: giữ ảnh mới.

   Vùng không được so chia hai loại:
   - Ô người, video: động, và không giống nền trang từ lâu (PAGE_AGE). Chỉ loại này được nhớ kèm ảnh đã giữ.
   - Ô trang đang động: vùng slide vừa bị lướt nhanh, chữ đang chạy. Loại tạm thời, không bao giờ nhớ. Còn loại này thì phép so chưa đủ vùng:
     không thay ảnh cũ. Chờ nó yên; quá WAIT nhịp mà vẫn khác thì giữ thêm ảnh mới. */

export const FRAME_W = 320;
export const FRAME_H = 180;
export const TICK_MS = 1000;
const CELL = 10;
const COLS = FRAME_W / CELL;
const ROWS = FRAME_H / CELL;
const N = COLS * ROWS;
const PX = CELL * CELL;
/** Điểm ảnh đầu tiên của mỗi ô */
const START = Int32Array.from({ length: N }, (_, c) => Math.floor(c / COLS) * CELL * FRAME_W + (c % COLS) * CELL);

/** Độ lệch trung bình (0..255) để coi một ô là đã đổi */
const CELL_DIFF = 10;
/** Độ lệch chuẩn dưới mức này thì ô phẳng: không có chữ hay hình */
const FLAT_STD = 4;
/** Hai mức xám cách nhau dưới mức này là cùng một nền */
const SAME_LEVEL = 10;
/** Điểm ảnh lệch nền từ mức này là nét chữ hay hình */
const INK = 24;
/** Ô cùng hoạ tiết chỉ khác độ đậm (dòng cũ mờ đi khi dòng mới hiện, hình nén nét dần) thì không tính là đổi */
const SAME_PATTERN = 0.9;
/** Số nhịp đứng yên trước khi so */
const SETTLE = 4;
/** Ô đổi từ chừng này phần khung (ngoài ô động) thì khung chưa đứng yên. Con trỏ chuột chỉ chạm vài ô. */
const MOVING = 0.012;
/** Phần khung đổi để coi là slide khác: tính riêng các ô trang (chữ trên nền trang), hoặc tính mọi ô. Mức sau cao hơn vì người đổi tư thế
    không phải slide mới. */
const NEW_SLIDE = 0.012;
const NEW_ANY = 0.03;
/** Phần khung đổi để coi là slide vừa hiện thêm dòng */
const ADDED = 0.006;
/** Dòng ngắn hơn ADDED: từ chừng này ô, chỉ thêm, và các ô đó đã yên SETTLE nhịp (con trỏ đang chạy thì không) */
const SHORT_LINE = 2;
/** Ô lạc loại (con trỏ, viền) được phép có trong một lần chỉ thêm hay chỉ bớt */
const STRAY = 0.2;
/** Ô động: trong MEMORY nhịp có ít nhất BURSTS lần đổi lại khi lần đổi trước chưa quá GAP nhịp. Yên QUIET nhịp thì thôi tính là đang động.
    MEMORY dài vì người trong hình camera có khi ngồi yên cả phút giữa hai lần cử động. */
const BURSTS = 3;
const GAP = 4;
const MEMORY = 300;
const QUIET = 8;
/** Ô động chiếm từ chừng này phần khung thì khung không có slide */
const LIVE_MAX = 0.3;
/** Ô có từ chừng này điểm ảnh cùng mức với nền chung của khung là ô trang. Ô động không là ô trang suốt PAGE_AGE nhịp là ô người. */
const PAGE = 0.35;
const PAGE_AGE = 20;
/** Trang không có nền chung (nền ảnh, nền chuyển màu) thì không nhận ra ô trang: ô phải động kéo dài chừng này nhịp mới là ô người */
const HABIT = 20;
/** Ô trang đang động chiếm quá chừng này phần khung thì phép so chưa đủ vùng; chờ tối đa WAIT nhịp */
const UNSURE = 0.01;
const WAIT = 20;
/** Còn ít hơn chừng này phần khung để so thì chỉ bỏ các ô đang động, không bỏ các ô từng động */
const MIN_AREA = 0.4;
/** Hình camera (Gallery view, người nói toàn khung): ô người phủ từ CAMERA phần giữa khung. Nếu khung cũng không có màu nền nào chiếm tới
    PLAIN số điểm ảnh thì mỗi bản ghi chỉ giữ chừng này ảnh loại đó. Dải khung mặt người ở cạnh slide không tính. */
export const PHOTO_MAX = 5;
const PLAIN = 0.38;
const CAMERA = 0.12;

interface Frame { px: Uint8Array; mean: Float32Array; std: Float32Array; page: Uint8Array; bg: number; plain: number }
interface Kept { frame: Frame; mask: Uint8Array; photo: boolean }
export type Verdict = { do: 'skip' } | { do: 'keep' } | { do: 'replace'; index: number };

/** Đổi RGBA của canvas FRAME_W×FRAME_H sang xám */
export function toGray(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  const out = new Uint8Array(FRAME_W * FRAME_H);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return out;
}

function analyse(px: Uint8Array): Frame {
  const mean = new Float32Array(N); const std = new Float32Array(N); const levels = new Uint16Array(64);
  for (const v of px) levels[v >> 2]++;
  for (let c = 0; c < N; c++) {
    let sum = 0; let sq = 0;
    for (let y = 0, i = START[c]; y < CELL; y++, i += FRAME_W) for (let x = i; x < i + CELL; x++) { const v = px[x]; sum += v; sq += v * v; }
    mean[c] = sum / PX; std[c] = Math.sqrt(Math.max(0, sq / PX - mean[c] * mean[c]));
  }
  let top = 0; for (let i = 1; i < levels.length; i++) if (levels[i] > levels[top]) top = i;
  const bg = top * 4 + 2; const page = new Uint8Array(N);
  for (let c = 0; c < N; c++) {
    let n = 0;
    for (let y = 0, i = START[c]; y < CELL; y++, i += FRAME_W) for (let x = i; x < i + CELL; x++) if (Math.abs(px[x] - bg) < SAME_LEVEL) n++;
    if (n >= PX * PAGE) page[c] = 1;
  }
  return { px, mean, std, page, bg, plain: ((levels[top - 1] || 0) + levels[top] + (levels[top + 1] || 0)) / px.length };
}
function eachPx(c: number, fn: (i: number) => void) {
  for (let y = 0, i = START[c]; y < CELL; y++, i += FRAME_W) for (let x = i; x < i + CELL; x++) fn(x);
}
function changed(a: Frame, b: Frame, c: number): boolean {
  const p = a.px; const q = b.px; let d = 0;
  for (let y = 0, i = START[c]; y < CELL; y++, i += FRAME_W) for (let x = i; x < i + CELL; x++) d += Math.abs(p[x] - q[x]);
  return d / PX > CELL_DIFF;
}
/** Hai ô có hoạ tiết và cùng hoạ tiết đó (hệ số tương quan) */
function samePattern(a: Frame, b: Frame, c: number): boolean {
  if (a.std[c] < FLAT_STD || b.std[c] < FLAT_STD) return false;
  let s = 0; eachPx(c, i => { s += (a.px[i] - a.mean[c]) * (b.px[i] - b.mean[c]); });
  return s / PX / (a.std[c] * b.std[c]) > SAME_PATTERN;
}

/** Mọi nét có trong ô của a còn nguyên trong b: hai dòng sát nhau chung một ô, dòng dưới hiện sau */
function holds(a: Frame, b: Frame, c: number): boolean {
  let n = 0; let d = 0; eachPx(c, i => { if (Math.abs(a.px[i] - a.bg) >= INK) { n++; d += Math.abs(a.px[i] - b.px[i]); } });
  return n > 0 && d / n < CELL_DIFF;
}

/** soon: vừa thêm một dòng ngắn, phải chờ các ô đó yên mới biết là chữ hay con trỏ */
type Relation = 'same' | 'less' | 'more' | 'other' | 'soon';
/** Khung b so với khung đã giữ a, bỏ qua các ô skip. settled: ô đã yên đủ SETTLE nhịp. */
function relation(a: Frame, b: Frame, skip: (c: number) => boolean, settled: (c: number) => boolean): Relation {
  let area = 0; let added = 0; let removed = 0; let edited = 0; let moving = 0; let onPage = 0;
  for (let c = 0; c < N; c++) {
    if (skip(c)) continue;
    area++;
    if (!changed(a, b, c) || samePattern(a, b, c)) continue;
    if (!settled(c)) moving++;
    if (a.page[c] || b.page[c]) onPage++;
    const flatA = a.std[c] < FLAT_STD; const flatB = b.std[c] < FLAT_STD;
    if (flatA && !flatB) added++;
    else if (!flatA && flatB) removed++;
    else if (flatA && Math.abs(a.mean[c] - a.bg) < SAME_LEVEL) added++;
    else if (flatA && Math.abs(b.mean[c] - b.bg) < SAME_LEVEL) removed++;
    else if (a.page[c] && holds(a, b, c)) added++;
    else if (b.page[c] && holds(b, a, c)) removed++;
    else edited++;
  }
  const total = added + removed + edited; const few = area * ADDED;
  const differs = total >= area * NEW_ANY || onPage >= area * NEW_SLIDE;
  if (Math.abs(a.bg - b.bg) >= SAME_LEVEL && differs) return 'other';
  if (total < few) return total < SHORT_LINE || added < total ? 'same' : moving ? 'soon' : 'more';
  if (removed + edited <= total * STRAY && removed + edited < few) return 'more';
  if (added + edited <= total * STRAY && added + edited < few) return 'less';
  return differs ? 'other' : 'same';
}

/** Một lượt theo dõi. push() nhận khung mới nhất và trả việc cần làm. keep và replace đã được ghi nhớ khi push() trả về. */
export function createSlideWatch() {
  let prev: Frame | null = null; let still = 0; let tick = 0; let photos = 0; let waited = 0; let limited = false;
  /** null: lần giữ đó đã bị undo(). before: bản ngay trước lần giữ hay thay gần nhất của cùng chỉ số. */
  const kept: (Kept | null)[] = []; const before: (Kept | null)[] = [];
  const lastChange = new Int32Array(N).fill(-99); const lastPage = new Int32Array(N).fill(-99);
  const bursts: number[][] = Array.from({ length: N }, () => []);

  /** Các ô động thoả which, nới thêm một ô mỗi phía */
  function motion(which: (c: number) => boolean): Uint8Array {
    const m = new Uint8Array(N);
    for (let c = 0; c < N; c++) {
      if (bursts[c].length < BURSTS || !which(c)) continue;
      const x = c % COLS; const y = Math.floor(c / COLS);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(ROWS - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(COLS - 1, x + 1); xx++) m[yy * COLS + xx] = 1;
    }
    return m;
  }
  const sizeOf = (m: Uint8Array) => m.reduce((s, v) => s + v, 0) / N;
  const centre = (m: Uint8Array) => { let n = 0; let all = 0; for (let c = 0; c < N; c++) { const x = c % COLS; const y = Math.floor(c / COLS); if (x >= COLS / 4 && x < COLS * 3 / 4 && y >= ROWS / 4 && y < ROWS * 3 / 4) { all++; n += m[c]; } } return n / all; };

  return {
    /** Quên khung trước (sau khi tạm dừng): khung kế tiếp phải đứng yên lại từ đầu. Các khung đã giữ vẫn nhớ. */
    rest() { prev = null; still = 0; waited = 0; },
    /** Lần so gần nhất bỏ một khung vì đã đủ PHOTO_MAX ảnh giống hình camera */
    limited: () => limited,
    /** Ảnh của lần keep/replace ở chỉ số này không lưu được: quên lần đó để slide đang chiếu được giữ lại ở lần so sau */
    undo(index: number) {
      if (kept[index]?.photo && !before[index]) photos--;
      kept[index] = before[index] ?? null;
    },
    push(px: Uint8Array): Verdict {
      const f = analyse(px); const last = prev; prev = f; tick++;
      for (let c = 0; c < N; c++) if (f.page[c]) lastPage[c] = tick;
      if (!last) return { do: 'skip' };
      const diff: number[] = [];
      for (let c = 0; c < N; c++) {
        while (bursts[c].length && tick - bursts[c][0] > MEMORY) bursts[c].shift();
        if (!changed(last, f, c)) continue;
        diff.push(c);
        // Đổi một lần rồi yên là chuyển slide
        if (tick - lastChange[c] <= GAP) bursts[c].push(tick);
        lastChange[c] = tick;
      }
      const live = motion(c => tick - lastChange[c] <= QUIET); const liveShare = sizeOf(live);
      const moved = diff.filter(c => !live[c]).length;
      if (moved > Math.max(1, N * (1 - liveShare)) * MOVING) { still = 0; return { do: 'skip' }; }
      if (++still < SETTLE || liveShare >= LIVE_MAX) return { do: 'skip' };
      still = 0;

      const offPage = (c: number) => tick - lastPage[c] > PAGE_AGE;
      const people = motion(c => offPage(c) && (f.plain >= PLAIN || bursts[c][bursts[c].length - 1] - bursts[c][0] >= HABIT));
      // Khung không có nền trang: tường phòng của một người có thể là màu nhiều nhất, nên tính mọi ô động
      const camera = centre(motion(f.plain < PLAIN ? () => true : offPage)) >= CAMERA;
      let odd = 0; for (let c = 0; c < N; c++) if (live[c] && !people[c]) odd++;
      const sure = odd < N * UNSURE;
      waited = sure ? 0 : waited + SETTLE;

      const skipFor = (k: Kept) => {
        const wide = (c: number) => !!(live[c] || k.mask[c]);
        let left = 0; for (let c = 0; c < N; c++) if (!wide(c)) left++;
        return left >= N * MIN_AREA ? wide : (c: number) => !!live[c];
      };
      const settled = (c: number) => tick - lastChange[c] >= SETTLE;
      let grown = -1; let soon = false;
      for (let i = kept.length - 1; i >= 0; i--) {
        const k = kept[i]; if (!k) continue;
        const r = relation(k.frame, f, skipFor(k), settled);
        if (r === 'same' || r === 'less') {
          limited = false;
          // Ô người bắt đầu động sau khi ảnh được giữ
          if (sure && r === 'same') for (let c = 0; c < N; c++) if (people[c]) k.mask[c] = 1;
          return { do: 'skip' };
        }
        if (r === 'more' && grown < 0) grown = i;
        if (r === 'soon') soon = true;
      }
      if (soon && grown < 0) return { do: 'skip' };
      if (!sure && kept.some(Boolean) && waited < WAIT) return { do: 'skip' };
      limited = false;
      if (sure && grown >= 0) {
        const k = kept[grown]!; before[grown] = k; const mask = people.slice(); for (let c = 0; c < N; c++) if (k.mask[c]) mask[c] = 1;
        kept[grown] = { frame: f, mask, photo: k.photo }; return { do: 'replace', index: grown };
      }
      // Khung trống (chưa có nội dung) thì không có gì để giữ
      if (!f.std.some((s, c) => s >= FLAT_STD && !live[c])) return { do: 'skip' };
      const photo = camera && f.plain < PLAIN;
      if (photo && photos >= PHOTO_MAX) { limited = true; return { do: 'skip' }; }
      if (photo) photos++;
      kept.push({ frame: f, mask: people, photo }); before.push(null); waited = 0;
      return { do: 'keep' };
    },
  };
}
