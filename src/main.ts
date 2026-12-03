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
// Vòng focus, ô đang lỗi và control đang khoá, ngoài prototype. Nạp sau cùng.
import './styles/states.css';

import { isDesktop } from './config/platform';
import { state } from './core/state';
import { initTheme } from './core/theme';
import { recoverAfterBoot } from './desktop/crash';
import { initMenubar } from './desktop/menubar';
import { initShortcut } from './desktop/shortcut';
import { PEOPLE } from './data/sample';
import { announceStoreIssue } from './data/save';
import { installEvents } from './events';
import './core/select';
import './overlays/fields';
import { listMics, perm } from './recording/devices';
import { purgeOldAudio } from './recording/files';
import { render } from './router';
import { initLocale } from './core/locale';

/* ---------- Khởi động: đúng thứ tự của script prototype ---------- */
initTheme();
PEOPLE.spk2 = { name: 'Người nói 2', short: 'N2', color: '#E9EFF9', role: '' };
PEOPLE.spk3 = { name: 'Người nói 3', short: 'N3', color: '#F8E6EF', role: '' };
installEvents();
initLocale();

/* ---------- BOOT ---------- */
// Nâng cấp dữ liệu cũ (nhóm cấu hình, autoV2…) đã chạy trong load(), xem data/migrate.ts.
if (!location.hash) location.replace('#/home');
if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) listMics().then(() => { perm.known = new Set(perm.devices.map(d => d.deviceId)); });
render();
announceStoreIssue();
// Icon menubar (bản desktop): trạng thái ghi, Bắt đầu/Dừng ghi
if (isDesktop()) { initMenubar(); initShortcut(); }
purgeOldAudio();
// Hỏi khôi phục bản ghi dở; trang nạp lại sau crash (bản desktop) thì báo thêm một dòng (desktop/crash.ts)
setTimeout(() => { void recoverAfterBoot(!!state.settings.onboarded); }, 400);
