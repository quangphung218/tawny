import { state } from '../core/state';
import { save } from '../data/save';
import type { MeetChoice } from '../data/types';
import { defaultDetect } from './defaults';

/* ---------- Tự phát hiện cuộc họp: cấu hình ---------- */
export function detectCfg() { const s = state.settings; if (!s.detect) { s.detect = defaultDetect(); save(); } return s.detect; }

/** App họp luôn có trong Cài đặt; app khác (Webex, FaceTime, trình duyệt) chỉ hiện khi đã có lựa chọn riêng */
export const MEET_APPS = ['Google Meet', 'Zoom', 'Microsoft Teams', 'Slack'];
/** Khoá lựa chọn của cuộc họp trong lịch */
export const CALENDAR_CHOICE = 'calendar';
/** Tên trình duyệt electron/meeting-detect.ts gửi. Tawny không biết tab nào dùng micro nên không coi trình duyệt là một app họp. */
export const BROWSERS = new Set(['Google Chrome', 'Microsoft Edge', 'Safari', 'Arc', 'Firefox', 'Brave']);

/** Lựa chọn cho một app họp hoặc CALENDAR_CHOICE. "Luôn ghi" không có tác dụng với trình duyệt: không chắc đó là cuộc họp. */
export function meetChoice(key: string): MeetChoice {
  const c = detectCfg().choices?.[key];
  return c === 'never' || (c === 'always' && !BROWSERS.has(key)) ? c : 'ask';
}
/** Hỏi là mặc định nên không lưu */
export function setMeetChoice(key: string, c: string) {
  const d = detectCfg(); const all = { ...(d.choices || {}) };
  if (c === 'always' || c === 'never') all[key] = c; else delete all[key];
  d.choices = all; save();
}
/** source: tên main báo; name: tên hiện cho người dùng (khác source khi lịch cho biết trình duyệt đang mở Google Meet).
    Lựa chọn của app họp đứng trước; đã chọn Không ghi với trình duyệt thì vẫn giữ cho tới khi app họp có lựa chọn riêng. */
export function appChoice(source: string, name = source): MeetChoice {
  const c = meetChoice(name);
  return c === 'ask' && name !== source ? meetChoice(source) : c;
}
