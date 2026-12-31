/* =====================================================================
   CHỖ MẤT ÂM THANH TRONG FILE GHI (#404). Khi máy bận, Chromium bỏ vài khối âm thanh. MediaRecorder ghi mốc của từng gói theo đồng hồ, nên trình phát
   vẫn đúng giờ. decodeAudioData thì nối liền các mẫu và bỏ qua mốc: mọi câu sau chỗ mất bị sớm đi. Module này đọc mốc của các gói Opus trong
   file webm và trả chỗ phải chèn im lặng.
   Gói tới trễ không phải là mất: luồng âm thanh bị nghẽn rồi phát bù thì mốc của vài gói nhảy lên rồi các gói sau quay về đúng nhịp. Phần mất thật
   là phần lệch mà mọi gói về sau đều có. Thuần, không DOM.
   ===================================================================== */
/** at: giây trong âm thanh đã giải mã (chưa chèn gì); len: số giây bị mất ở đó */
export interface Gap { at: number; len: number }
/** Lệch ít hơn chừng này mili giây thì chưa chèn: mốc trong file làm tròn tới 1 ms và gói tới lệch vài mili giây */
const MIN_GAP_MS = 60;
/** Một chỗ mất dài hơn chừng này giây không phải do máy bận (máy ngủ giữa lúc ghi): không chèn, vì vài giờ im lặng tốn hàng GB bộ nhớ. Dùng chung cho
    lời thoại trực tiếp (recording/lost-sound.ts), nên mốc của hai đường vẫn khớp */
export const MAX_GAP_S = 600;

const EBML = 0x1a45dfa3, SEGMENT = 0x18538067, CLUSTER = 0x1f43b675, TRACKS = 0x1654ae6b, ENTRY = 0xae, INFO = 0x1549a966, GROUP = 0xa0;
const TIME = 0xe7, SCALE = 0x2ad7b1, SIMPLE = 0xa3, BLOCK = 0xa1, NUMBER = 0xd7, CODEC = 0x86;
const PARENTS = new Set([SEGMENT, CLUSTER, TRACKS, INFO, GROUP]);

/** Độ dài (ms) của một gói Opus, theo byte đầu (RFC 6716, mục 3.1) */
export function opusMs(toc: number, second = 0): number {
  const c = toc >> 3; const one = c < 12 ? [10, 20, 40, 60][c & 3] : c < 16 ? [10, 20][c & 1] : [2.5, 5, 10, 20][c & 3];
  const code = toc & 3; return one * (code === 0 ? 1 : code < 3 ? 2 : second & 63);
}

/** Các chỗ mất âm thanh. Không phải webm có tiếng Opus, hay file hỏng ở đầu: không có chỗ nào */
export function webmGaps(file: ArrayBuffer): Gap[] {
  const u = new Uint8Array(file); const v = new DataView(file); const packets: { t: number; ms: number }[] = [];
  let scale = 1e6, cluster = 0, track = 0;
  /** Số có độ dài thay đổi của EBML. keep: giữ bit đánh dấu độ dài (mã phần tử). size -1: chưa biết cỡ (file ghi theo luồng) */
  const vint = (o: number, keep: boolean): { size: number; value: number } | null => {
    const b = u[o]; if (!b) return null; const size = Math.clz32(b) - 23; if (o + size > u.length) return null;
    let value = keep ? b : b & ((1 << (8 - size)) - 1); let open = !keep && value === (1 << (8 - size)) - 1;
    for (let i = 1; i < size; i++) { value = value * 256 + u[o + i]; if (u[o + i] !== 255) open = false; }
    return { size, value: open ? -1 : value };
  };
  const uint = (from: number, to: number) => { let n = 0; for (let i = from; i < to; i++) n = n * 256 + u[i]; return n; };
  const text = (from: number, to: number) => String.fromCharCode(...u.subarray(from, to));
  const entry = (from: number, to: number) => {
    let number = 0, codec = '';
    for (let o = from; o < to;) { const id = vint(o, true), size = id && vint(o + id.size, false); if (!id || !size || size.value < 0) return; const d = o + id.size + size.size; if (id.value === NUMBER) number = uint(d, d + size.value); else if (id.value === CODEC) codec = text(d, d + size.value); o = d + size.value; }
    // decodeAudioData lấy track tiếng đầu tiên
    if (!track && codec.startsWith('A_')) track = codec === 'A_OPUS' ? number : -1;
  };
  if (vint(0, true)?.value !== EBML) return [];
  for (let o = 0; o < u.length;) {
    const id = vint(o, true), size = id && vint(o + id.size, false); if (!id || !size) break;
    const d = o + id.size + size.size; if (PARENTS.has(id.value)) { o = d; continue; }
    if (size.value < 0) break; const end = d + size.value; if (end > u.length) break;
    if (id.value === ENTRY) entry(d, end);
    else if (id.value === SCALE) scale = uint(d, end) || scale;
    else if (id.value === TIME) cluster = uint(d, end);
    else if (id.value === SIMPLE || id.value === BLOCK) {
      const n = vint(d, false); if (!n || track < 0) return [];
      // Nhiều gói trong một block (lacing): MediaRecorder không ghi kiểu này
      if (n.value === track) { const x = d + n.size; if (x + 4 > end || u[x + 2] & 0x06) return []; packets.push({ t: (cluster + v.getInt16(x)) * scale / 1e6, ms: opusMs(u[x + 3], u[x + 4]) }); }
    }
    o = end;
  }
  // Lệch của từng gói so với tổng độ dài các gói trước, rồi lấy mức nhỏ nhất từ gói đó về sau
  const off = new Float64Array(packets.length); const from = new Float64Array(packets.length); let sum = 0;
  packets.forEach((p, i) => { from[i] = sum; off[i] = p.t - sum; sum += p.ms; });
  for (let i = off.length - 2; i >= 0; i--) off[i] = Math.min(off[i], off[i + 1]);
  const out: Gap[] = []; let filled = 0;
  off.forEach((x, i) => { if (x - filled >= MIN_GAP_MS) { if (x - filled <= MAX_GAP_S * 1000) out.push({ at: from[i] / 1000, len: (x - filled) / 1000 }); filled = x; } });
  return out;
}
