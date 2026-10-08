import { isDesktop } from '../config/platform';
import { icon } from '../core/dom';
import { openModal } from '../overlays/modal';
import { mascot } from '../shell/widgets';
import { browserGuide } from './devices';

/* ---------- Các hộp lỗi micro ---------- */
export function micProblemModal(kind, noteId) {
  const desktop = isDesktop();
  const map = {
    unsupported: desktop ? ['Chưa ghi âm được', 'Thoát hẳn Cú Nốt (⌘Q) rồi mở lại. Nếu vẫn lỗi, hãy cài bản Cú Nốt mới nhất.'] : ['Trình duyệt chưa hỗ trợ ghi âm', 'Hãy mở bằng Chrome, Edge, Firefox hoặc Safari bản mới.'],
    denied: ['Mic đang bị chặn', desktop ? browserGuide() : browserGuide() + ' Nếu đang xem trong khung preview, hãy mở file index.html trực tiếp bằng Chrome.'],
    nomic: ['Không tìm thấy micro', 'Kiểm tra lại micro hoặc tai nghe đã cắm chưa, rồi thử lại.'],
    busy: ['Micro đang được app khác dùng', 'Đóng app đang giữ micro (Zoom, Teams…) hoặc chọn micro khác trong Cài đặt, rồi thử lại.'],
    insecure: desktop ? ['Chưa dùng được mic', 'Thoát hẳn Cú Nốt (⌘Q) rồi mở lại.'] : ['Trang này không được phép dùng mic', 'Trình duyệt chỉ cho ghi âm trên https hoặc file mở trực tiếp. Hãy mở index.html bằng Chrome.'],
  };
  const [title, text] = map[kind] || map.denied;
  openModal({ title, body: `<div class="od-row-top" style="--od-gap:16px">${mascot('sleep', 'mascot-sm')}<div class="od-stack" style="--od-gap:8px"><p>${text}</p><p class="small muted">Bạn vẫn có thể thử luồng với lời thoại mẫu. Chế độ này không tạo file ghi âm.</p></div></div>`,
    foot: `<button class="btn" data-action="rec-sample" data-note="${noteId}">${icon('play', 'icon icon-sm')}Dùng lời thoại mẫu</button>${kind === 'unsupported' || kind === 'insecure' ? '' : `<button class="btn btn-primary" data-action="rec-retry" data-note="${noteId}">${icon('refresh', 'icon icon-sm')}Thử lại</button>`}` });
}

/* ---------- Bước 1: giải thích trước khi trình duyệt hỏi quyền ---------- */
export function permExplainModal(noteId) {
  // Desktop: quyền micro do macOS hỏi và quản lý, file nằm trong dữ liệu của app
  const [where, off, next] = isDesktop()
    ? ['File chỉ lưu trên máy này.', 'Bạn tắt quyền lúc nào cũng được trong Cài đặt hệ thống › Quyền riêng tư và bảo mật › Micro.', 'Bước tiếp theo, macOS sẽ hỏi. Hãy chọn <strong>OK</strong>.']
    : ['File chỉ lưu trong trình duyệt trên máy này.', 'Bạn tắt quyền lúc nào cũng được trong cài đặt trình duyệt.', 'Bước tiếp theo, trình duyệt sẽ hỏi. Hãy chọn <strong>Cho phép</strong>.'];
  openModal({ title: 'Cho phép Cú Nốt dùng micro', body: `<div class="od-row-top" style="--od-gap:16px">${mascot('listening', 'mascot-sm')}<div class="od-stack" style="--od-gap:12px">
      <ul class="perm-list">
        <li>${icon('mic', 'icon icon-sm')}<span>Micro dùng để ghi cuộc họp thành file và tạo lời thoại.</span></li>
        <li>${icon('lock-open', 'icon icon-sm')}<span>${where}</span></li>
        <li>${icon('settings', 'icon icon-sm')}<span>${off}</span></li>
      </ul>
      <p class="small muted">${next}</p></div></div>`,
    foot: `<button class="btn" data-action="close-modal">Để sau</button><button class="btn btn-primary" data-action="perm-continue" data-note="${noteId}">${icon('mic', 'icon icon-sm')}Tiếp tục</button>` });
}
