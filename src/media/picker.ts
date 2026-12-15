import { esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { closeModal, openModal } from '../overlays/modal';
import { bridge, type CaptureSource } from '../platform/bridge';

/* ---------- Hộp chọn màn hình hay cửa sổ cho Chụp/Quay màn hình trên desktop (#125) ----------
   Tiến trình chính (electron/capture-source.ts) liệt kê nguồn kèm ảnh thu nhỏ. Chọn một nguồn thì gửi id về rồi mới gọi
   getDisplayMedia (electron/main.ts trả đúng nguồn đó). Esc, nút Huỷ, bấm ra ngoài: không chụp gì, không báo lỗi.
   Nguồn đã chọn được tiến trình chính nhớ trong bản ghi này (phím ⌘⌥⇧S cũng chụp nguồn đó) và được chọn sẵn ở lần mở sau. */

/** Thời gian chờ hộp chọn được vẽ lại (đã đóng) trước khi chụp */
const HIDE_MS = 150;

/** Nội dung hộp chọn: màn hình trước, cửa sổ sau; nguồn đã chọn trong bản ghi này có aria-pressed=true */
export function pickerBody(sources: CaptureSource[], chosen: string | null): string {
  const card = (s: CaptureSource) => `<button type="button" class="cap-src" data-cap-src="${esc(s.id)}" aria-pressed="${s.id === chosen}">
    <img src="${esc(s.thumb)}" alt="">
    <span class="cap-src-name">${esc(s.name || (s.kind === 'screen' ? t('media.pick.screen') : t('media.pick.window')))}</span></button>`;
  const group = (kind: CaptureSource['kind'], label: string) => {
    const list = sources.filter(s => s.kind === kind);
    return list.length ? `<h3 class="cap-group small muted">${label}</h3><div class="cap-grid">${list.map(card).join('')}</div>` : '';
  };
  return group('screen', t('media.pick.screens')) + group('window', t('media.pick.windows'));
}

/** Bản desktop: mở hộp chọn, trả true khi người dùng đã chọn (getDisplayMedia kế tiếp dùng nguồn đó), false khi huỷ hay lỗi.
    Bản web: true ngay, trình duyệt tự hỏi chọn màn hình, cửa sổ hay tab. */
export async function pickCaptureSource(): Promise<boolean> {
  const api = bridge()?.capture; if (!api) return true;
  return !!(await openPicker({ title: t('media.pick.title'), intro: `<p class="small muted">${t('media.pick.hint')}</p>`, choose: id => api.choose(id) }));
}
/** Tự chụp slide (#266): chỉ chọn được cửa sổ của app khác (đồng hồ ghi trong cửa sổ Tawny đổi mỗi giây), kèm lời nhắc báo mọi người. Trả id cửa sổ, null khi huỷ hay lỗi.
    getDisplayMedia kế tiếp lấy đúng cửa sổ đó. */
export async function pickMeetingWindow(): Promise<string | null> {
  const api = bridge()?.capture; if (!api?.arm) return null;
  return openPicker({
    title: t('media.auto.pickTitle'), kind: 'window', choose: id => api.arm!(id),
    intro: `<p class="small muted">${t('media.auto.pickHint')}</p><p class="small detect-consent">${icon('info', 'icon icon-sm')}<span>${t('media.auto.consent')}</span></p>`,
  });
}
interface PickerOptions { title: string; intro: string; kind?: CaptureSource['kind']; choose(id: string): Promise<boolean> }
async function openPicker(o: PickerOptions): Promise<string | null> {
  let list;
  try { list = await bridge()!.capture!.sources(); } catch { list = { ok: false as const, error: 'capture' as const }; }
  if (list.ok === false) { toast(list.error === 'permission' ? t('media.shot.permission') : t('media.shot.fail'), 'error', 5000); return null; }
  const sources = o.kind ? list.sources.filter(s => s.kind === o.kind && !s.own) : list.sources; const { chosen } = list;
  if (!sources.length) { toast(t('media.auto.noWindow'), 'error', 5000); return null; }
  return new Promise<string | null>(resolve => {
    let done = false; let picked = false;
    const finish = (v: string | null) => { if (done) return; done = true; resolve(v); };
    openModal({
      title: o.title, size: 'modal-lg',
      body: o.intro + pickerBody(sources, chosen),
      foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button>`,
      onOpen(root) {
        // Nguồn đã chọn lần trước được focus sẵn: Enter là chụp lại đúng nguồn đó
        (root.querySelector<HTMLElement>('.cap-src[aria-pressed="true"]') || root.querySelector<HTMLElement>('.cap-src'))?.focus();
        root.querySelectorAll<HTMLButtonElement>('.cap-src').forEach(b => {
          b.onclick = async () => {
            if (done) return;
            let ok = false;
            // Báo trạng thái ghi trước (syncTray chỉ gửi mỗi giây): tiến trình chính quên nguồn đã chọn khi trạng thái ghi đổi,
            // nên cạnh "bắt đầu ghi" phải tới trước lựa chọn, không thì vừa chọn đã bị xoá. Cùng một đường IPC nên đến đúng thứ tự.
            // Nạp động: desktop/menubar kéo theo recording/capture, nạp tĩnh từ media/ tạo vòng import
            try { (await import('../desktop/menubar')).syncTray(); ok = await o.choose(b.dataset.capSrc!); } catch { ok = false; }
            if (done) return;
            if (!ok) { toast(t('media.shot.fail'), 'error', 3500); finish(null); closeModal(true); return; }
            picked = true; closeModal(true);
            // Chờ hộp chọn biến khỏi màn hình rồi mới chụp, để ảnh màn hình không dính hộp chọn
            setTimeout(() => finish(b.dataset.capSrc!), HIDE_MS);
          };
        });
      },
      onClose: () => { if (!picked) finish(null); },
    });
  });
}
