import { fmtBytes } from '../core/format';
import { t } from '../i18n';
import type { WModelRow } from '../platform/bridge';
import { bytesPerSecond } from './model-status';

/* Chữ về lượt tải model chép lời, dùng chung cho ghi chú đang chờ, màn chào, Trang chủ và bảng Model AI (#321). */
export function sizeText(bytes: number) { return bytes >= 1e9 ? fmtBytes(bytes) : `${Math.round(bytes / 1e6)} MB`; }

const ERR = { checksum: 'aiScreen.wm.errChecksum', http: 'aiScreen.wm.errHttp', disk: 'aiScreen.wm.errDisk', write: 'aiScreen.wm.errWrite', stalled: 'aiScreen.wm.errStalled' } as const;
/** Vì sao lượt tải dừng (DownloadErrorKind ở electron/whisper-models.ts) */
export function modelErrText(error: string) { return t(ERR[error as keyof typeof ERR] || 'aiScreen.wm.errNet'); }

/** "phần nghe tiếng Việt": tên model theo ngôn ngữ cuộc họp. Model giống nhau cho mọi ngôn ngữ. */
export function modelPart(lang: string) { return t(lang === 'vi' ? 'firstRun.model.partVi' : lang === 'en' ? 'firstRun.model.partEn' : lang === 'ja' ? 'firstRun.model.partJa' : 'firstRun.model.partAuto'); }

/** "Khoảng 2 phút nữa." Chưa đủ số đo thì rỗng. */
export function eta(r: WModelRow) {
  const speed = bytesPerSecond(r.id); if (!speed || !r.total) return '';
  const s = (r.total - r.have) / speed;
  return s < 60 ? t('editor.wait.etaShort') : t('editor.wait.eta', { min: Math.round(s / 60) });
}
