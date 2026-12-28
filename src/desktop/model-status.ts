import { bridge, type DModelState, type WModelRow, type WModelsList } from '../platform/bridge';

/* =====================================================================
   TRẠNG THÁI MODEL TRÊN MÁY (#56), dùng chung cho mọi màn: bảng Model AI, thẻ Bắt đầu, công tắc Tách người nói, hàng chờ chép lời.
   Tiến trình chính giữ trạng thái thật; ở đây giữ bản mới nhất nhận qua list() và sự kiện tiến độ, rồi báo cho người đăng ký.
   Người đăng ký chỉ vá đúng phần tử của mình, không gọi render() (sự kiện tiến độ tới 4 lần mỗi giây: dựng lại màn làm mất chữ đang gõ).
   File nhẹ, không import màn hay transcript: first-run, live-tap, whisper đều import được.
   ===================================================================== */
export const models: { list: WModelsList | null; diarize: DModelState | null } = { list: null, diarize: null };
const subs = new Set<() => void>();
/** Đăng ký nghe thay đổi; trả hàm huỷ */
export function onModels(fn: () => void) { subs.add(fn); return () => subs.delete(fn); }
function fire() { for (const fn of [...subs]) { try { fn(); } catch { /* một người nghe lỗi không chặn người khác */ } } }

/* Tốc độ tải (#321): các mẫu (giờ, số byte) trong SPEED_MS gần nhất của model đang tải */
const SPEED_MS = 10_000;
let samples: { id: string; at: number; have: number }[] = [];
function sample(r: WModelRow) {
  const last = samples[samples.length - 1];
  if (r.state !== 'downloading' || (last && (last.id !== r.id || r.have < last.have))) { if (!last || last.id === r.id || r.state === 'downloading') samples = []; if (r.state !== 'downloading') return; }
  const at = Date.now();
  samples.push({ id: r.id, at, have: r.have });
  while (samples.length > 2 && at - samples[0].at > SPEED_MS) samples.shift();
}
/** Byte mỗi giây; 0 khi chưa đo đủ 2 giây */
export function bytesPerSecond(id: string) {
  const a = samples[0]; const b = samples[samples.length - 1];
  if (!a || a.id !== id || b.at - a.at < 2000) return 0;
  return ((b.have - a.have) / (b.at - a.at)) * 1000;
}

export function setList(l: WModelsList) { models.list = l; fire(); }
/** Một dòng đổi (sự kiện tiến độ). Dòng đang dùng thì whisper-server đã có model. */
export function setRow(row: WModelRow) {
  const l = models.list; if (!l) return;
  if (l.translate?.id === row.id) { l.translate = row; sample(row); fire(); return; }
  l.models = l.models.map(r => (r.id === row.id ? row : row.active ? { ...r, active: false } : r));
  if (row.active) l.ready = true;
  sample(row);
  fire();
}
export function setDiarize(st: DModelState) { models.diarize = st; fire(); }

let loading: Promise<WModelsList | null> | null = null;
let hooked = false;
/** Đọc danh sách model từ tiến trình chính (một lượt một lúc) và đăng ký nghe tiến độ. Bản web: null. */
export function refreshModels(): Promise<WModelsList | null> {
  const api = bridge()?.whisperModels; if (!api) return Promise.resolve(null);
  if (!hooked) {
    hooked = true;
    api.onProgress(row => setRow(row));
    const d = bridge()?.diarize?.models;
    if (d) { d.onProgress(st => setDiarize(st)); void d.state().then(setDiarize, () => {}); }
  }
  if (!loading) loading = api.list().then(l => { setList(l); return l; }, () => null).finally(() => { loading = null; });
  return loading;
}
/** Bản desktop có whisper-server đóng gói mà chưa có model nào. Chưa đọc danh sách thì đọc trước. */
export async function whisperModelMissing(): Promise<boolean> {
  const l = models.list || (await refreshModels());
  return !!l && !l.ready;
}
/** Như whisperModelMissing nhưng không chờ: chưa đọc được danh sách thì coi như có model (đường cũ) */
export const whisperModelMissingNow = () => !!models.list && !models.list.ready;
/** Model nên dùng (danh mục đánh dấu recommended) */
export const recommendedModel = () => models.list?.models.find(r => r.recommended) || null;
/** Model đang tải (để hộp thoại hàng chờ nói "đang tải" thay vì mời tải thêm) */
export const downloadingModel = () => models.list?.models.find(r => r.state === 'downloading') || null;
/** Lượt tải đã bắt đầu và sẽ tự xong khi có mạng (#321): đang tải, hay đang tự thử lại sau khi mất mạng */
export const comingModel = () => downloadingModel() || models.list?.models.find(r => r.error === 'network' || r.error === 'stalled') || null;
/** Cỡ của lượt tải: máy chủ chưa trả lời thì total = 0, dùng cỡ trong danh mục để mở lại app ở 42% không hiện 0% */
export const rowTotal = (r: WModelRow) => r.total || r.sizeMB * 1e6;
export const pct = (have: number, total: number) => (total ? Math.min(100, Math.floor((have / total) * 100)) : 0);
