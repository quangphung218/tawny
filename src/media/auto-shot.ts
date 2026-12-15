import { recCfg } from '../config/recording';
import { $, esc, icon, setText } from '../core/dom';
import { fmtTimer } from '../core/format';
import { rec } from '../core/state';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import type { Note } from '../data/types';
import { windowHidden } from '../desktop/window-shown';
import { t } from '../i18n';
import { bridge } from '../platform/bridge';
import { readShot } from './ocr';
import { pickMeetingWindow } from './picker';
import { createSlideWatch, FRAME_H, FRAME_W, TICK_MS, toGray } from './slide-watch';
import { addShot, replaceShot } from './store';
import { refreshPreview } from './view';

/* ---------- Tự chụp cửa sổ họp khi slide đổi (#266) ----------
   Chỉ bản desktop, mặc định tắt. Người dùng chọn một cửa sổ cho mỗi bản ghi (media/picker.ts pickMeetingWindow), app mở một luồng
   getDisplayMedia chỉ hình của đúng cửa sổ đó ở tốc độ khung thấp. Mỗi giây vẽ khung thu nhỏ cho slide-watch.ts so; slide mới đứng yên
   thì lưu khung đủ cỡ. Luồng này tách khỏi luồng âm thanh: mở, đóng hay lỗi đều không đụng tới bản ghi.
   Cửa sổ đóng hay mất quyền: luồng kết thúc, tự chụp dừng, không chuyển sang nguồn khác. Cửa sổ thu nhỏ: không có khung mới, chờ. */

/** Giới hạn cho mỗi bản ghi */
export const AUTO_MAX_SHOTS = 100;
export const AUTO_MAX_BYTES = 80 * 1024 * 1024;
/** Slide được lưu sau khi đứng yên chừng này giây: lùi mốc về lúc slide hiện ra */
const SETTLED_S = 4;
/** Chừng này nhịp không có khung mới thì hỏi tiến trình chính xem cửa sổ còn thấy được không */
const QUIET_TICKS = 5;
/** Chừng này lần liền không lưu được ảnh thì dừng */
const MAX_FAILS = 3;

/** Hạn chờ khung hình đầu tiên: cửa sổ thu nhỏ ngay sau khi chọn thì không gửi khung nào, play() không bao giờ xong */
const OPEN_MS = 10_000;

/** limit: vẫn xem, nhưng đang bỏ qua hình camera vì đã đủ PHOTO_MAX ảnh loại đó */
type Status = 'off' | 'on' | 'limit' | 'hidden' | 'ended' | 'full' | 'fail';
/** Trí nhớ của một bản ghi: giữ qua các lần bật tắt để slide đã chụp không bị chụp lại. kept cùng thứ tự với slide-watch. */
interface Run { noteId: string; watch: ReturnType<typeof createSlideWatch>; kept: { id: string; size: number }[]; unread: string }
interface Live { run: Run; windowId: string; stream: MediaStream; video: HTMLVideoElement; timer: ReturnType<typeof setInterval>; busy: boolean; frames: number; quiet: number; fails: number }

let run: Run | null = null;
let live: Live | null = null;
let opening = false;
/** Đang mở luồng hình: gọi để đóng luồng và bỏ lần mở đó (dừng ghi) */
let cancelOpen: (() => void) | null = null;
let status: Status = 'off';

/** Bản web không có: trình duyệt cho chọn cả màn hình, app không giữ được lời hứa chỉ chụp một cửa sổ */
export const autoShotAvailable = () => !!bridge()?.capture?.arm;
export const autoShotOn = () => !!live;

const recordingNote = (noteId: string) => !!rec.active && rec.noteId === noteId;
/** Các ảnh tự chụp của bản ghi này còn trong ghi chú (người dùng có thể đã xoá bớt) */
function keptNow(r: Run) { const ids = new Set((noteById(r.noteId)?.shots || []).map((s: { id: string }) => s.id)); return r.kept.filter(k => ids.has(k.id)); }
const inNote = (r: Run, id: string) => keptNow(r).some(k => k.id === id);
const bytes = (list: { size: number }[]) => list.reduce((s, k) => s + k.size, 0);
const full = (r: Run) => { const k = keptNow(r); return k.length >= AUTO_MAX_SHOTS || bytes(k) >= AUTO_MAX_BYTES; };

/* ---------- Nút trên thanh ghi âm ---------- */
const countOf = (noteId: string) => (run && run.noteId === noteId ? keptNow(run).length : 0);
/** Biểu tượng theo trạng thái: ở dạng gọn chỉ còn biểu tượng và số, vẫn phải nhìn ra đang chụp, tạm nghỉ hay đã dừng */
const ICONS = { off: 'template', on: 'template', paused: 'pause', hidden: 'pause', limit: 'pause', stopped: 'x', ended: 'alert', full: 'alert', fail: 'alert' } as const;
/** Trạng thái nút. Ẩn khi tự chụp chưa bật ở Cài đặt và chưa dùng trong bản ghi này. text: trạng thái, label: kèm số ảnh. */
export function autoShotButton(noteId: string): { shown: boolean; on: boolean; text: string; label: string; icon: string; count: number | null } {
  const used = !!live || (!!run && run.noteId === noteId);
  const key: keyof typeof ICONS = live ? (rec.paused ? 'paused' : status === 'off' ? 'on' : status) : status === 'off' && used ? 'stopped' : status;
  const text = t(`media.auto.state.${key}`); const count = used ? countOf(noteId) : null;
  return { shown: autoShotAvailable() && (used || !!recCfg().autoShot), on: !!live, text, label: count === null ? text : t('media.auto.state.count', { state: text, count }), icon: ICONS[key], count };
}
/** Nút trên thanh ghi âm trong ghi chú (screens/editor.ts) và thanh nổi ở màn khác (shell/index.ts) */
export function autoShotButtonHtml(noteId: string): string {
  const s = autoShotButton(noteId);
  return `<button class="btn btn-sm btn-ghost rec-auto" data-action="media-auto" data-note="${esc(noteId)}" aria-pressed="${esc(s.on)}" aria-label="${esc(s.label)}" title="${esc(s.label)}" ${s.shown ? '' : 'hidden'}><span class="rec-auto-ic" data-icon="${esc(s.icon)}">${icon(s.icon, 'icon icon-sm')}</span><span class="rec-auto-text">${esc(s.text)}</span><span class="rec-auto-n">${s.count ?? ''}</span></button>`;
}
/** Cập nhật nút tại chỗ, không vẽ lại màn. Không có vùng aria-live: trình đọc màn hình đọc được khi tới nút, không đọc ở mỗi ảnh. */
function paint() {
  const b = $('[data-action="media-auto"].rec-auto'); if (!b || !b.dataset.note) return;
  const s = autoShotButton(b.dataset.note); b.hidden = !s.shown;
  if (b.getAttribute('aria-pressed') !== String(s.on)) b.setAttribute('aria-pressed', String(s.on));
  if (b.title !== s.label) { b.title = s.label; b.setAttribute('aria-label', s.label); }
  const el = b.querySelector('.rec-auto-text'); if (el && el.textContent !== s.text) setText(el, s.text);
  const num = b.querySelector('.rec-auto-n'); if (num && num.textContent !== String(s.count ?? '')) setText(num, String(s.count ?? ''));
  const ic = b.querySelector('.rec-auto-ic') as HTMLElement | null; if (ic && ic.dataset.icon !== s.icon) { ic.dataset.icon = s.icon; ic.innerHTML = icon(s.icon, 'icon icon-sm'); }
}
function setStatus(s: Status) { status = s; paint(); }

/* ---------- Bật, tắt ---------- */
export async function toggleAutoShot(noteId: string) {
  // Bấm nhầm ở thanh nổi thì phải biết là vừa tắt
  if (live) { stopAutoShot('off'); toast(t('media.auto.off'), 'info', 4000); return; }
  await startAutoShot(noteId);
}
async function startAutoShot(noteId: string) {
  if (live || opening || !autoShotAvailable() || !recordingNote(noteId)) return;
  if (run && run.noteId === noteId && full(run)) { setStatus('full'); toast(t('media.auto.full'), 'info', 5000); return; }
  opening = true;
  let stream: MediaStream | null = null; let cancelled = false; let late: ReturnType<typeof setTimeout> | undefined;
  const close = () => { stream?.getTracks().forEach(tr => tr.stop()); };
  const stopped = new Promise<never>((_, reject) => { cancelOpen = () => { cancelled = true; close(); reject(new Error('stopped')); }; });
  stopped.catch(() => {});
  try {
    const windowId = await pickMeetingWindow();
    if (!windowId || cancelled || !recordingNote(noteId)) return;
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { max: 2 }, width: { max: 2560 }, height: { max: 2560 }, cursor: 'never' } as MediaTrackConstraints, audio: false,
    });
    // Đã dừng ghi trong lúc chờ luồng (kể cả khi cùng ghi chú đó đang được ghi lại)
    if (cancelled) return;
    const track = stream.getVideoTracks()[0];
    // Tiến trình chính chỉ trả đúng cửa sổ đã chọn; nền tảng trả cả màn hình thì không chụp
    if (!track || (track.getSettings() as { displaySurface?: string }).displaySurface === 'monitor') throw new Error('surface');
    const video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = stream;
    await Promise.race([video.play(), stopped, new Promise((_, reject) => { late = setTimeout(() => reject(new Error('no frame')), OPEN_MS); })]);
    if (track.readyState === 'ended') throw new Error('ended');
    if (!run || run.noteId !== noteId) run = { noteId, watch: createSlideWatch(), kept: [], unread: '' };
    run.watch.rest();
    const cur: Live = { run, windowId, stream, video, timer: setInterval(() => { void tick(cur); }, TICK_MS), busy: false, frames: 0, quiet: 0, fails: 0 };
    live = cur; stream = null;
    track.addEventListener('ended', () => { if (live === cur) stopAutoShot('ended'); });
    setStatus('on');
  } catch { if (!cancelled) toast(t('media.auto.fail'), 'error', 5000); }
  finally {
    opening = false; cancelOpen = null; clearTimeout(late); close();
    // getDisplayMedia lỗi trước khi tới tiến trình chính thì cửa sổ vẫn còn được dành: bỏ, để lần chụp tay sau không lấy nhầm cửa sổ này
    void bridge()?.capture?.arm?.(null).catch(() => {});
  }
}
function stopAutoShot(why: Status) {
  const cur = live; if (!cur) return;
  live = null; clearInterval(cur.timer);
  cur.stream.getTracks().forEach(tr => tr.stop()); cur.video.srcObject = null;
  readPending(cur.run);
  setStatus(why);
  if (why === 'ended' || why === 'full' || why === 'fail') toast(t(`media.auto.${why}`), why === 'full' ? 'info' : 'error', 6000);
}
/** Bản ghi thật vừa bắt đầu (recording/capture.ts). Bật ở Cài đặt thì hỏi cửa sổ; app đang ẩn hay đang mở hộp khác thì để người dùng
    tự bấm nút trên thanh ghi âm. */
export function autoShotRecStarted(noteId: string) {
  if (!recCfg().autoShot || windowHidden() || $('#modal-root')?.firstElementChild) return;
  void startAutoShot(noteId);
}
/** Bản ghi dừng: dừng chụp ngay, quên các slide đã thấy */
export function autoShotRecStopped() { cancelOpen?.(); stopAutoShot('off'); run = null; status = 'off'; }

/* ---------- Mỗi nhịp ---------- */
async function tick(s: Live) {
  if (live !== s) return;
  if (!recordingNote(s.run.noteId)) { autoShotRecStopped(); return; }
  if (rec.paused) { s.run.watch.rest(); paint(); return; }
  if (s.busy) return;
  s.busy = true;
  try {
    if (!(await visible(s))) { s.run.watch.rest(); return; }
    // Trong lúc hỏi tiến trình chính có thể đã tắt, tạm dừng hay dừng ghi
    if (live !== s || rec.paused) return;
    const verdict = s.run.watch.push(toGray(draw(s.video, FRAME_W, FRAME_H).getImageData(0, 0, FRAME_W, FRAME_H).data));
    setStatus(s.run.watch.limited() ? 'limit' : 'on');
    if (verdict.do !== 'skip') await store(s, verdict.do === 'replace' ? verdict.index : -1);
  } catch { if (live === s) stopAutoShot('fail'); }
  finally { s.busy = false; if (live === s) paint(); }
}
/** Còn khung hình để so. Không có khung mới là slide đứng yên hoặc cửa sổ đã thu nhỏ: hỏi tiến trình chính để biết. */
async function visible(s: Live): Promise<boolean> {
  const frames = s.video.getVideoPlaybackQuality?.().totalVideoFrames ?? s.frames + 1;
  if (frames !== s.frames) { s.frames = frames; s.quiet = 0; if (status === 'hidden') setStatus('on'); return s.video.videoWidth > 0; }
  if (++s.quiet % QUIET_TICKS === 0) {
    const seen = await bridge()?.capture?.visible?.(s.windowId).catch(() => true);
    if (live === s && seen === false) setStatus('hidden'); else if (live === s && status === 'hidden') setStatus('on');
  }
  return status !== 'hidden';
}
let canvas: HTMLCanvasElement | null = null;
function draw(v: HTMLVideoElement, w: number, h: number): CanvasRenderingContext2D {
  canvas ||= document.createElement('canvas');
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'medium'; g.drawImage(v, 0, 0, w, h);
  return g;
}
/** Lưu khung đang hiện. index ≥ 0: thay ảnh đã giữ của slide đó. Khung được vẽ ngay khi gọi, cùng khung vừa so. */
async function store(s: Live, index: number) {
  const { run: r } = s; const at = Math.max(0, Math.round(rec.seconds) - SETTLED_S);
  const c = document.createElement('canvas'); c.width = s.video.videoWidth; c.height = s.video.videoHeight;
  c.getContext('2d')!.drawImage(s.video, 0, 0);
  // slide-watch đã nhớ slide này: giữ chỗ để hai danh sách cùng thứ tự kể cả khi không lưu
  const slot = index < 0 ? r.kept.push({ id: '', size: 0 }) - 1 : index; const old = r.kept[slot];
  try { if (await saveFrame(s, c, slot, old, at, index < 0)) s.fails = 0; else if (!old.id || inNote(r, old.id)) r.watch.undo(slot); }
  catch { r.watch.undo(slot); if (++s.fails >= MAX_FAILS && live === s) stopAutoShot('fail'); }
}
/** Trả false khi khung không được lưu. Lỗi nén hay lỗi kho thì ném. */
async function saveFrame(s: Live, c: HTMLCanvasElement, slot: number, old: { id: string; size: number }, at: number, isNew: boolean): Promise<boolean> {
  const { run: r } = s;
  const blob = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', 0.9));
  if (!blob) throw new Error('frame');
  if (live !== s) return false;
  const have = keptNow(r);
  if (bytes(have) - (have.includes(old) ? old.size : 0) + blob.size > AUTO_MAX_BYTES) { stopAutoShot('full'); return false; }
  const caption = (time: number) => t('media.shot.caption', { time: fmtTimer(time) });
  // Người dùng đã xoá ảnh của slide này (id không còn trong ghi chú): replaceShot trả null, không lưu lại
  const id = isNew ? await addShot(r.noteId, blob, at, caption(at), true) : await replaceShot(r.noteId, old.id, blob, caption);
  if (!id) return false;
  r.kept[slot] = { id, size: blob.size };
  // Slide trước đã xong: đọc chữ của nó. Slide đang chiếu còn có thể hiện thêm dòng, đọc khi sang slide khác hay khi dừng
  if (r.unread && r.unread !== old.id) readPending(r);
  r.unread = id;
  // Đã tắt hay dừng ghi trong lúc lưu: không còn lần nào khác đọc chữ của ảnh này
  if (live !== s) readPending(r);
  const n = noteById(r.noteId); if (n) refreshPreview(n as Note);
  if (live === s && full(r)) stopAutoShot('full');
  return true;
}
function readPending(r: Run) { if (r.unread) void readShot(r.unread); r.unread = ''; }
