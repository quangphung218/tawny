/* ---------- Micro gửi im lặng trong lúc ghi (#67) ----------
   Quyền micro cấp nhầm tiến trình, giao diện âm thanh bị tắt tiếng, micro USB rớt mà không ngắt: track vẫn mở nhưng toàn số 0.
   Trước đây chỉ tự dừng sau silenceMin (15 phút) không có tiếng. Đo trong tick 1 giây của rec.timer, trên analyser chỉ nghe micro. */

export type MicWarn = '' | 'zero' | 'quiet';
/** Hai lần đo liên tiếp toàn mẫu 0, cách nhau ít nhất từng này ms, thì báo "im lặng tuyệt đối". Mỗi lần đo phủ MIC_WINDOW mẫu
    (~0,7 s), nên đó là ít nhất 1,3 giây âm thanh liên tục bằng 0 (Minuta: 1,5 s), thường là 1,7 giây.
    Lần đo chạy trong tick 1 giây của rec.timer, nhưng hai tick liên tiếp không cách nhau đúng 1000 ms: Chromium canh setInterval
    theo lịch gốc, tick trước trễ 150 ms thì tick sau chỉ cách 850 ms, và cả khi không trễ vẫn đo được 997–998 ms theo Date.now.
    Mốc 1000 ms làm cảnh báo lỡ tick thứ hai và hiện muộn thêm 1 giây (#137: 3,6 giây trên máy CI). Mốc 600 ms chịu được tick trễ
    tới 400 ms. Chậm nhất: 0,7 s cửa sổ còn tiếng cũ + 1 s lệch tick + 1 tick = 2,7 giây, trong tiêu chí 3 giây của #67. */
export const ZERO_MS = 600;
/** RMS dưới ngưỡng của ensureLiveMic (recording/devices.ts) liên tục từng này ms thì nhắc nhẹ */
export const QUIET_MS = 60_000;
export const QUIET_RMS = 0.0015;
/** Số mẫu analyser giữ (tối đa của Web Audio): khoảng 0,7 giây ở 48 kHz, nên đo mỗi giây gần như phủ hết tín hiệu,
    không chỉ một khung 40 ms rơi vào khoảng lặng giữa hai tiếng */
export const MIC_WINDOW = 32768;

/** Mốc bắt đầu chuỗi im (ms); null là đang có tiếng */
export interface MicSilence { zeroSince: number | null; quietSince: number | null; warn: MicWarn }
export const micSilenceStart = (): MicSilence => ({ zeroSince: null, quietSince: null, warn: '' });

/** Cập nhật theo một lần đo (peak, rms của khung mới nhất) lúc now; trả trạng thái cảnh báo mới. Có tiếng thì hết cảnh báo ngay. */
export function micSilenceStep(st: MicSilence, peak: number, rms: number, now: number): MicWarn {
  if (peak > 0) st.zeroSince = null; else if (st.zeroSince === null) st.zeroSince = now;
  if (rms >= QUIET_RMS) st.quietSince = null; else if (st.quietSince === null) st.quietSince = now;
  st.warn = st.zeroSince !== null && now - st.zeroSince >= ZERO_MS ? 'zero' : st.quietSince !== null && now - st.quietSince >= QUIET_MS ? 'quiet' : '';
  return st.warn;
}

/** Peak và RMS của khung hiện tại trong analyser (Float32, -1..1) */
export function frameLevel(an: { fftSize: number; getFloatTimeDomainData(b: Float32Array): void }) {
  const buf = new Float32Array(an.fftSize); an.getFloatTimeDomainData(buf);
  let peak = 0; let sum = 0;
  for (const v of buf) { const a = Math.abs(v); if (a > peak) peak = a; sum += v * v; }
  return { peak, rms: Math.sqrt(sum / buf.length) };
}
