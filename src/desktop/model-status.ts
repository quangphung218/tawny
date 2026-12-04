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

export function setList(l: WModelsList) { models.list = l; fire(); }
/** Một dòng đổi (sự kiện tiến độ). Dòng đang dùng thì whisper-server đã có model. */
export function setRow(row: WModelRow) {
  const l = models.list; if (!l) return;
  l.models = l.models.map(r => (r.id === row.id ? row : row.active ? { ...r, active: false } : r));
  if (row.active) l.ready = true;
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
export const pct = (have: number, total: number) => (total ? Math.min(100, Math.floor((have / total) * 100)) : 0);
