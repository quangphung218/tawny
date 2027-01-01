// Font tự đóng gói, thay cho Google Fonts của prototype.
import '@fontsource/baloo-2/500.css';
import '@fontsource/baloo-2/600.css';
import '@fontsource/baloo-2/700.css';
import '@fontsource/quicksand/400.css';
import '@fontsource/quicksand/500.css';
import '@fontsource/quicksand/600.css';
import '@fontsource/quicksand/700.css';

// CSS của prototype, đúng thứ tự gốc trong docs/spec/index.html.
import './styles/layout.css';
import './styles/tokens.css';
import './styles/components.css';
import './styles/screens.css';
import './styles/overrides.css';
// Chuyển động khi thêm/xoá dòng lúc vẽ lại từng phần, ngoài prototype.
import './styles/motion.css';
// Thẻ Bắt đầu và dải dữ liệu mẫu cho người mới, ngoài prototype.
import './styles/first-run.css';
// Thư mục người dùng tự quản ở thanh bên (ô sửa tại chỗ) và menu sổ cạnh nút …, ngoài prototype.
import './styles/folders.css';
import './styles/menu.css';
// Vùng thả file ghi âm (#75), ngoài prototype.
import './styles/drop.css';
import './styles/toast-place.css';
// Vòng focus, ô đang lỗi và control đang khoá, ngoài prototype. Nạp sau cùng.
import './styles/states.css';
// Sửa bố cục và a11y theo QA (#68, #69, #74): cấp tiêu đề, chồng avatar, tab một dòng, chân thanh bên, kết quả tìm. Nạp sau states.css.
import './styles/qa-fixes.css';
// #185: hệ thiết kế dịu (ba cấp nút, trạng thái chấm + chữ, năm cỡ chữ, một sticker mỗi màn). Nạp sau cùng; chỉ áp khi <html data-ds="calm">.
import './styles/system.css';
// #188 Trang chủ và #190 màn chào: CSS riêng của từng màn, dùng token của system.css. Nạp sau system.css.
import './styles/screen-home.css';
import './styles/screen-onboarding.css';
// #187: màn đang ghi (thanh ghi âm, hộp kiểm tra trước khi ghi). Nạp sau system.css.
import './styles/screen-recording.css';
// #189: thanh bên 3 mục + Cài đặt; Model AI, Mẫu ghi chú trong Cài đặt; bộ lọc Có ghi âm. Nạp sau system.css.
import './styles/screen-settings.css';
import './styles/screen-note.css';
import './styles/screen-person.css';
// #211: giấy ghi chú (Cài đặt › Chung › Giấy ghi chú), nạp sau screen-note.css
import './styles/note-paper.css';
import './styles/send.css'; // #350: vùng sáng khi gửi biên bản, bảng Chọn phần đưa vào
import './styles/trash.css';
// #329: màn đang ghi (câu lớn, hàng chấm, dải biểu tượng). voice.css dùng chung với cửa sổ nổi. Nạp sau cùng.
import './styles/voice.css';
import './styles/screen-recording-live.css';
import './styles/screen-strip.css'; // #351: dải cuộc họp, tờ biên bản và lời thoại của ghi chú đã xong
import './styles/screen-decision.css'; // #394: câu gốc của quyết định, màn khi chưa có AI

import { isDesktop } from './config/platform';
import { state } from './core/state';
import { initTheme } from './core/theme';
import { recoverAfterBoot } from './desktop/crash';
import { initAppMenu } from './desktop/app-menu';
import { initMenubar } from './desktop/menubar';
import { initDetect } from './detect';
import { initNotify } from './desktop/notify';
import { initShortcut } from './desktop/shortcut';
import { initUpdates } from './desktop/updates';
import { initKeyNotice } from './desktop/key-notice';
import { initWindowShown } from './desktop/window-shown';
import { initDownloads } from './recording/disk-warn';
import { initTranscriptQueue } from './transcript/queue';
import { initNoteTranslate } from './transcript/translate-note';
import { PEOPLE } from './data/sample';
import { announceStoreIssue } from './data/save';
import { scrubStorage } from './data/compact';
import { hadRescue } from './data/store';
import { installEvents } from './events';
import './core/select';
import './overlays/fields';
import { initToastPlace } from './overlays/toast-place';
import { listMics, perm } from './recording/devices';
import { installDrop } from './recording/drop';
import { initInbox } from './recording/inbox';
import { initSends } from './export/send-to';
import { onSaved } from './data/save';
import { scheduleMdSync } from './export/md-folder';
import { purgeOldAudio } from './recording/files';
import { initTrash } from './events/trash';
import { render } from './router';
import { initLocale } from './core/locale';
import { onLocaleChange, t } from './i18n';

/* ---------- Khởi động: đúng thứ tự của script prototype ---------- */
initTheme();
/* Tên mặc định của người nói 2, 3 theo ngôn ngữ giao diện; đổi ngôn ngữ thì đặt lại trước khi vẽ lại (đăng ký trước initLocale) */
function setSpeakers() {
  PEOPLE.spk2 = { name: t('common.speakerN', { n: 2 }), short: t('common.speakerShort', { n: 2 }), color: '#E9EFF9', role: '' };
  PEOPLE.spk3 = { name: t('common.speakerN', { n: 3 }), short: t('common.speakerShort', { n: 3 }), color: '#F8E6EF', role: '' };
}
setSpeakers();
onLocaleChange(setSpeakers);
installEvents();
initToastPlace();
initLocale();

/* ---------- BOOT ---------- */
// Nâng cấp dữ liệu cũ (nhóm cấu hình, autoV2…) đã chạy trong load(), xem data/migrate.ts.
if (!location.hash) location.replace('#/home');
// mediaDevices chỉ có trong secure context (https, localhost): kiểu DOM coi như luôn có
if (typeof navigator.mediaDevices?.enumerateDevices === 'function') listMics().then(() => { perm.known = new Set(perm.devices.map(d => d.deviceId)); });
render();
announceStoreIssue();
// Lần viết lại Local Storage trước bị ngắt (#136): viết lại một lần để xoá file rescue sau khi kho đã ghi lại
if (hadRescue()) void scrubStorage();
// Icon menubar (bản desktop): trạng thái ghi, Bắt đầu/Dừng ghi
if (isDesktop()) { initMenubar(); initDetect(); initShortcut(); initUpdates(); initKeyNotice(); initAppMenu(); initNotify(); initDownloads(); initTranscriptQueue(); initNoteTranslate(); }
// Kéo thả file ghi âm vào cửa sổ; bản desktop nhận thêm file mở từ Finder/Dock (#75)
installDrop();
// Thư mục nhập tự động (#157, bản desktop)
initInbox();
// Nơi gửi biên bản: Slack, Notion (#155, bản desktop)
initSends();
// Bản Markdown trong thư mục (#165): đồng bộ sau mỗi lần lưu, và một lần lúc mở app
onSaved(() => scheduleMdSync());
scheduleMdSync();
// Cửa sổ ẩn thì dừng chuyển động lặp mãi (#70)
initWindowShown();
purgeOldAudio();
initTrash();
// Hỏi khôi phục bản ghi dở; trang nạp lại sau crash (bản desktop) thì báo thêm một dòng (desktop/crash.ts)
setTimeout(() => { void recoverAfterBoot(!!state.settings.onboarded); }, 400);
