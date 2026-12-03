import { llmLabel, sttLabel } from '../ai/providers';
import { cal, type CalState } from '../calendar/sync';
import { aiCfg } from '../config/ai';
import { dropRemoteModels, REMOTE_HOST_LABEL } from '../config/defaults';
import { detectCfg } from '../config/detect';
import { acceleratorKeys, DEFAULT_SHORTCUT } from '../config/shortcut';
import { shortcutCfg, shortcutUi } from '../desktop/shortcut';
import { isDesktop } from '../config/platform';
import { isCloud, privCfg } from '../config/privacy';
import { recCfg } from '../config/recording';
import { $, $$, esc, icon, IS_MAC, MOD_LABEL } from '../core/dom';
import { fmtBytes } from '../core/format';
import { state, ui } from '../core/state';
import { resolvedTheme } from '../core/theme';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { keysInKeychain } from '../platform/secrets';
import { DETECT_APPS, detectDismissed, meet, syncMeetingWatch } from '../detect';
import { bridge, type CuNotBridge, type MeetingWatchStatus } from '../platform/bridge';
import { render, route } from '../router';
import { openModal } from '../overlays/modal';
import { QUALITY } from '../recording/capture';
import { browserGuide, getMic, listMics, micErrKind, micOptions, micPermState, perm, permBadge } from '../recording/devices';
import { SYSAUDIO_PERM_GUIDE } from '../recording/sysaudio';
import { packState, PACK_TEXT } from '../transcript/pack';
import { getLocale, LANGUAGE_NAMES, LOCALES, t } from '../i18n';

/* =====================================================================
   SETTINGS
   ===================================================================== */
export function renderSettings() {
  const s = state.settings;
  const sw = (key, label, hint, checked) => `<label class="switch"><input type="checkbox" data-action="setting-toggle" data-key="${key}" ${checked ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>${label}</strong><span>${hint}</span></span></label>`;
  const row = (title, hint, control) => `<div class="settings-row"><div class="od-field"><strong>${title}</strong><span>${hint}</span></div><div class="od-fixed">${control}</div></div>`;
  const rc = recCfg();
  const nav = [['account', 'Tài khoản'], ['appearance', 'Giao diện'], ['mic', 'Micro và ghi âm'], ['detect', 'Tự phát hiện'], ['transcript', 'Lời thoại'], ['privacy', 'Quyền riêng tư'], ['calendar', 'Lịch'], ['notes', 'Ghi chú'], ['shortcuts', 'Phím tắt'], ['data', 'Dữ liệu'], ['advanced', 'Nâng cao']];
  const advChanged = !rc.noise || !rc.echo || !rc.agc || !rc.precheck || !rc.countdown || rc.silenceMin !== 15 || rc.maxMin !== 180 || !rc.diarize || privCfg().cloudSpeech !== 'ask';
  const advOpen = ui.advOpen === undefined ? advChanged : ui.advOpen;
  const sel = (id, key, label, opts, cur) => `<label class="sr-only" for="${id}">${label}</label><select class="input select-inline" id="${id}" data-action="setting-select" data-key="${key}">${opts.map(([v, t]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  syncMeetingWatch();
  const d = detectCfg();
  return `<section class="screen" aria-labelledby="settings-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">Tuỳ chỉnh</span><h1 id="settings-title">Cài đặt</h1></div></div>
    <div class="settings-layout">
      <nav class="settings-nav" aria-label="Mục cài đặt">${nav.map(([id, l]) => `<a class="nav-item" href="#/settings#${id}" data-action="settings-jump" data-target="${id}">${l}</a>`).join('')}</nav>
      <div class="od-stack" style="--od-gap:24px">
        <section class="card settings-section" id="s-account"><h2>${icon('user')}Tài khoản</h2>
          <form class="od-stack" data-form="account" novalidate style="--od-gap:12px"><div class="field" data-field="name"><label for="acc-name">Tên hiển thị<span class="req" aria-hidden="true">*</span></label><input class="input" id="acc-name" name="name" value="${esc(s.name)}" required><span class="error">${icon('alert', 'icon icon-sm')}<span>Bạn chưa nhập tên.</span></span></div><div><button class="btn btn-sm btn-primary" type="submit">${icon('check', 'icon icon-sm')}Lưu tên</button></div></form>
        </section>
        <section class="card settings-section" id="s-appearance"><h2>${icon(resolvedTheme() === 'dark' ? 'moon' : 'sun')}Giao diện</h2>
          ${row(t('settings.uiLang.title'), t('settings.uiLang.hint'), sel('ui-lang-select', 'uiLang', t('settings.uiLang.title'), LOCALES.map(l => [l, LANGUAGE_NAMES[l]]), getLocale()))}
          ${row('Chế độ màu', 'Sáng, tối hoặc theo máy', `<label class="sr-only" for="theme-select">Chế độ màu</label><select class="input select-inline" id="theme-select" data-action="setting-select" data-key="theme"><option value="system" ${s.theme === 'system' ? 'selected' : ''}>Theo hệ thống</option><option value="light" ${s.theme === 'light' ? 'selected' : ''}>Sáng</option><option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Tối</option></select>`)}
        </section>
        <section class="card settings-section" id="s-mic"><h2>${icon('mic')}Micro và ghi âm</h2>
          ${row('Micro', 'Dùng cho mọi lần ghi', `<label class="sr-only" for="mic-select">Micro</label><select class="input select-inline mic-select" id="mic-select" data-action="setting-select" data-key="recording.micId">${micOptions(rc.micId)}</select>`)}
          ${row('Kiểm tra micro', 'Nói thử để xem mức âm', `<span class="od-row" style="--od-gap:12px"><span class="mic-meter" id="mic-meter" aria-hidden="true" data-keep><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><button class="btn btn-sm" data-action="mic-test" aria-pressed="false" data-keep>${icon('mic', 'icon icon-sm')}Thử mic</button></span>`)}
          ${row('Nguồn thu', isDesktop() ? 'Thêm tiếng từ app họp' : 'Thêm âm thanh tab cho họp online', sel('source-select', 'recording.source', 'Nguồn thu', [['mic', 'Chỉ micro'], ['mic-tab', isDesktop() ? 'Micro và âm thanh của máy' : 'Micro và âm thanh tab']], rc.source))}
          ${row('Chất lượng', QUALITY[rc.quality].hint, sel('quality-select', 'recording.quality', 'Chất lượng', Object.entries(QUALITY).map(([k, q]) => [k, q.label]), rc.quality))}
        </section>
        <section class="card settings-section" id="s-detect"><h2>${icon('sparkles')}Tự phát hiện</h2>
          <div class="settings-row">${sw('detect.calendar', 'Cuộc họp trong lịch', 'Nhắc kèm nút Ghi âm trước giờ họp', d.calendar)}</div>
          ${row('Nhắc trước', 'Tính theo giờ trong lịch', sel('lead-select', 'detect.lead', 'Nhắc trước giờ họp', [[1, '1 phút'], [5, '5 phút'], [15, '15 phút']], d.lead))}
          <div class="settings-row">${sw('detect.apps', 'App họp dùng micro', isDesktop() ? 'Zoom, Meet, Teams, Slack, Webex, FaceTime' + MEET_STATUS[meet.status] : 'Zoom, Meet, Teams · đang mô phỏng', d.apps)}</div>
          ${isDesktop() ? `<div class="settings-row">${sw('detect.popup', 'Popup nổi khi vào họp', 'Hiện ở góc màn hình khi bạn đang ở app khác', d.popup !== false)}</div>` : ''}
          ${isDesktop() ? '' : row('Chạy thử', 'Giả lập một app họp vừa bật micro', `<span class="od-cluster" style="--od-gap:8px"><label class="sr-only" for="detect-app">App họp để chạy thử</label><select class="input select-inline" id="detect-app">${DETECT_APPS.map(a => `<option>${a}</option>`).join('')}</select><button class="btn btn-sm" data-action="detect-sim">Chạy thử</button></span>`)}
          ${detectDismissed().ids.length ? row('Đã bỏ qua hôm nay', `${detectDismissed().ids.length} cuộc họp trong lịch`, `<button class="btn btn-sm btn-ghost" data-action="detect-undismiss">Nhắc lại</button>`) : ''}
          ${d.muted.length ? row('Không hỏi với', esc(d.muted.join(', ')), `<button class="btn btn-sm btn-ghost" data-action="detect-unmute">Hỏi lại</button>`) : ''}
          <div class="settings-row">${sw('detect.micSwitch', 'Tự đổi sang micro mới cắm', 'Tai nghe, micro USB · hoàn tác được', d.micSwitch)}</div>
        </section>
        <section class="card settings-section" id="s-transcript"><h2>${icon('notes')}Lời thoại</h2>
          ${row('Ngôn ngữ cuộc họp', 'Ngôn ngữ chính khi họp', `<label class="sr-only" for="lang-select">Ngôn ngữ</label><select class="input select-inline" id="lang-select" data-action="setting-select" data-key="language"><option value="vi" ${s.language === 'vi' ? 'selected' : ''}>Tiếng Việt</option><option value="en" ${s.language === 'en' ? 'selected' : ''}>English</option><option value="auto" ${s.language === 'auto' ? 'selected' : ''}>Tự nhận diện</option></select>`)}
          ${row('Model nhận dạng', esc(sttLabel()), `<a class="btn btn-sm" href="#/ai">${icon('sparkles', 'icon icon-sm')}Model AI</a>`)}
          ${isDesktop() ? `<div class="settings-row">${sw('recording.diarizeLocal', 'Tách người nói', 'Chạy trên máy sau khi ghi, tốn thêm vài phút với cuộc họp dài', rc.diarizeLocal)}</div>` : ''}
        </section>
        <section class="card settings-section" id="s-privacy"><h2>${icon('lock-open')}Quyền riêng tư</h2>
          <div class="settings-row">${sw('privacy.localOnly', 'Chỉ trên máy', 'Khoá model gửi dữ liệu ra ngoài', privCfg().localOnly)}</div>
          <div class="settings-row">${sw('recording.consentAsk', 'Nhắc báo người dự họp', 'Hỏi trước mỗi lần ghi', rc.consentAsk)}</div>
          <div class="settings-row settings-block"><div class="field od-fill"><label for="consent-text">Câu thông báo</label><textarea class="input" id="consent-text" rows="3">${esc(rc.consentText)}</textarea><div class="settings-block-foot"><span class="hint">Sao chép vào khung chat cuộc họp, hoặc đọc to trước khi ghi.</span><div class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="consent-save">${icon('check', 'icon icon-sm')}Lưu</button><button class="btn btn-sm" data-action="consent-copy">${icon('copy', 'icon icon-sm')}Sao chép</button><button class="btn btn-sm btn-ghost" data-action="consent-reset">${icon('refresh', 'icon icon-sm')}Câu gốc</button></div></div></div></div>
          ${row('Tự xoá file ghi âm', 'Lời thoại và ghi chú vẫn giữ', sel('keep-select', 'recording.keepDays', 'Tự xoá file ghi âm', [[0, 'Không bao giờ'], [7, 'Sau 7 ngày'], [30, 'Sau 30 ngày'], [90, 'Sau 90 ngày']], rc.keepDays))}
          <p class="small muted privacy-note">${icon('info', 'icon icon-sm')}<span>File ghi âm và ghi chú luôn nằm trên máy này.${isDesktop() ? '' : ' Âm thanh chỉ đi qua máy chủ Google khi bạn cho phép nhận dạng qua Google.'} Lời thoại và ghi chú chỉ gửi tới model bạn chọn trong Model AI.</span></p>
          ${policyHtml()}
        </section>
        <section class="card settings-section" id="s-calendar"><h2>${icon('calendar')}Lịch</h2>
          ${isDesktop() ? macCalendarHtml(sw, !!s.calendars.macos) : `<div class="settings-row">${sw('calendars.google', 'Google Calendar', 'Tự tạo ghi chú theo lịch · mô phỏng', s.calendars.google)}</div>
          <div class="settings-row">${sw('calendars.outlook', 'Outlook', 'Microsoft 365 và Exchange · mô phỏng', s.calendars.outlook)}</div>`}
        </section>
        <section class="card settings-section" id="s-notes"><h2>${icon('notes')}Ghi chú</h2>
          ${row('Mẫu mặc định', 'Cho ghi chú mới', `<label class="sr-only" for="tpl-select">Mẫu</label><select class="input select-inline" id="tpl-select" data-action="setting-select" data-key="defaultTemplate">${state.templates.map(t => `<option value="${t.id}" ${t.id === s.defaultTemplate ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`)}
          ${row('Model tóm tắt', esc(llmLabel()), `<a class="btn btn-sm" href="#/ai">${icon('sparkles', 'icon icon-sm')}Model AI</a>`)}
          <div class="settings-row">${sw('autoEnhance', 'Tự xử lý sau khi ghi', 'Tạo lời thoại, tóm tắt, bỏ qua màn Xem lại', s.autoEnhance)}</div>
        </section>
        <section class="card settings-section" id="s-shortcuts"><h2>${icon('keyboard')}Phím tắt</h2>${isDesktop() ? globalShortcutHtml(row) : ''}${shortcutsHtml()}</section>
        <section class="card settings-section" id="s-data"><h2>${icon('download')}Dữ liệu</h2>
          ${row('Sao lưu', 'Ghi chú, thư mục, nhãn, mẫu và cài đặt trong một file. Không gồm file ghi âm và API key', `<button class="btn btn-sm" data-action="backup">${icon('download', 'icon icon-sm')}Sao lưu</button>`)}
          ${row('Khôi phục', 'Thay dữ liệu hiện có bằng một bản sao lưu', `<button class="btn btn-sm" data-action="restore">${icon('upload', 'icon icon-sm')}Khôi phục…</button>`)}
          ${row('Xuất toàn bộ ghi chú', 'Một file Markdown để đọc, không khôi phục được', `<button class="btn btn-sm" data-action="export-all">${icon('download', 'icon icon-sm')}Xuất Markdown</button>`)}
          ${row('File ghi âm', `${state.notes.filter(n => n.audio).length} file · ${fmtBytes(state.notes.reduce((t, n) => t + (n.audio ? n.audio.size : 0), 0))} ${isDesktop() ? 'trên máy này' : 'trong trình duyệt'}`,`<span class="od-row" style="--od-gap:8px"><a class="btn btn-sm" href="#/recordings">${icon('mic', 'icon icon-sm')}Xem</a><button class="btn btn-sm btn-ghost" data-action="clear-audio-all" ${state.notes.some(n => n.audio) ? '' : 'aria-disabled="true"'}>${icon('trash', 'icon icon-sm')}Xoá hết</button></span>`)}
          ${isDesktop()
    ? row('Xoá toàn bộ dữ liệu', 'Ghi chú, lời thoại, file ghi âm và cài đặt trên máy này', `<button class="btn btn-sm btn-danger" data-action="wipe-all">${icon('trash', 'icon icon-sm')}Xoá toàn bộ</button>`)
    : row('Đặt lại dữ liệu demo', 'Quay về dữ liệu mẫu', `<button class="btn btn-sm btn-danger" data-action="reset-data">${icon('trash', 'icon icon-sm')}Đặt lại</button>`)}
        </section>
        <details class="policy adv" id="s-advanced" ${advOpen ? 'open' : ''}><summary><span class="od-field od-fill"><strong>Nâng cao</strong><span>Quyền của app, xử lý âm thanh, hành vi ghi, nhận dạng, bộ nhớ${advChanged ? ' · có mục đã chỉnh' : ''}</span></span>${icon('chevron', 'icon policy-chev')}</summary>
        <div class="adv-body">
        <section class="card settings-section" id="s-perms"><h2>${icon('lock-open')}Quyền của app</h2><p class="small muted adv-why">${isDesktop() ? 'Chỉ cần xem khi mic hoặc âm thanh của máy không chạy.' : 'Chỉ cần xem khi mic hoặc chia sẻ tab không chạy.'}</p>
          <p class="small muted perm-env"><strong>Đang chạy:</strong> ${runEnv()[0]}. ${runEnv()[1]}</p>
          ${row('Micro', 'Để ghi âm cuộc họp', `<span class="od-row" style="--od-gap:8px"><span id="perm-status" data-keep>${permBadge(perm.state)}</span><button class="btn btn-sm btn-primary" id="perm-ask" data-action="perm-ask" hidden data-keep>${icon('mic', 'icon icon-sm')}Cho phép</button><button class="btn btn-icon btn-sm btn-ghost" data-action="perm-refresh" aria-label="Kiểm tra lại quyền">${icon('refresh', 'icon icon-sm')}</button></span>`)}
          <div class="perm-help" id="perm-help" hidden data-keep>${icon('info', 'icon icon-sm')}<span class="small"><strong>Cách mở lại quyền.</strong> <span data-guide></span></span></div>
          ${isDesktop() ? sysAudioRowHtml(row) : row('Chia sẻ tab và âm thanh', 'Thu tiếng từ Meet, Zoom bản web', `<span id="cap-tab" data-keep></span>`)}
          ${row('Giữ màn hình sáng', 'Không tắt màn hình khi họp lâu', `<span id="cap-wake" data-keep></span>`)}
          ${row('Giữ dữ liệu lâu dài', 'Không tự xoá file khi máy đầy', `<span class="od-row" style="--od-gap:8px"><span id="cap-persist" data-keep></span><button class="btn btn-sm" id="persist-ask" data-action="persist-ask" hidden data-keep>Bật</button></span>`)}
          <p class="small muted privacy-note">${icon('info', 'icon icon-sm')}<span>${isDesktop() ? 'macOS hỏi quyền micro một lần. Đổi lại ở Cài đặt hệ thống › Quyền riêng tư và bảo mật.' : 'Khi đóng gói thành app desktop, macOS và Windows sẽ hỏi thêm quyền micro của hệ điều hành một lần.'}</span></p>
        </section>
        <section class="card settings-section" id="s-audio"><h2>${icon('volume')}Xử lý âm thanh</h2>
          <div class="settings-row">${sw('recording.noise', 'Lọc tiếng ồn', 'Giảm tiếng quạt, gõ phím', rc.noise)}</div>
          <div class="settings-row">${sw('recording.echo', 'Khử tiếng vọng', 'Cần khi không đeo tai nghe', rc.echo)}</div>
          <div class="settings-row">${sw('recording.agc', 'Tự cân âm lượng', 'Giọng to nhỏ đều nhau', rc.agc)}</div>
        </section>
        <section class="card settings-section" id="s-recording"><h2>${icon('mic')}Hành vi ghi</h2>
          <div class="settings-row">${sw('recording.precheck', 'Kiểm tra trước khi ghi', 'Chỉ hiện lần đầu hoặc khi đổi micro', rc.precheck)}</div>
          <div class="settings-row">${sw('recording.countdown', 'Đếm ngược 3 giây', 'Kịp chuẩn bị trước khi ghi', rc.countdown)}</div>
          ${row('Tự dừng khi im lặng', 'Lỡ quên tắt sau khi họp', sel('silence-select', 'recording.silenceMin', 'Tự dừng khi im lặng', [[0, 'Tắt'], [5, 'Sau 5 phút'], [10, 'Sau 10 phút'], [15, 'Sau 15 phút'], [30, 'Sau 30 phút']], rc.silenceMin))}
          ${row('Giới hạn mỗi lần ghi', 'Đủ giờ thì dừng và lưu', sel('max-select', 'recording.maxMin', 'Giới hạn mỗi lần ghi', [[60, '1 giờ'], [120, '2 giờ'], [180, '3 giờ'], [240, '4 giờ'], [0, 'Không giới hạn']], rc.maxMin))}
        </section>
        <section class="card settings-section" id="s-recognition"><h2>${icon('notes')}Nhận dạng giọng nói</h2>
          ${isDesktop() ? '' /* Desktop: không có Nhận dạng của trình duyệt, lời thoại do whisper.cpp đóng gói tạo */ : `${row('Gói nhận dạng trên máy', 'Âm thanh không rời khỏi máy', `<span class="od-row" style="--od-gap:8px"><span id="pack-status" data-keep></span><button class="btn btn-sm" id="pack-install" data-action="pack-install" hidden data-keep>${icon('download', 'icon icon-sm')}Tải về</button></span>`)}
          ${row('Nhận dạng qua Google', 'Khi máy chưa có gói nhận dạng', sel('cloud-speech-select', 'privacy.cloudSpeech', 'Nhận dạng qua Google', [['ask', 'Hỏi mỗi lần'], ['always', 'Luôn cho phép'], ['never', 'Không, dùng mẫu']], privCfg().cloudSpeech))}`}
          <div class="settings-row">${sw('recording.diarize', 'Phân biệt người nói', 'Đổi người nói ngay khi ghi', rc.diarize)}</div>
        </section>
        <section class="card settings-section" id="s-storage"><h2>${icon('download')}Bộ nhớ</h2>
          ${row(isDesktop() ? 'Bộ nhớ của app' : 'Bộ nhớ trình duyệt','Nơi lưu file ghi âm', `<span class="small od-nowrap" data-storage data-keep>Đang tính…</span>`)}
        </section>
        </div>
        </details>
      </div>
    </div>
  </section>`;
}
/* Bản desktop: một công tắc Lịch trên máy Mac (src/calendar/sync.ts), dòng phụ theo trạng thái quyền lịch */
const CAL_HINT: Record<CalState, string> = {
  off: 'Tự tạo ghi chú theo lịch macOS · lịch không rời khỏi máy',
  idle: 'Đang kiểm tra quyền đọc lịch…',
  asking: 'Đang xin quyền đọc lịch… Chọn Cho phép trong hộp của macOS.',
  ok: '',
  denied: 'macOS đang chặn quyền đọc lịch',
  missing: 'Bản Cú Nốt này chưa đọc được lịch. Hãy cài bản mới nhất.',
  error: 'Chưa đọc được lịch. Mình sẽ thử lại sau ít phút.',
};
/* Bản desktop: dòng phụ của App họp dùng micro theo trạng thái theo dõi (src/detect/index.ts, electron/meeting-detect.ts) */
const MEET_STATUS: Record<MeetingWatchStatus, string> = {
  off: '',
  watching: ' · đang theo dõi',
  unsupported: ' · máy này không hỗ trợ',
  error: ' · lỗi khi theo dõi, tắt rồi bật lại để thử lại',
};
function macCalendarHtml(sw, on: boolean) {
  const st: CalState = on ? (cal.state === 'off' ? 'idle' : cal.state) : 'off';
  const hint = st === 'ok' ? `Đã kết nối · ${cal.calendars} lịch` : CAL_HINT[st];
  return `<div class="settings-row" id="cal-macos">${sw('calendars.macos', 'Lịch trên máy Mac', hint, on)}</div>
    ${st === 'denied' ? `<div class="perm-help">${icon('info', 'icon icon-sm')}<span class="small"><strong>Cách mở lại quyền.</strong> Mở Cài đặt hệ thống › Quyền riêng tư và bảo mật › Lịch, bật Cú Nốt rồi quay lại app.</span></div>` : ''}`;
}

/* Âm thanh của máy qua cunot-helper: sysAudio.probe() khi vẽ Cài đặt, nhớ kết quả SYSPROBE_TTL_MS rồi vẽ lại (morph).
   Probe ok gộp cả "đã cho phép" lẫn "chưa hỏi" (native/cunot-helper/AudioTap.swift), nên chỉ nói thu khi chọn nguồn này. */
const SYSPROBE_TTL_MS = 30_000;
type SysAudioProbe = Awaited<ReturnType<NonNullable<CuNotBridge['sysAudio']>['probe']>>;
export const sysProbe: { res: SysAudioProbe | null; at: number; pending: boolean } = { res: null, at: 0, pending: false };
function probeSysAudio() {
  const api = bridge()?.sysAudio;
  if (!api || sysProbe.pending || (sysProbe.res && Date.now() - sysProbe.at < SYSPROBE_TTL_MS)) return;
  sysProbe.pending = true;
  api.probe().catch((): SysAudioProbe => ({ ok: false, kind: 'error' })).then(res => {
    Object.assign(sysProbe, { res, at: Date.now(), pending: false });
    if (route().name === 'settings') render();
  });
}
const sysBadge = (c: string, ic: string, t: string) => `<span class="badge ${c}">${icon(ic, 'icon icon-sm')}${t}</span>`;
const probeKind = (res: SysAudioProbe | null) => (res && 'kind' in res ? res.kind : '');
export function sysAudioBadge(res: SysAudioProbe | null) {
  if (!res) return permBadge('unknown');
  if (res.ok) return sysBadge('badge-done', 'check', 'Thu khi chọn nguồn này');
  if (probeKind(res) === 'permission') return permBadge('denied');
  if (probeKind(res) === 'unsupported') return sysBadge('badge-later', 'info', 'Cần macOS 14.2 trở lên, dùng cách thu cũ');
  return permBadge('unsupported');
}
function sysAudioRowHtml(row) {
  // Không có helper: badge theo getDisplayMedia như trước (fillPermPanel)
  if (!bridge()?.sysAudio || probeKind(sysProbe.res) === 'missing') return row('Âm thanh của máy', 'Thu tiếng từ app họp', `<span id="cap-tab" data-keep></span>`);
  probeSysAudio();
  const res = sysProbe.res;
  return row('Âm thanh của máy', 'Thu tiếng từ app họp', `<span id="cap-tab" data-probe>${sysAudioBadge(res)}</span>`)
    + (probeKind(res) === 'permission' ? `<div class="perm-help" id="cap-tab-help">${icon('info', 'icon icon-sm')}<span class="small"><strong>Cách mở lại quyền.</strong> ${SYSAUDIO_PERM_GUIDE}</span></div>` : '');
}

/* Bản desktop: phím tắt toàn cục bắt đầu/dừng ghi (src/desktop/shortcut.ts, electron/shortcut.ts), dùng được cả khi app ở nền */
function globalShortcutHtml(row) {
  const c = shortcutCfg(), u = shortcutUi;
  const keys = (a: string) => `<span class="keys">${acceleratorKeys(a, IS_MAC).map(k => `<span class="kbd">${k}</span>`).join('')}</span>`;
  const ctl = u.capturing
    ? `<span class="od-row" style="--od-gap:8px"><span class="small" role="status">Đang chờ… bấm tổ hợp phím mới</span><button class="btn btn-sm btn-ghost" data-action="shortcut-cancel">Huỷ</button></span>`
    : `<span class="od-row" style="--od-gap:8px">${c.enabled ? keys(c.accelerator) : '<span class="small muted">Đang tắt</span>'}<button class="btn btn-sm" data-action="shortcut-record" ${u.busy ? 'aria-disabled="true"' : ''}>Đổi phím</button><button class="btn btn-sm btn-ghost" data-action="shortcut-reset" ${u.busy || (c.enabled && c.accelerator === DEFAULT_SHORTCUT) ? 'aria-disabled="true"' : ''}>Đặt lại mặc định</button></span>`;
  return `<div class="settings-row"><label class="switch"><input type="checkbox" data-action="shortcut-toggle" ${c.enabled ? 'checked' : ''} ${u.busy ? 'disabled' : ''}><span class="track"></span><span class="sw-text"><strong>Phím tắt ghi âm toàn cục</strong><span>Bắt đầu/dừng ghi từ bất cứ đâu, kể cả khi Cú Nốt ở nền</span></span></label></div>`
    + row('Tổ hợp phím', 'Cần kèm ' + (IS_MAC ? '⌘, ⌃ hoặc ⌥' : 'Ctrl hoặc Alt') + ' cùng một phím chính', ctl)
    + `<p class="small" id="shortcut-status" role="status" style="color:var(--danger,#c0392b)" ${u.error ? '' : 'hidden'}>${esc(u.error)}</p>`;
}

const SHORTCUTS = [['Tạo ghi chú mới', ['N']], ['Tìm nhanh và bảng lệnh', ['Ctrl', 'K']], ['Bắt đầu / dừng ghi âm', ['R']], ['Đánh dấu khoảnh khắc khi ghi', ['M']], ['Tóm tắt cuộc họp', ['Ctrl', 'Enter']], ['Mở hỏi đáp', ['C']], ['Nhảy giữa ô ghi chú và Lời thoại', ['Ctrl', 'J']], ['Hoàn tác lần xoá gần nhất', ['Ctrl', 'Z']], ['Về trang chủ', ['G', 'H']], ['Danh sách ghi chú', ['G', 'N']], ['Việc cần làm', ['G', 'T']], ['Ghi âm', ['G', 'R']], ['Model AI', ['G', 'A']], ['Xem phím tắt', ['?']], ['Đóng hộp thoại', ['Esc']]];
function shortcutsHtml() { return `<ul class="shortcut-table">${SHORTCUTS.map(([l, keys]) => `<li><span>${l}</span><span class="keys">${(keys as string[]).map(k => `<span class="kbd">${k === 'Ctrl' ? MOD_LABEL : k}</span>`).join('')}</span></li>`).join('')}</ul>`; }
export function shortcutsModal() { openModal({ title: 'Phím tắt', body: shortcutsHtml(), foot: `<button class="btn btn-primary" data-action="close-modal">Đóng</button>` }); }

/* ---------- Quyền micro và thiết bị (phần trạng thái dùng chung ở src/recording/devices.ts) ---------- */
export async function refreshPermUI() {
  const st = await micPermState();
  const box = $('#perm-status'); if (box) setHtml(box, permBadge(st));
  const ask = $('#perm-ask'); if (ask) ask.hidden = st === 'granted' || st === 'unsupported' || st === 'denied';
  const help = $('#perm-help'); if (help) { help.hidden = !(st === 'denied' || st === 'unsupported'); const t = help.querySelector('[data-guide]'); if (t) t.textContent = st !== 'unsupported' ? browserGuide() : isDesktop() ? 'Thoát hẳn Cú Nốt (⌘Q) rồi mở lại. Nếu vẫn lỗi, hãy cài bản Cú Nốt mới nhất.' : 'Trình duyệt hoặc khung xem này không cho dùng micro. Hãy mở index.html bằng Chrome hoặc Edge.'; }
  const sel = $('#mic-select'); if (sel) { await listMics(); setHtml(sel, micOptions(recCfg().micId)); }
}
/* Chỉ ghi khi nội dung khác, để gọi lại sau mỗi lần vẽ không thay node đang hiện */
function setHtml(el, html) { const t = document.createElement(el.tagName); t.innerHTML = html; if (t.innerHTML !== el.innerHTML) el.innerHTML = html; }
export async function fillStorage() {
  const els = $$('[data-storage]'); if (!els.length) return;
  let txt = isDesktop() ? 'Chưa đọc được dung lượng còn trống.' : 'Trình duyệt không cho biết dung lượng.';
  try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); if (e.quota) txt = `Đã dùng ${fmtBytes(e.usage || 0)}, còn trống khoảng ${fmtBytes(Math.max(0, e.quota - (e.usage || 0)))}`; } } catch (e) { /* giữ câu mặc định */ }
  els.forEach(el => { if (el.textContent !== txt) el.textContent = txt; });
}

/* ---------- Chỉ trên máy: luồng dữ liệu và đồng ý ---------- */
export function enforceLocal() {
  const ai = aiCfg(); let moved = false;
  if (isCloud('stt', ai.stt.provider)) { ai.stt.provider = 'browser'; ai.stt.model = 'Mặc định'; ai.stt.endpoint = ''; moved = true; }
  if (isCloud('llm', ai.llm.provider)) { ai.llm.provider = 'ollama'; ai.llm.model = ''; ai.llm.endpoint = 'http://localhost:11434'; moved = true; }
  // Model Ollama chạy ở ollama.com (#92): bỏ chọn, ô model ở Model AI và hộp Tóm tắt nói lý do (privacy.blockedModel)
  const dropped = dropRemoteModels(state.settings);
  if (moved || dropped) { save(); toast(dropped ? `Đã bỏ chọn ${esc(dropped)} vì model này chạy trên ${REMOTE_HOST_LABEL}. Chọn model chạy trên máy trong Model AI.` : 'Đã chuyển sang model chạy trên máy.', 'info', dropped ? 5000 : 3000); }
}
export async function askPersist(silent) {
  if (!navigator.storage || !navigator.storage.persist) { if (!silent) toast('Trình duyệt này chưa hỗ trợ giữ dữ liệu lâu dài.', 'error', 3500); return false; }
  let ok = false; try { ok = (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch (e) { ok = false; }
  privCfg().persistAsked = true; save();
  if (!silent) toast(ok ? 'Trình duyệt sẽ không tự xoá dữ liệu của app.' : 'Trình duyệt chưa đồng ý. Chrome thường chỉ đồng ý khi trang được dùng thường xuyên hoặc đã cài thành app.', ok ? 'success' : 'info', 5000);
  fillPermPanel(); return ok;
}
function runEnv() {
  // Desktop chạy từ file đóng gói: giao thức và địa chỉ trang không nói gì với người dùng
  if (isDesktop()) return ['Ứng dụng Cú Nốt trên máy', 'Quyền micro do macOS quản lý và được nhớ cho lần sau.'];
  const pr = location.protocol;
  if (pr === 'file:') return ['Mở file trực tiếp', 'Chrome có thể hỏi lại quyền micro mỗi lần mở.'];
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return ['Máy chủ trên máy (localhost)', 'Quyền micro được nhớ cho lần sau.'];
  if (pr === 'https:') return ['Trang https', 'Quyền micro được nhớ cho trang này.'];
  return ['Trang không an toàn', 'Trình duyệt sẽ chặn micro. Hãy mở bằng file trực tiếp hoặc localhost.'];
}
export async function fillPermPanel() {
  const set = (id, html) => { const el = $('#' + id); if (el) setHtml(el, html); };
  const b = (c, t) => `<span class="badge ${c}">${t}</span>`;
  if (!$('#cap-tab[data-probe]')) set('cap-tab', navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia ? (isDesktop() ? b('badge-done', 'Thu khi chọn nguồn này') : b('badge-soon', 'Hỏi mỗi lần ghi')) : b('badge-raw', 'Không hỗ trợ'));
  set('cap-wake', 'wakeLock' in navigator ? b('badge-done', 'Tự bật khi ghi') : b('badge-raw', 'Không hỗ trợ'));
  let persisted = false; try { persisted = !!(navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()); } catch (e) { /* bỏ qua */ }
  set('cap-persist', persisted ? b('badge-done', 'Đã bật') : b('badge-soon', 'Chưa bật'));
  const pb = $('#persist-ask'); if (pb) pb.hidden = persisted || !(navigator.storage && navigator.storage.persist);
  const ps = await packState(); const [pc, pt] = PACK_TEXT[ps] || PACK_TEXT.unknown;
  set('pack-status', b(pc, pt));
  const ib = $('#pack-install'); if (ib) ib.hidden = !(ps === 'downloadable');
}

/* ---------- Chính sách quyền riêng tư (hiện trong Cài đặt) ---------- */
export function policyItems() {
  const p = privCfg(); const days = recCfg().keepDays;
  return [
    ['Chạy trên máy của bạn', 'Cú Nốt không có máy chủ riêng. File ghi âm, lời thoại và ghi chú chỉ lưu trên máy này.'],
    ['Micro chỉ bật khi bạn bấm Ghi âm', 'Khi đang ghi luôn có chấm đỏ và đồng hồ. Bấm Dừng ghi là micro tắt ngay.'],
    ['Nhận dạng giọng nói', p.cloudSpeech === 'always' ? 'Bạn đã cho phép gửi âm thanh lên Google khi máy chưa có gói nhận dạng. Đổi lại ở mục Lời thoại.' : p.cloudSpeech === 'never' ? 'Không gửi âm thanh lên Google. Máy chưa có gói nhận dạng thì dùng lời thoại mẫu.' : 'Nếu máy chưa nhận dạng được, Cú Nốt hỏi trước khi gửi âm thanh lên Google. Bạn có thể từ chối.'],
    ['Model AI trên mạng', p.localOnly ? 'Đang khoá vì Chỉ trên máy đang bật. Không có lời thoại hay ghi chú nào được gửi ra ngoài.' : 'Chỉ trên máy đang tắt. Khi bạn dùng model trên mạng, lời thoại và ghi chú được gửi tới nhà cung cấp bạn chọn.'],
    ['API key', `${keysInKeychain() ? 'Lưu trong Keychain của máy' : isDesktop() ? 'Chỉ lưu trên máy này' : 'Chỉ lưu trong trình duyệt trên máy này'}, không gửi đi đâu khác ngoài nhà cung cấp tương ứng.`],
    ['Người dự họp', 'Hãy báo cho mọi người trước khi ghi. Giọng nói của họ là dữ liệu cá nhân theo Luật Bảo vệ dữ liệu cá nhân 2025.'],
    ['Xoá dữ liệu', `${isDesktop() ? 'Xoá từng file, xoá mọi file ghi âm hoặc xoá toàn bộ dữ liệu ở mục Dữ liệu' : 'Xoá từng file, xoá tất cả ở mục Dữ liệu'}, hoặc đặt tự xoá. Hiện tại: ${days ? `tự xoá file ghi âm sau ${days} ngày` : 'không tự xoá'}.`],
  ];
}
function policyHtml() {
  return `<details class="policy" id="privacy-policy"><summary><span class="od-field od-fill"><strong>Chính sách quyền riêng tư</strong><span>${state.settings.policyAccepted ? `Bạn đã đồng ý ngày ${new Date(state.settings.policyAccepted.at).toLocaleDateString('vi-VN')}` : '7 điều Cú Nốt cam kết, cập nhật theo cài đặt hiện tại'}</span></span>${icon('chevron', 'icon icon-sm policy-chev')}</summary>
    <ol class="policy-list">${policyItems().map(([t, d]) => `<li><strong>${t}</strong><span>${d}</span></li>`).join('')}</ol>
    <div class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="policy-copy">${icon('copy', 'icon icon-sm')}Sao chép chính sách</button><button class="btn btn-sm btn-ghost" data-action="policy-download">${icon('download', 'icon icon-sm')}Tải .txt</button></div>
  </details>`;
}
export function policyText() { return 'Cú Nốt — Chính sách quyền riêng tư\n\n' + policyItems().map(([t, d], i) => `${i + 1}. ${t}: ${d}`).join('\n'); }

/* ---------- Thử mic thật trong Cài đặt ---------- */
export const micTest = { stream: null, ctx: null, raf: null };
export async function micTestToggle(btn) {
  const meter = $('#mic-meter');
  if (micTest.stream) { micTestStop(); btn.setAttribute('aria-pressed', 'false'); btn.innerHTML = `${icon('mic', 'icon icon-sm')}Thử mic`; return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.isSecureContext) { toast(isDesktop() ? 'Chưa dùng được mic. Thoát hẳn Cú Nốt (⌘Q) rồi mở lại.' : 'Trình duyệt này không cho dùng mic ở đây. Hãy mở index.html bằng Chrome.', 'error', 4500); return; }
  try { micTest.stream = await getMic(); perm.state = 'granted'; refreshPermUI(); }
  catch (e) { toast(micErrKind(e) === 'busy' ? 'Micro đang được app khác dùng.' : 'Mic đang bị chặn. ' + browserGuide(), 'error', 6000); refreshPermUI(); return; }
  const AC = window.AudioContext || (window as any).webkitAudioContext; micTest.ctx = new AC(); const an = micTest.ctx.createAnalyser(); an.fftSize = 512; micTest.ctx.createMediaStreamSource(micTest.stream).connect(an);
  const buf = new Uint8Array(an.fftSize); const bars = meter ? meter.children : [];
  const tick = () => { an.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; } const l = Math.min(1, Math.sqrt(s / buf.length) * 4); for (let i = 0; i < bars.length; i++) bars[i].style.transform = `scaleY(${Math.max(0.15, Math.min(1, l * (0.5 + (i % 4) * 0.18) + 0.1))})`; micTest.raf = requestAnimationFrame(tick); };
  tick(); btn.setAttribute('aria-pressed', 'true'); btn.innerHTML = `${icon('stop', 'icon icon-sm')}Dừng thử`; toast('Nói thử vài câu để xem mức âm.', 'info', 2500);
}
export function micTestStop() { cancelAnimationFrame(micTest.raf); if (micTest.stream) micTest.stream.getTracks().forEach(t => t.stop()); if (micTest.ctx) micTest.ctx.close().catch(() => {}); Object.assign(micTest, { stream: null, ctx: null, raf: null }); }
