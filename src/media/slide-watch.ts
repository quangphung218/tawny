/* ---------- So khung hình cho tự chụp slide (#266) ----------
   Hàm thuần: nhận khung xám FRAME_W×FRAME_H mỗi nhịp, trả việc cần làm với khung đó. Không đụng DOM, media hay ghi chú.

   Mỗi nhịp:
   1. Chia khung thành lưới ô. Ô "đổi" khi độ lệch điểm ảnh trung bình so với nhịp trước vượt CELL_DIFF.
   2. Ô đổi dồn dập (khung mặt người, video, phụ đề) là ô động. Ô động và các ô sát nó không được tính khi so.
   3. Ô động chiếm từ LIVE_MAX khung thì không có slide để chụp (Gallery view, video toàn khung): bỏ qua.
   4. Phần còn lại đứng yên đủ SETTLE nhịp thì so với mọi khung đã giữ:
      - giống, hay chỉ bớt nội dung (quay lại slide đã chụp, kể cả lúc nó chưa hiện hết dòng): bỏ qua;
      - chỉ thêm nội dung (slide hiện từng dòng): thay ảnh đã giữ, vì ảnh mới có đủ mọi thứ của ảnh cũ;
      - khác: giữ ảnh mới. */

export const FRAME_W = 320;
export const FRAME_H = 180;
export const TICK_MS = 1000;
const CELL = 10;
const COLS = FRAME_W / CELL;
const ROWS = FRAME_H / CELL;
const N = COLS * ROWS;
const PX = CELL * CELL;

/** Độ lệch trung bình (0..255) để coi một ô là đã đổi */
const CELL_DIFF = 10;
/** Độ lệch chuẩn dưới mức này thì ô phẳng: không có chữ hay hình */
const FLAT_STD = 4;
/** Hai mức xám cách nhau dưới mức này là cùng một nền */
const SAME_LEVEL = 10;
/** Ô cùng hoạ tiết chỉ khác độ đậm (dòng cũ mờ đi khi dòng mới hiện, hình nén nét dần) thì không tính là đổi */
const SAME_PATTERN = 0.9;
/** Số nhịp đứng yên trước khi so */
const SETTLE = 4;
/** Ô đổi từ chừng này phần khung (ngoài ô động) thì khung chưa đứng yên. Con trỏ chuột chỉ chạm vài ô. */
const MOVING = 0.012;
/** Phần khung đổi để coi là slide khác, và để coi là slide vừa hiện thêm dòng */
const NEW_SLIDE = 0.03;
const ADDED = 0.006;
/** Dòng ngắn hơn ADDED: từ chừng này ô, chỉ thêm, và các ô đó đã yên SETTLE nhịp (con trỏ đang chạy thì không) */
const SHORT_LINE = 2;
/** Ô lạc loại (con trỏ, viền) được phép có trong một lần chỉ thêm hay chỉ bớt */
const STRAY = 0.2;
/** Ô động: trong MEMORY nhịp có ít nhất BURSTS lần đổi lại khi lần đổi trước chưa quá GAP nhịp. Yên QUIET nhịp thì thôi tính là đang
    động, nhưng còn bị loại khỏi phép so tới khi yên RECENT nhịp. */
const BURSTS = 3;
const GAP = 4;
const MEMORY = 120;
const QUIET = 8;
const RECENT = 20;
/** Ô động chiếm từ chừng này phần khung thì khung không có slide */
const LIVE_MAX = 0.3;
/** Còn ít hơn chừng này phần khung để so thì chỉ bỏ các ô đang động, không bỏ các ô từng động */
const MIN_AREA = 0.4;
/** Khung không có màu nền nào chiếm tới PLAIN số điểm ảnh, và gần đây có vùng động: hình camera (người nói toàn khung). Mỗi bản ghi chỉ giữ
    chừng này ảnh loại đó. Slide nền ảnh hay nền chuyển màu nằm cạnh khung mặt người cũng rơi vào giới hạn này. */
export const PHOTO_MAX = 5;
const PLAIN = 0.38;
const PHOTO_LIVE = 0.08;

interface Frame { px: Uint8Array; mean: Float32Array; std: Float32Array; bg: number; plain: number }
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
    eachPx(c, i => { const v = px[i]; sum += v; sq += v * v; });
    mean[c] = sum / PX; std[c] = Math.sqrt(Math.max(0, sq / PX - mean[c] * mean[c]));
  }
  let top = 0; for (let i = 1; i < levels.length; i++) if (levels[i] > levels[top]) top = i;
  return { px, mean, std, bg: top * 4 + 2, plain: ((levels[top - 1] || 0) + levels[top] + (levels[top + 1] || 0)) / px.length };
}
function eachPx(c: number, fn: (i: number) => void) {
  const x0 = (c % COLS) * CELL; const y0 = Math.floor(c / COLS) * CELL;
  for (let y = y0; y < y0 + CELL; y++) for (let x = x0, i = y * FRAME_W + x0; x < x0 + CELL; x++, i++) fn(i);
}
function changed(a: Frame, b: Frame, c: number): boolean {
  let d = 0; eachPx(c, i => { d += Math.abs(a.px[i] - b.px[i]); });
  return d / PX > CELL_DIFF;
}
/** Hai ô có hoạ tiết và cùng hoạ tiết đó (hệ số tương quan) */
function samePattern(a: Frame, b: Frame, c: number): boolean {
  if (a.std[c] < FLAT_STD || b.std[c] < FLAT_STD) return false;
  let s = 0; eachPx(c, i => { s += (a.px[i] - a.mean[c]) * (b.px[i] - b.mean[c]); });
  return s / PX / (a.std[c] * b.std[c]) > SAME_PATTERN;
}

/** soon: vừa thêm một dòng ngắn, phải chờ các ô đó yên mới biết là chữ hay con trỏ */
type Relation = 'same' | 'less' | 'more' | 'other' | 'soon';
/** Khung b so với khung đã giữ a, bỏ qua các ô trong mask. settled: ô đã yên đủ SETTLE nhịp. */
function relation(a: Frame, b: Frame, mask: (c: number) => boolean, settled: (c: number) => boolean): Relation {
  let area = 0; let added = 0; let moving = false; let removed = 0; let edited = 0;
  for (let c = 0; c < N; c++) {
    if (mask(c)) continue;
    area++;
    if (!changed(a, b, c) || samePattern(a, b, c)) continue;
    if (!settled(c)) moving = true;
    const flatA = a.std[c] < FLAT_STD; const flatB = b.std[c] < FLAT_STD;
    if (flatA && !flatB) added++;
    else if (!flatA && flatB) removed++;
    else if (flatA && Math.abs(a.mean[c] - a.bg) < SAME_LEVEL) added++;
    else if (flatA && Math.abs(b.mean[c] - b.bg) < SAME_LEVEL) removed++;
    else edited++;
  }
  const total = added + removed + edited;
  if (Math.abs(a.bg - b.bg) >= SAME_LEVEL && total >= area * NEW_SLIDE) return 'other';
  if (total < area * ADDED) return total < SHORT_LINE || added < total ? 'same' : moving ? 'soon' : 'more';
  if (removed + edited <= total * STRAY && removed + edited < area * ADDED) return 'more';
  if (added + edited <= total * STRAY && added + edited < area * ADDED) return 'less';
  return total < area * NEW_SLIDE ? 'same' : 'other';
}

/** Một lượt theo dõi. push() nhận khung mới nhất và trả việc cần làm. keep và replace đã được ghi nhớ khi push() trả về. */
export function createSlideWatch() {
  let prev: Frame | null = null; let still = 0; let tick = 0; let photos = 0; let fresh = true; let judged = 0;
  /** null: lần giữ đó đã bị undo(). before: bản ngay trước lần giữ hay thay gần nhất của cùng chỉ số. */
  const kept: (Kept | null)[] = []; const before: (Kept | null)[] = [];
  const lastChange = new Int32Array(N).fill(-99);
  const bursts: number[][] = Array.from({ length: N }, () => []);

  /** Các ô động có lần đổi gần nhất trong within nhịp, nới thêm một ô mỗi phía */
  function liveMask(within: number): Uint8Array {
    const m = new Uint8Array(N);
    for (let c = 0; c < N; c++) {
      if (bursts[c].length < BURSTS || tick - lastChange[c] > within) continue;
      const x = c % COLS; const y = Math.floor(c / COLS);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(ROWS - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(COLS - 1, x + 1); xx++) m[yy * COLS + xx] = 1;
    }
    return m;
  }
  const sizeOf = (m: Uint8Array) => m.reduce((s, v) => s + v, 0) / N;

  return {
    /** Quên khung trước (sau khi tạm dừng): khung kế tiếp phải đứng yên lại từ đầu. Các khung đã giữ vẫn nhớ. */
    rest() { prev = null; still = 0; fresh = true; },
    /** Ảnh của lần keep/replace ở chỉ số này không lưu được: quên lần đó để slide đang chiếu được giữ lại ở lần so sau */
    undo(index: number) {
      if (kept[index]?.photo && !before[index]) photos--;
      kept[index] = before[index] ?? null; fresh = true;
    },
    push(px: Uint8Array): Verdict {
      const f = analyse(px); const last = prev; prev = f; tick++;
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
      const live = liveMask(QUIET); const liveShare = sizeOf(live);
      const moved = diff.filter(c => !live[c]).length;
      // Đổi ít (gõ từng chữ) không làm khung thành chưa yên, nhưng phải so lại
      if (moved) fresh = true;
      if (moved > Math.max(1, N * (1 - liveShare)) * MOVING) { still = 0; return { do: 'skip' }; }
      still++;
      // Lướt nhanh qua nhiều slide làm cả vùng slide bị coi là động. Vùng đó yên lại thì so lại với đủ các ô.
      const was = liveMask(RECENT); const wasShare = sizeOf(was);
      if (wasShare < judged - ADDED) fresh = true;
      if (still < SETTLE || liveShare >= LIVE_MAX || !fresh) return { do: 'skip' };
      fresh = false; still = 0; judged = wasShare;

      const maskFor = (k: Kept) => {
        const wide = (c: number) => !!(was[c] || live[c] || k.mask[c]);
        let left = 0; for (let c = 0; c < N; c++) if (!wide(c)) left++;
        return left >= N * MIN_AREA ? wide : (c: number) => !!live[c];
      };
      const settled = (c: number) => tick - lastChange[c] >= SETTLE;
      let grown = -1; let soon = false;
      for (let i = kept.length - 1; i >= 0; i--) {
        const k = kept[i]; if (!k) continue;
        const r = relation(k.frame, f, maskFor(k), settled);
        if (r === 'same' || r === 'less') return { do: 'skip' };
        if (r === 'more' && grown < 0) grown = i;
        if (r === 'soon') soon = true;
      }
      if (grown >= 0) { const k = kept[grown]!; before[grown] = k; kept[grown] = { frame: f, mask: was, photo: k.photo }; return { do: 'replace', index: grown }; }
      if (soon) { fresh = true; return { do: 'skip' }; }
      // Khung trống (chưa có nội dung) thì không có gì để giữ
      if (!f.std.some((s, c) => s >= FLAT_STD && !live[c])) return { do: 'skip' };
      const photo = f.plain < PLAIN && sizeOf(liveMask(MEMORY)) >= PHOTO_LIVE;
      if (photo && ++photos > PHOTO_MAX) return { do: 'skip' };
      kept.push({ frame: f, mask: was, photo }); before.push(null);
      return { do: 'keep' };
    },
  };
}
