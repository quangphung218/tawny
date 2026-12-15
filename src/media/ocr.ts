import { state } from '../core/state';
import { MediaDB } from '../data/media-db';
import { save } from '../data/save';
import type { Note } from '../data/types';
import { bridge } from '../platform/bridge';

/* ---------- Đọc chữ trong ảnh chụp màn hình (#265) ----------
   Bản macOS đọc chữ trên máy (electron/ocr.ts) ngay sau khi lưu ảnh; ảnh cũ chưa đọc thì đọc khi tóm tắt hay hỏi đáp cần.
   Chữ nằm trong chính mục ảnh (n.shots[i].text): xoá ảnh hay ghi chú là xoá chữ, nhân bản ghi chú thì chữ đi theo.
   Đọc lần lượt từng ảnh. Ảnh hay helper lỗi thì bỏ qua: không có chữ ảnh, mọi việc khác chạy như cũ. */

/** Chữ lưu tối đa cho mỗi ảnh (ký tự) */
export const SHOT_TEXT_MAX = 2000;
/** Tóm tắt và hỏi đáp chờ đọc ảnh tối đa chừng này rồi chạy tiếp với các ảnh đã đọc xong */
export const SHOT_WAIT_MS = 20000;
/** Số ảnh lỗi liên tiếp thì nghỉ PAUSE_MS rồi thử lại, kể cả các ảnh đã lỗi (helper hỏng: không để mỗi lần tóm tắt lại chờ; máy tải
    nặng làm quá giờ: lát sau đọc được) */
const MAX_FAILS = 3;
export const OCR_PAUSE_MS = 5 * 60_000;

let off = false;
let fails = 0;
let pausedUntil = 0;
const failed = new Set<string>();
const jobs = new Map<string, Promise<void>>();
let tail: Promise<void> = Promise.resolve();

/** Cắt chữ còn tối đa max ký tự, ở cuối dòng hay giữa hai từ: không cắt đôi một con số */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const at = Math.max(text.lastIndexOf('\n', max), text.lastIndexOf(' ', max));
  return at > 0 ? text.slice(0, at).trimEnd() : '';
}

/** Máy không đọc được chữ, hay đang nghỉ sau nhiều ảnh lỗi */
function stopped() {
  if (pausedUntil && Date.now() >= pausedUntil) { pausedUntil = 0; failed.clear(); }
  return off || pausedUntil > 0;
}

const shotsOf = (id: string) => state.notes.flatMap(n => (n.shots || []).filter(s => s.id === id));

async function readOne(id: string) {
  const read = bridge()?.ocr;
  // Ảnh đã bị xoá trong lúc xếp hàng thì không đọc
  if (stopped() || !read || !shotsOf(id).length) return;
  try {
    const rec = await MediaDB.get(id);
    if (!rec?.blob) { failed.add(id); return; }
    const r = await read(new Uint8Array(await rec.blob.arrayBuffer()));
    if (r.ok === false) {
      if (r.kind === 'unsupported') off = true; else throw new Error('ocr');
      return;
    }
    fails = 0;
    // Tìm lại sau khi đọc: ảnh có thể vừa bị xoá, hay ghi chú vừa được nhân bản
    const shots = shotsOf(id); if (!shots.length) return;
    const text = cutText(r.text.normalize('NFC').trim(), SHOT_TEXT_MAX);
    for (const s of shots) s.text = text;
    save();
  } catch { failed.add(id); if (++fails >= MAX_FAILS) { fails = 0; pausedUntil = Date.now() + OCR_PAUSE_MS; } }
}

/** Đọc chữ của ảnh id ở nền, sau các ảnh đang chờ. Gọi lại khi ảnh đang chờ thì dùng chung lần đọc đó. */
export function readShot(id: string): Promise<void> {
  const cur = jobs.get(id); if (cur) return cur;
  const job = tail.then(() => readOne(id)).finally(() => { jobs.delete(id); });
  jobs.set(id, job); tail = job;
  return job;
}

/** Đọc nốt các ảnh của n chưa có chữ. null: không còn ảnh nào cần đọc, hoặc máy này không đọc được chữ trong ảnh.
    Promise xong khi đọc hết, quá SHOT_WAIT_MS hay signal huỷ; không bao giờ lỗi. Ảnh chưa kịp đọc vẫn được đọc tiếp ở nền. */
export function shotsReady(n: Pick<Note, 'shots'>, signal?: AbortSignal): Promise<void> | null {
  if (stopped() || signal?.aborted || !bridge()?.ocr) return null;
  const ids = (n.shots || []).filter(s => s.kind !== 'video' && s.text === undefined && !failed.has(s.id)).map(s => s.id);
  if (!ids.length) return null;
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, SHOT_WAIT_MS);
    signal?.addEventListener('abort', done);
    void Promise.all(ids.map(readShot)).then(done);
  });
}

/** Cho unit test: quên ảnh lỗi, trạng thái helper và hàng đợi */
export function resetShotOcr() { off = false; fails = 0; pausedUntil = 0; failed.clear(); jobs.clear(); tail = Promise.resolve(); }
