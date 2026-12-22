/* ---------- Kênh người khác im lặng trong lúc ghi (#284, #285) ----------
   Đo trong tick 1 giây của rec.timer, trên analyser chỉ nghe âm thanh của máy. Loa tắt, app họp phát ra thiết bị khác, hay macOS
   gửi mẫu 0: file vẫn 2 kênh nhưng không có giọng người khác. Nhắc một lần mỗi bản ghi, có tiếng lại thì thôi nhắc. */

/** RMS dưới −60 dBFS coi là im lặng */
export const OTHER_RMS = 0.001;
/** Im lặng liên tục quá chừng này thì nhắc */
export const OTHER_QUIET_MS = 60_000;

/** quietMs: thời gian im liên tục đã cộng dồn; last: mốc lần đo trước, null là vừa bắt đầu hay vừa ghi tiếp sau khi tạm dừng */
export interface OtherSilence { quietMs: number; last: number | null; shown: boolean; warn: boolean }
export const otherSilenceStart = (): OtherSilence => ({ quietMs: 0, last: null, shown: false, warn: false });

/** Cập nhật theo một lần đo; trả true khi dòng nhắc phải hiện */
export function otherSilenceStep(st: OtherSilence, rms: number, now: number): boolean {
  if (rms >= OTHER_RMS) { st.quietMs = 0; st.warn = false; } else if (st.last !== null) st.quietMs += Math.max(0, now - st.last);
  st.last = now;
  if (!st.shown && st.quietMs > OTHER_QUIET_MS) { st.shown = true; st.warn = true; }
  return st.warn;
}
/** Tạm dừng hay ghi tiếp: quãng tạm dừng không được cộng */
export function otherSilencePause(st: OtherSilence) { st.last = null; }
/** Người dùng đóng dòng nhắc: không hiện lại trong bản ghi này */
export function otherSilenceClose(st: OtherSilence) { st.shown = true; st.warn = false; }
