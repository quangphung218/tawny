import { t } from '../i18n';

/** Phần Chi tiết thu gọn trong hộp lỗi (#191): chi tiết kỹ thuật (địa chỉ, cổng, lệnh) đứng sau câu cho người dùng.
    Mặc định đóng; style ở styles/states.css (.err-details). */
export function detailsHtml(inner: string) { return `<details class="err-details"><summary>${t('common.details')}</summary>${inner}</details>`; }
