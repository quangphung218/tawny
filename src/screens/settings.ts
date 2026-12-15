import { diarizeStatusHtml } from '../desktop/diarize-models';
import { llmLabel, sttLabel } from '../ai/providers';
import { cal, type CalState } from '../calendar/sync';
import { rem, remindersAvailable, type RemState } from '../reminders/sync';
import { aiCfg } from '../config/ai';
import type { NotePaper } from '../data/types';
import { dropRemoteModels, NOTE_PAPERS, notePaper, REMOTE_HOST_LABEL } from '../config/defaults';
import { detectCfg } from '../config/detect';
import { acceleratorKeys, DEFAULT_SHORTCUT } from '../config/shortcut';
import { shortcutCfg, shortcutUi } from '../desktop/shortcut';
import { desktopOs, isDesktop, macOnlyHidden, noSystemAudio } from '../config/platform';
import { hasUpdates, updatesSectionHtml } from '../desktop/updates';
import { isCloud, privCfg } from '../config/privacy';
import { consentShown, recCfg } from '../config/recording';
import { $, $$, esc, icon, IS_MAC, MOD_LABEL } from '../core/dom';
import { fmtBytes } from '../core/format';
import { state, ui } from '../core/state';
import { resolvedTheme } from '../core/theme';
import { referencedIds } from '../media/store';
import { toast } from '../core/toast';
import { save, STORAGE_LIMIT, storageUsed } from '../data/save';
import { notesOnFiles } from '../data/notes-store';
import { keysInKeychain } from '../platform/secrets';
import { DETECT_APPS, detectDismissed, meet, syncMeetingWatch } from '../detect';
import { bridge, type TawnyBridge, type MeetingWatchStatus } from '../platform/bridge';
import { render, route, settingsHome } from '../router';
import { openModal } from '../overlays/modal';
import { QUALITY } from '../recording/capture';
import { browserGuide, getMic, listMics, micErrKind, micOptions, micPermState, perm, permBadge } from '../recording/devices';
import { SYSAUDIO_PERM_GUIDE } from '../recording/sysaudio';
import { packState, PACK_TEXT } from '../transcript/pack';
import { settingsSection } from './settings-nav';
import { aiSectionHtml } from './ai';
import { templatesSectionHtml } from './templates';
import { inbox, inboxAvailable, loadInbox } from '../recording/inbox';
import { cloudFolder, mdFolderAvailable, mdFolderDir, mdStatus } from '../export/md-folder';
import { getLocale, intlLocale, LANGUAGE_NAMES, LOCALES, t } from '../i18n';

/** Giấy ghi chú (#211): bốn thẻ radio, mỗi thẻ có ô xem trước vẽ bằng chính giấy đó (styles/note-paper.css, [data-paper] trên ô).
    Đổi giấy chỉ đặt data-paper trên <html> (events/forms.ts setting-paper), không vẽ lại màn. */
function paperPickHtml(cur: string) {
  const card = (p: NotePaper) => `<label class="paper-card"><input class="sr-only" type="radio" name="note-paper" value="${esc(p)}" data-action="setting-paper" ${cur === p ? 'checked' : ''}><span class="paper-swatch" data-paper="${esc(p)}" aria-hidden="true"><i></i><i></i><i></i></span><span class="paper-name">${t(`settings.paper.${p}`)}</span></label>`;
  return `<fieldset class="settings-row paper-row" aria-describedby="paper-hint"><legend class="sr-only">${t('settings.paper.title')}</legend><div class="od-field"><strong aria-hidden="true">${t('settings.paper.title')}</strong><span id="paper-hint">${t('settings.paper.hint')}</span></div><div class="paper-pick">${NOTE_PAPERS.map(card).join('')}</div></fieldset>`;
}

/* =====================================================================
   SETTINGS
   ===================================================================== */
export function renderSettings() {
  const s = state.settings;
  const sw = (key, label, hint, checked) => `<label class="switch"><input type="checkbox" data-action="setting-toggle" data-key="${esc(key)}" ${checked ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>${label}</strong><span>${hint}</span></span></label>`;
  const row = (title, hint, control) => `<div class="settings-row"><div class="od-field"><strong>${title}</strong><span>${hint}</span></div><div class="od-fixed">${control}</div></div>`;
  const rc = recCfg();
  // #189: 7 mục dùng thường xuyên, rồi nhóm Khác. Model AI và Mẫu ghi chú dời từ thanh bên vào đây; Lời thoại gộp vào Model AI,
  // Lịch gộp với Tự phát hiện. Neo cũ (#/settings#account, #transcript…) chuyển sang mục mới ở router (SETTINGS_ALIASES)
  const noMac = macOnlyHidden();
  const nav: [string, string][] = [['general', t('settings.nav.general')], ['mic', t('settings.nav.mic')], ['ai', t('common.aiModels')], ['templates', t('templates.title')], ['detect', noMac ? t('settings.nav.detect') : t('settings.nav.detectCalendar')], ['privacy', t('settings.nav.privacy')], ['data', t('settings.nav.data')]];
  const other: [string, string][] = [['shortcuts', t('settings.nav.shortcuts')] as [string, string], ...(hasUpdates() ? [['updates', t('updates.nav')] as [string, string]] : []), ['advanced', t('settings.nav.advanced')]];
  const navLink = ([id, l]: [string, string]) => `<a class="nav-item" href="#/settings#${esc(id)}" data-action="settings-jump" data-target="${esc(id)}"${id === (settingsSection() || nav[0][0]) ? ' aria-current="location"' : ''}>${l}</a>`;
  const advChanged = !rc.noise || !rc.echo || !rc.agc || !rc.precheck || !rc.countdown || rc.silenceMin !== 15 || rc.maxMin !== 180 || !rc.diarize || privCfg().cloudSpeech !== 'ask';
  const advOpen = ui.advOpen === undefined ? advChanged : ui.advOpen;
  const sel = (id, key, label, opts, cur) => `<label class="sr-only" for="${esc(id)}">${label}</label><select class="input select-inline" id="${esc(id)}" data-action="setting-select" data-key="${esc(key)}">${opts.map(([v, txt]) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${txt}</option>`).join('')}</select>`;
  const opt = (v: string, label: string, cur: string) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${label}</option>`;
  syncMeetingWatch();
  const d = detectCfg();
  const audioCount = state.notes.filter(n => n.audio).length;
  const audioSize = fmtBytes(state.notes.reduce((sum, n) => sum + (n.audio ? n.audio.size : 0), 0));
  return `<section class="screen" aria-labelledby="settings-title">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${t('settings.eyebrow')}</span><h1 id="settings-title">${t('settings.title')}</h1></div></div>
    <div class="settings-layout">
      <nav class="settings-nav" aria-label="${t('settings.nav.label')}">${nav.map(navLink).join('')}<span class="settings-nav-group" aria-hidden="true">${t('settings.nav.other')}</span>${other.map(navLink).join('')}</nav>
      <div class="od-stack" style="--od-gap:24px">
        <section class="card settings-section" id="s-general"><h2>${icon('user')}${t('settings.nav.general')}</h2>
          <form class="od-stack" data-form="account" novalidate style="--od-gap:12px"><div class="field" data-field="name"><label for="acc-name">${t('settings.account.nameLabel')}<span class="req" aria-hidden="true">*</span></label><input class="input" id="acc-name" name="name" value="${esc(s.name)}" required><span class="error">${icon('alert', 'icon icon-sm')}<span>${t('settings.account.nameMissing')}</span></span></div><div><button class="btn btn-sm" type="submit">${icon('check', 'icon icon-sm')}${t('settings.account.saveName')}</button></div></form>
          ${row(t('settings.uiLang.title'), t('settings.uiLang.hint'), sel('ui-lang-select', 'uiLang', t('settings.uiLang.title'), LOCALES.map(l => [l, LANGUAGE_NAMES[l]]), getLocale()))}
          ${row(t('settings.theme.title'), t('settings.theme.hint'), `<label class="sr-only" for="theme-select">${t('settings.theme.title')}</label><select class="input select-inline" id="theme-select" data-action="setting-select" data-key="theme">${opt('system', t('settings.theme.system'), s.theme)}${opt('light', t('settings.theme.light'), s.theme)}${opt('dark', t('settings.theme.dark'), s.theme)}</select>`)}
          ${paperPickHtml(notePaper(s.notePaper))}
        </section>
        <section class="card settings-section" id="s-mic"><h2>${icon('mic')}${t('settings.nav.mic')}</h2>
          ${row(t('settings.mic.title'), t('settings.mic.hint'), `<label class="sr-only" for="mic-select">${t('settings.mic.title')}</label><select class="input select-inline mic-select" id="mic-select" data-action="setting-select" data-key="recording.micId">${micOptions(rc.micId)}</select>`)}
          ${row(t('settings.mic.testTitle'), t('settings.mic.testHint'), `<span class="od-row" style="--od-gap:12px"><span class="mic-meter" id="mic-meter" aria-hidden="true" data-keep><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><button class="btn btn-sm" data-action="mic-test" aria-pressed="false" data-keep>${icon('mic', 'icon icon-sm')}${t('settings.mic.testButton')}</button></span>`)}
          ${noSystemAudio() ? '' : row(t('settings.source.title'), isDesktop() ? t('settings.source.hintDesktop') : t('settings.source.hintWeb'), sel('source-select', 'recording.source', t('settings.source.title'), [['mic', t('settings.source.micOnly')], ['mic-tab', isDesktop() ? t('settings.source.micSystem') : t('settings.source.micTab')]], rc.source))}
          ${row(t('settings.quality.title'), QUALITY[rc.quality].hint, sel('quality-select', 'recording.quality', t('settings.quality.title'), Object.entries(QUALITY).map(([k, q]) => [k, q.label]), rc.quality))}
          ${inboxAvailable() ? inboxRow(row) : ''}
        </section>
        ${aiSectionHtml(sw, row, sel, s.language)}
        <section class="card settings-section" id="s-templates"><h2>${icon('template')}${t('templates.title')}</h2>
          ${templatesSectionHtml()}
          <div class="settings-row">${sw('autoEnhance', t('settings.notes.autoTitle'), t('settings.notes.autoHint'), s.autoEnhance)}</div>
          ${isDesktop() ? `<div class="settings-row">${sw('notifyDone', t('settings.notes.notifyTitle'), t('settings.notes.notifyHint'), s.notifyDone !== false)}</div>` : ''}
        </section>
        <section class="card settings-section" id="s-detect"><h2>${icon(noMac ? 'sparkles' : 'calendar')}${noMac ? t('settings.nav.detect') : t('settings.nav.detectCalendar')}</h2>
          ${noMac ? '' : isDesktop() ? macCalendarHtml(sw, !!s.calendars.macos) : `<div class="settings-row">${sw('calendars.google', 'Google Calendar', t('settings.calendar.googleHint'), s.calendars.google)}</div>
          <div class="settings-row">${sw('calendars.outlook', 'Outlook', t('settings.calendar.outlookHint'), s.calendars.outlook)}</div>`}
          ${!noMac && remindersAvailable() ? remindersHtml(row) : ''}
          ${noMac ? '' : `<div class="settings-row">${sw('detect.calendar', t('settings.detect.calendarTitle'), t('settings.detect.calendarHint'), d.calendar)}</div>
          ${row(t('settings.detect.leadTitle'), t('settings.detect.leadHint'), sel('lead-select', 'detect.lead', t('settings.detect.leadLabel'), [1, 5, 15].map(m => [m, t('common.minutes', { count: m })]), d.lead))}
          <div class="settings-row">${sw('detect.apps', t('settings.detect.appsTitle'), isDesktop() ? 'Zoom, Meet, Teams, Slack, Webex, FaceTime' + meetStatus()[meet.status] : t('settings.detect.appsHintWeb'), d.apps)}</div>
          ${isDesktop() ? `<div class="settings-row">${sw('detect.popup', t('settings.detect.popupTitle'), t('settings.detect.popupHint'), d.popup !== false)}</div>` : ''}`}
          ${isDesktop() ? '' : row(t('settings.detect.simTitle'), t('settings.detect.simHint'), `<span class="od-cluster" style="--od-gap:8px"><label class="sr-only" for="detect-app">${t('settings.detect.simLabel')}</label><select class="input select-inline" id="detect-app">${DETECT_APPS.map(a => `<option>${a}</option>`).join('')}</select><button class="btn btn-sm" data-action="detect-sim">${t('settings.detect.simButton')}</button></span>`)}
          ${detectDismissed().ids.length ? row(t('settings.detect.dismissedTitle'), t('settings.detect.dismissedCount', { count: detectDismissed().ids.length }), `<button class="btn btn-sm btn-ghost" data-action="detect-undismiss">${t('settings.detect.undismiss')}</button>`) : ''}
          ${d.muted.length ? row(t('settings.detect.mutedTitle'), esc(d.muted.join(', ')), `<button class="btn btn-sm btn-ghost" data-action="detect-unmute">${t('settings.detect.unmute')}</button>`) : ''}
          <div class="settings-row">${sw('detect.micSwitch', t('settings.detect.micSwitchTitle'), t('settings.detect.micSwitchHint'), d.micSwitch)}</div>
        </section>
        <section class="card settings-section" id="s-privacy"><h2>${icon('lock-open')}${t('settings.nav.privacy')}</h2>
          <div class="settings-row">${sw('recording.consentAsk', t('settings.privacy.consentAskTitle'), t('settings.privacy.consentAskHint'), rc.consentAsk)}</div>
          <div class="settings-row settings-block"><div class="field od-fill"><label for="consent-text">${t('settings.privacy.consentLabel')}</label><textarea class="input" id="consent-text" rows="3">${esc(consentShown(rc.consentText))}</textarea><div class="settings-block-foot"><span class="hint">${t('settings.privacy.consentHint')}</span><div class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="consent-save">${icon('check', 'icon icon-sm')}${t('common.save')}</button><button class="btn btn-sm" data-action="consent-copy">${icon('copy', 'icon icon-sm')}${t('common.copy')}</button><button class="btn btn-sm btn-ghost" data-action="consent-reset">${icon('refresh', 'icon icon-sm')}${t('settings.privacy.consentReset')}</button></div></div></div></div>
          ${row(t('settings.privacy.keepTitle'), t('settings.privacy.keepHint'), sel('keep-select', 'recording.keepDays', t('settings.privacy.keepTitle'), [[0, t('settings.privacy.keepNever')], ...[7, 30, 90].map(n => [n, t('settings.privacy.keepAfter', { count: n })])], rc.keepDays))}
          <p class="small muted privacy-note">${icon('info', 'icon icon-sm')}<span>${isDesktop() ? t('settings.privacy.noteDesktop') : t('settings.privacy.noteWeb')}</span></p>
          ${policyHtml()}
        </section>
        <section class="card settings-section" id="s-data"><h2>${icon('download')}${t('settings.nav.data')}</h2>
          ${row(t('settings.data.backupTitle'), t('settings.data.backupHint'), `<button class="btn btn-sm" data-action="backup">${icon('download', 'icon icon-sm')}${t('settings.data.backupButton')}</button>`)}
          ${row(t('settings.data.restoreTitle'), t('settings.data.restoreHint'), `<button class="btn btn-sm" data-action="restore">${icon('upload', 'icon icon-sm')}${t('settings.data.restoreButton')}</button>`)}
          ${row(t('settings.data.exportTitle'), t('settings.data.exportHint'), `<button class="btn btn-sm" data-action="export-all">${icon('download', 'icon icon-sm')}${t('settings.data.exportButton')}</button>`)}
          ${mdFolderAvailable() ? mdFolderRow(row) : ''}
          ${storeMeterRow(row)}
          ${row(t('settings.data.audioTitle'), t(isDesktop() ? 'settings.data.audioHintDesktop' : 'settings.data.audioHintWeb', { count: audioCount, size: audioSize }),`<span class="od-row" style="--od-gap:8px"><a class="btn btn-sm" href="#/recordings">${icon('mic', 'icon icon-sm')}${t('settings.data.view')}</a><button class="btn btn-sm btn-ghost" data-action="clear-audio-all" ${state.notes.some(n => n.audio) ? '' : 'aria-disabled="true"'}>${icon('trash', 'icon icon-sm')}${t('settings.data.clearAudio')}</button></span>`)}
          ${referencedIds(state.notes).size ? row(t('media.settings.title'), `<span data-media-usage>${t('settings.storage.calculating')}</span>`, `<button class="btn btn-sm btn-ghost" data-action="media-clear">${icon('trash', 'icon icon-sm')}${t('media.settings.clear')}</button>`) : ''}
          ${isDesktop()
    ? row(t('settings.data.wipeTitle'), t('settings.data.wipeHint'), `<button class="btn btn-sm btn-danger" data-action="wipe-all">${icon('trash', 'icon icon-sm')}${t('settings.data.wipeButton')}</button>`)
    : row(t('settings.data.resetTitle'), t('settings.data.resetHint'), `<button class="btn btn-sm btn-danger" data-action="reset-data">${icon('trash', 'icon icon-sm')}${t('settings.data.resetButton')}</button>`)}
        </section>
        <section class="card settings-section" id="s-shortcuts"><h2>${icon('keyboard')}${t('settings.nav.shortcuts')}</h2>${isDesktop() ? globalShortcutHtml(row) : ''}${shortcutsHtml()}</section>
        ${hasUpdates() ? updatesSectionHtml(row, desktopOs()) : ''}
        <details class="policy adv" id="s-advanced" ${advOpen ? 'open' : ''}><summary><span class="od-field od-fill"><strong>${t('settings.nav.advanced')}</strong><span>${t('settings.adv.hint')}${advChanged ? t('settings.adv.changed') : ''}</span></span>${icon('chevron', 'icon policy-chev')}</summary>
        <div class="adv-body">
        <section class="card settings-section" id="s-perms"><h2>${icon('lock-open')}${t('settings.perms.title')}</h2><p class="small muted adv-why">${isDesktop() ? t('settings.perms.whyDesktop') : t('settings.perms.whyWeb')}</p>
          <p class="small muted perm-env"><strong>${t('settings.perms.running')}</strong> ${runEnv()[0]}. ${runEnv()[1]}</p>
          ${row(t('settings.mic.title'), t('settings.perms.micHint'), `<span class="od-row" style="--od-gap:8px"><span id="perm-status" data-keep>${permBadge(perm.state)}</span><button class="btn btn-sm btn-primary" id="perm-ask" data-action="perm-ask" hidden data-keep>${icon('mic', 'icon icon-sm')}${t('common.allow')}</button><button class="btn btn-icon btn-sm btn-ghost" data-action="perm-refresh" aria-label="${t('settings.perms.recheck')}">${icon('refresh', 'icon icon-sm')}</button></span>`)}
          <div class="perm-help" id="perm-help" hidden data-keep>${icon('info', 'icon icon-sm')}<span class="small"><strong>${t('settings.perm.howTo')}</strong> <span data-guide></span></span></div>
          ${noSystemAudio() ? '' : isDesktop() ? sysAudioRowHtml(row) : row(t('settings.perms.tabTitle'), t('settings.perms.tabHint'), `<span id="cap-tab" data-keep></span>`)}
          ${row(t('settings.perms.wakeTitle'), t('settings.perms.wakeHint'), `<span id="cap-wake" data-keep></span>`)}
          ${row(t('settings.perms.persistTitle'), t('settings.perms.persistHint'), `<span class="od-row" style="--od-gap:8px"><span id="cap-persist" data-keep></span><button class="btn btn-sm" id="persist-ask" data-action="persist-ask" hidden data-keep>${t('settings.perms.persistButton')}</button></span>`)}
          <p class="small muted privacy-note">${icon('info', 'icon icon-sm')}<span>${isDesktop() ? t('settings.perms.noteDesktop') : t('settings.perms.noteWeb')}</span></p>
        </section>
        <section class="card settings-section" id="s-audio"><h2>${icon('volume')}${t('settings.audio.title')}</h2>
          <div class="settings-row">${sw('recording.noise', t('settings.audio.noiseTitle'), t('settings.audio.noiseHint'), rc.noise)}</div>
          <div class="settings-row">${sw('recording.echo', t('settings.audio.echoTitle'), t('settings.audio.echoHint'), rc.echo)}</div>
          <div class="settings-row">${sw('recording.agc', t('settings.audio.agcTitle'), t('settings.audio.agcHint'), rc.agc)}</div>
        </section>
        <section class="card settings-section" id="s-recording"><h2>${icon('mic')}${t('settings.rec.title')}</h2>
          <div class="settings-row">${sw('recording.precheck', t('settings.rec.precheckTitle'), t('settings.rec.precheckHint'), rc.precheck)}</div>
          <div class="settings-row">${sw('recording.countdown', t('settings.rec.countdownTitle'), t('settings.rec.countdownHint'), rc.countdown)}</div>
          ${row(t('settings.rec.silenceTitle'), t('settings.rec.silenceHint'), sel('silence-select', 'recording.silenceMin', t('settings.rec.silenceTitle'), [[0, t('common.off')], ...[5, 10, 15, 30].map(m => [m, t('settings.rec.afterMinutes', { count: m })])], rc.silenceMin))}
          ${row(t('settings.rec.maxTitle'), t('settings.rec.maxHint'), sel('max-select', 'recording.maxMin', t('settings.rec.maxTitle'), [...[60, 120, 180, 240].map(m => [m, t('common.hours', { count: m / 60 })]), [0, t('settings.rec.noLimit')]], rc.maxMin))}
        </section>
        <section class="card settings-section" id="s-recognition"><h2>${icon('notes')}${t('settings.recog.title')}</h2>
          ${isDesktop() ? '' /* Desktop: không có Nhận dạng của trình duyệt, lời thoại do whisper.cpp đóng gói tạo */ : `${row(t('settings.recog.packTitle'), t('settings.recog.packHint'), `<span class="od-row" style="--od-gap:8px"><span id="pack-status" data-keep></span><button class="btn btn-sm" id="pack-install" data-action="pack-install" hidden data-keep>${icon('download', 'icon icon-sm')}${t('settings.recog.download')}</button></span>`)}
          ${row(t('settings.recog.googleTitle'), t('settings.recog.googleHint'), sel('cloud-speech-select', 'privacy.cloudSpeech', t('settings.recog.googleTitle'), [['ask', t('settings.recog.ask')], ['always', t('settings.recog.always')], ['never', t('settings.recog.never')]], privCfg().cloudSpeech))}`}
          <div class="settings-row">${sw('recording.diarize', t('settings.recog.diarizeTitle'), t('settings.recog.diarizeHint'), rc.diarize)}</div>
        </section>
        <section class="card settings-section" id="s-storage"><h2>${icon('download')}${t('settings.storage.title')}</h2>
          ${row(isDesktop() ? t('settings.storage.appTitle') : t('settings.storage.browserTitle'), t('settings.storage.hint'), `<span class="small od-nowrap" data-storage data-keep>${t('settings.storage.calculating')}</span>`)}
        </section>
        </div>
        </details>
      </div>
    </div>
  </section>`;
}
/* Bản desktop: một công tắc Lịch trên máy Mac (src/calendar/sync.ts), dòng phụ theo trạng thái quyền lịch */
const calHint = (): Record<CalState, string> => ({
  off: t('settings.calendar.hintOff'),
  idle: t('settings.calendar.hintIdle'),
  asking: t('settings.calendar.hintAsking'),
  ok: '',
  denied: t('settings.calendar.hintDenied'),
  missing: t('settings.calendar.hintMissing'),
  error: t('settings.calendar.hintError'),
});
/* Bản desktop: dòng phụ của App họp dùng micro theo trạng thái theo dõi (src/detect/index.ts, electron/meeting-detect.ts) */
const meetStatus = (): Record<MeetingWatchStatus, string> => ({
  off: '',
  watching: t('settings.meetStatus.watching'),
  unsupported: t('settings.meetStatus.unsupported'),
  error: t('settings.meetStatus.error'),
});
function macCalendarHtml(sw, on: boolean) {
  const st: CalState = on ? (cal.state === 'off' ? 'idle' : cal.state) : 'off';
  const hint = st === 'ok' ? t('settings.calendar.hintConnected', { count: cal.calendars }) : calHint()[st];
  return `<div class="settings-row" id="cal-macos">${sw('calendars.macos', t('settings.calendar.macTitle'), hint, on)}</div>
    ${st === 'denied' ? `<div class="perm-help">${icon('info', 'icon icon-sm')}<span class="small"><strong>${t('settings.perm.howTo')}</strong> ${t('settings.calendar.deniedHelp')}</span></div>` : ''}`;
}

/* Bản macOS: gửi việc sang Lời nhắc (#156, src/reminders/sync.ts) */
const remHint = (): Record<RemState, string> => ({
  off: t('reminders.hintOff'), idle: t('reminders.hintIdle'), asking: t('reminders.hintAsking'), ok: t('reminders.hintOk'), prompt: t('reminders.hintPrompt'),
  nolist: t('reminders.hintNoList'), denied: t('reminders.hintDenied'), missing: t('reminders.hintMissing'), error: t('reminders.hintError'),
});
function remindersHtml(row) {
  const cfg = state.settings.reminders; const on = !!cfg?.on; const cur = cfg?.list || '';
  const st: RemState = on ? (rem.state === 'off' ? 'idle' : rem.state) : 'off';
  const gone = !!cur && !rem.lists.some(l => l.id === cur);
  const opts: [string, string][] = [['', 'Tawny'], ...(gone ? [[cur, t('reminders.listGone')] as [string, string]] : []), ...rem.lists.filter(l => l.title !== 'Tawny' || l.id === cur).map(l => [l.id, l.title] as [string, string])];
  return `<div class="settings-row" id="reminders-row"><label class="switch"><input type="checkbox" data-action="reminders-toggle" ${on ? 'checked' : ''}><span class="track"></span><span class="sw-text"><strong>${t('reminders.title')}</strong><span>${remHint()[st]}</span></span></label></div>
    ${st === 'denied' ? `<div class="perm-help">${icon('info', 'icon icon-sm')}<span class="small"><strong>${t('settings.perm.howTo')}</strong> ${t('reminders.deniedHelp')}</span></div>` : ''}
    ${on && rem.lists.length ? row(t('reminders.listTitle'), t('reminders.listHint'), `<label class="sr-only" for="reminders-list">${t('reminders.listTitle')}</label><select class="input select-inline" id="reminders-list" data-action="reminders-list">${opts.map(([v, txt]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(txt)}</option>`).join('')}</select>`) : ''}`;
}

/* Âm thanh của máy qua tawny-helper: sysAudio.probe() khi vẽ Cài đặt, nhớ kết quả SYSPROBE_TTL_MS rồi vẽ lại (morph).
   Probe ok gộp cả "đã cho phép" lẫn "chưa hỏi" (native/tawny-helper/AudioTap.swift), nên chỉ nói thu khi chọn nguồn này. */
const SYSPROBE_TTL_MS = 30_000;
type SysAudioProbe = Awaited<ReturnType<NonNullable<TawnyBridge['sysAudio']>['probe']>>;
export const sysProbe: { res: SysAudioProbe | null; at: number; pending: boolean } = { res: null, at: 0, pending: false };
function probeSysAudio() {
  const api = bridge()?.sysAudio;
  if (!api || sysProbe.pending || (sysProbe.res && Date.now() - sysProbe.at < SYSPROBE_TTL_MS)) return;
  sysProbe.pending = true;
  api.probe().catch((): SysAudioProbe => ({ ok: false, kind: 'error' })).then(res => {
    Object.assign(sysProbe, { res, at: Date.now(), pending: false });
    if (settingsHome()) render();
  });
}
const sysBadge = (c: string, ic: string, txt: string) => `<span class="badge ${esc(c)}">${icon(ic, 'icon icon-sm')}${txt}</span>`;
const probeKind = (res: SysAudioProbe | null) => (res && 'kind' in res ? res.kind : '');
export function sysAudioBadge(res: SysAudioProbe | null) {
  if (!res) return permBadge('unknown');
  if (res.ok) return sysBadge('badge-done', 'check', t('settings.badge.recordsOnSource'));
  if (probeKind(res) === 'permission') return permBadge('denied');
  if (probeKind(res) === 'unsupported') return sysBadge('badge-later', 'info', t('settings.sysAudio.needsNewer'));
  return permBadge('unsupported');
}
function sysAudioRowHtml(row) {
  // Không có helper: badge theo getDisplayMedia như trước (fillPermPanel)
  if (!bridge()?.sysAudio || probeKind(sysProbe.res) === 'missing') return row(t('settings.sysAudio.title'), t('settings.sysAudio.hint'), `<span id="cap-tab" data-keep></span>`);
  probeSysAudio();
  const res = sysProbe.res;
  return row(t('settings.sysAudio.title'), t('settings.sysAudio.hint'), `<span id="cap-tab" data-probe>${sysAudioBadge(res)}</span>`)
    + (probeKind(res) === 'permission' ? `<div class="perm-help" id="cap-tab-help">${icon('info', 'icon icon-sm')}<span class="small"><strong>${t('settings.perm.howTo')}</strong> ${SYSAUDIO_PERM_GUIDE}</span></div>` : '');
}

/* Bản desktop: phím tắt toàn cục bắt đầu/dừng ghi (src/desktop/shortcut.ts, electron/shortcut.ts), dùng được cả khi app ở nền */
function globalShortcutHtml(row) {
  const c = shortcutCfg(), u = shortcutUi;
  const keys = (a: string) => `<span class="keys">${acceleratorKeys(a, IS_MAC).map(k => `<span class="kbd">${k}</span>`).join('')}</span>`;
  const ctl = u.capturing
    ? `<span class="od-row" style="--od-gap:8px"><span class="small" role="status">${t('settings.shortcut.waiting')}</span><button class="btn btn-sm btn-ghost" data-action="shortcut-cancel">${t('common.cancel')}</button></span>`
    : `<span class="od-row" style="--od-gap:8px">${c.enabled ? keys(c.accelerator) : `<span class="small muted">${t('settings.shortcut.off')}</span>`}<button class="btn btn-sm" data-action="shortcut-record" ${u.busy ? 'aria-disabled="true"' : ''}>${t('settings.shortcut.change')}</button><button class="btn btn-sm btn-ghost" data-action="shortcut-reset" ${u.busy || (c.enabled && c.accelerator === DEFAULT_SHORTCUT) ? 'aria-disabled="true"' : ''}>${t('settings.shortcut.reset')}</button></span>`;
  return `<div class="settings-row"><label class="switch"><input type="checkbox" data-action="shortcut-toggle" ${c.enabled ? 'checked' : ''} ${u.busy ? 'disabled' : ''}><span class="track"></span><span class="sw-text"><strong>${t('settings.shortcut.globalTitle')}</strong><span>${t('settings.shortcut.globalHint')}</span></span></label></div>`
    + row(t('settings.shortcut.comboTitle'), IS_MAC ? t('settings.shortcut.comboHintMac') : t('settings.shortcut.comboHintOther'), ctl)
    + `<p class="small" id="shortcut-status" role="status" style="color:var(--danger,#c0392b)" ${u.error ? '' : 'hidden'}>${esc(u.error)}</p>`;
}

const shortcuts = (): [string, string[]][] => [[t('settings.keys.newNote'), ['N']], [t('settings.keys.palette'), ['Ctrl', 'K']], [t('settings.keys.record'), ['R']], [t('settings.keys.mark'), ['M']], [t('settings.keys.summarize'), ['Ctrl', 'Enter']], [t('settings.keys.chat'), ['C']], [t('settings.keys.jump'), ['Ctrl', 'J']], [t('settings.keys.undoDelete'), ['Ctrl', 'Z']], [t('settings.keys.findTranscript'), ['Ctrl', 'F']], [t('settings.keys.editLine'), ['Enter']], [t('settings.keys.home'), ['G', 'H']], [t('settings.keys.notes'), ['G', 'N']], [t('settings.keys.tasks'), ['G', 'T']], [t('settings.keys.recordings'), ['G', 'R']], [t('common.aiModels'), ['G', 'A']], [t('settings.keys.showShortcuts'), ['?']], [t('settings.keys.closeDialog'), ['Esc']]];
function shortcutsHtml() { return `<ul class="shortcut-table">${shortcuts().map(([l, keys]) => `<li><span>${l}</span><span class="keys">${keys.map(k => `<span class="kbd">${k === 'Ctrl' ? MOD_LABEL : k}</span>`).join('')}</span></li>`).join('')}</ul>`; }
export function shortcutsModal() { openModal({ title: t('settings.nav.shortcuts'), body: shortcutsHtml(), foot: `<button class="btn btn-primary" data-action="close-modal">${t('common.close')}</button>` }); }

/* ---------- Quyền micro và thiết bị (phần trạng thái dùng chung ở src/recording/devices.ts) ---------- */
export async function refreshPermUI() {
  const st = await micPermState();
  const box = $('#perm-status'); if (box) setHtml(box, permBadge(st));
  const ask = $('#perm-ask'); if (ask) ask.hidden = st === 'granted' || st === 'unsupported' || st === 'denied';
  const help = $('#perm-help'); if (help) { help.hidden = !(st === 'denied' || st === 'unsupported'); const g = help.querySelector('[data-guide]'); if (g) g.textContent = st !== 'unsupported' ? browserGuide() : isDesktop() ? t('settings.perms.unsupportedDesktop') : t('settings.perms.unsupportedWeb'); }
  const sel = $('#mic-select'); if (sel) { await listMics(); setHtml(sel, micOptions(recCfg().micId)); }
}
/* Chỉ ghi khi nội dung khác, để gọi lại sau mỗi lần vẽ không thay node đang hiện */
function setHtml(el, html) { const tmp = document.createElement(el.tagName); tmp.innerHTML = html; if (tmp.innerHTML !== el.innerHTML) el.innerHTML = html; }
export async function fillStorage() {
  const els = $$('[data-storage]'); if (!els.length) return;
  let txt = isDesktop() ? t('settings.storage.unknownDesktop') : t('settings.storage.unknownWeb');
  try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); if (e.quota) txt = t('settings.storage.usage', { used: fmtBytes(e.usage || 0), free: fmtBytes(Math.max(0, e.quota - (e.usage || 0))) }); } } catch (e) { /* giữ câu mặc định */ }
  els.forEach(el => { if (el.textContent !== txt) el.textContent = txt; });
}

/* ---------- Chỉ trên máy: luồng dữ liệu và đồng ý ---------- */
export function enforceLocal() {
  const ai = aiCfg(); let moved = false;
  if (isCloud('stt', ai.stt.provider)) { ai.stt.provider = 'browser'; ai.stt.model = 'Mặc định'; ai.stt.endpoint = ''; moved = true; }
  if (isCloud('llm', ai.llm.provider)) { ai.llm.provider = 'ollama'; ai.llm.model = ''; ai.llm.endpoint = 'http://localhost:11434'; moved = true; }
  // Model Ollama chạy ở ollama.com (#92): bỏ chọn, ô model ở Model AI và hộp Tóm tắt nói lý do (privacy.blockedModel)
  const dropped = dropRemoteModels(state.settings);
  if (moved || dropped) { save(); toast(dropped ? t('settings.local.dropped', { model: esc(dropped), host: REMOTE_HOST_LABEL }) : t('settings.local.moved'), 'info', dropped ? 5000 : 3000); }
}
export async function askPersist(silent) {
  if (!navigator.storage || !navigator.storage.persist) { if (!silent) toast(t('settings.persist.unsupported'), 'error', 3500); return false; }
  let ok = false; try { ok = (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch (e) { ok = false; }
  privCfg().persistAsked = true; save();
  if (!silent) toast(ok ? t('settings.persist.ok') : t('settings.persist.denied'), ok ? 'success' : 'info', 5000);
  fillPermPanel(); return ok;
}
function runEnv() {
  // Desktop chạy từ file đóng gói: giao thức và địa chỉ trang không nói gì với người dùng
  if (isDesktop()) return [t('settings.env.desktop'), t('settings.env.desktopNote')];
  const pr = location.protocol;
  if (pr === 'file:') return [t('settings.env.file'), t('settings.env.fileNote')];
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return [t('settings.env.localhost'), t('settings.env.localhostNote')];
  if (pr === 'https:') return [t('settings.env.https'), t('settings.env.httpsNote')];
  return [t('settings.env.insecure'), t('settings.env.insecureNote')];
}
export async function fillPermPanel() {
  const set = (id, html) => { const el = $('#' + id); if (el) setHtml(el, html); };
  const b = (c, txt) => `<span class="badge ${esc(c)}">${txt}</span>`;
  if (!$('#cap-tab[data-probe]')) set('cap-tab', navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia ? (isDesktop() ? b('badge-done', t('settings.badge.recordsOnSource')) : b('badge-soon', t('settings.badge.askEach'))) : b('badge-raw', t('settings.badge.unsupported')));
  set('cap-wake', 'wakeLock' in navigator ? b('badge-done', t('settings.badge.autoOn')) : b('badge-raw', t('settings.badge.unsupported')));
  let persisted = false; try { persisted = !!(navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()); } catch (e) { /* bỏ qua */ }
  set('cap-persist', persisted ? b('badge-done', t('settings.badge.on')) : b('badge-soon', t('settings.badge.notOn')));
  const pb = $('#persist-ask'); if (pb) pb.hidden = persisted || !(navigator.storage && navigator.storage.persist);
  const ps = await packState(); const [pc, pt] = PACK_TEXT[ps] || PACK_TEXT.unknown;
  set('pack-status', b(pc, pt));
  const ib = $('#pack-install'); if (ib) ib.hidden = !(ps === 'downloadable');
}

/* ---------- Chính sách quyền riêng tư (hiện trong Cài đặt) ---------- */
export function policyItems() {
  const p = privCfg(); const days = recCfg().keepDays;
  return [
    [t('settings.policy.localTitle'), t('settings.policy.localBody')],
    [t('settings.policy.micTitle'), t('settings.policy.micBody')],
    [t('settings.policy.speechTitle'), p.cloudSpeech === 'always' ? t('settings.policy.speechAlways') : p.cloudSpeech === 'never' ? t('settings.policy.speechNever') : t('settings.policy.speechAsk')],
    [t('settings.policy.cloudTitle'), p.localOnly ? t('settings.policy.cloudLocked') : t('settings.policy.cloudOpen')],
    [t('settings.policy.keyTitle'), keysInKeychain() ? t('settings.policy.keyKeychain') : isDesktop() ? t('settings.policy.keyDesktop') : t('settings.policy.keyWeb')],
    [t('settings.policy.peopleTitle'), t('settings.policy.peopleBody')],
    [t('settings.policy.deleteTitle'), t(isDesktop() ? 'settings.policy.deleteDesktop' : 'settings.policy.deleteWeb', { days: days || 0 })],
  ];
}
function policyHtml() {
  return `<details class="policy" id="privacy-policy"><summary><span class="od-field od-fill"><strong>${t('settings.policy.title')}</strong><span>${state.settings.policyAccepted ? t('settings.policy.accepted', { date: new Date(state.settings.policyAccepted.at).toLocaleDateString(intlLocale()) }) : t('settings.policy.sub')}</span></span>${icon('chevron', 'icon icon-sm policy-chev')}</summary>
    <ol class="policy-list">${policyItems().map(([title, d]) => `<li><strong>${title}</strong><span>${d}</span></li>`).join('')}</ol>
    <div class="od-cluster" style="--od-gap:8px"><button class="btn btn-sm" data-action="policy-copy">${icon('copy', 'icon icon-sm')}${t('settings.policy.copy')}</button><button class="btn btn-sm btn-ghost" data-action="policy-download">${icon('download', 'icon icon-sm')}${t('settings.policy.download')}</button></div>
  </details>`;
}
export function policyText() { return t('settings.policy.textTitle') + '\n\n' + policyItems().map(([title, d], i) => `${i + 1}. ${title}: ${d}`).join('\n'); }

/* ---------- Thử mic thật trong Cài đặt ---------- */
export const micTest = { stream: null, ctx: null, raf: null };
export async function micTestToggle(btn) {
  const meter = $('#mic-meter');
  if (micTest.stream) { micTestStop(); btn.setAttribute('aria-pressed', 'false'); btn.innerHTML = `${icon('mic', 'icon icon-sm')}${t('settings.mic.testButton')}`; return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.isSecureContext) { toast(isDesktop() ? t('settings.mic.unavailableDesktop') : t('settings.mic.unavailableWeb'), 'error', 4500); return; }
  try { micTest.stream = await getMic(); perm.state = 'granted'; refreshPermUI(); }
  catch (e) { toast(micErrKind(e) === 'busy' ? t('settings.mic.busy') : t('settings.mic.blocked', { guide: browserGuide() }), 'error', 6000); refreshPermUI(); return; }
  const AC = window.AudioContext || (window as any).webkitAudioContext; micTest.ctx = new AC(); const an = micTest.ctx.createAnalyser(); an.fftSize = 512; micTest.ctx.createMediaStreamSource(micTest.stream).connect(an);
  const buf = new Uint8Array(an.fftSize); const bars = meter ? meter.children : [];
  const tick = () => { an.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; } const l = Math.min(1, Math.sqrt(s / buf.length) * 4); for (let i = 0; i < bars.length; i++) bars[i].style.transform = `scaleY(${Math.max(0.15, Math.min(1, l * (0.5 + (i % 4) * 0.18) + 0.1))})`; micTest.raf = requestAnimationFrame(tick); };
  tick(); btn.setAttribute('aria-pressed', 'true'); btn.innerHTML = `${icon('stop', 'icon icon-sm')}${t('settings.mic.stopTest')}`; toast(t('settings.mic.testToast'), 'info', 2500);
}
export function micTestStop() { cancelAnimationFrame(micTest.raf); if (micTest.stream) micTest.stream.getTracks().forEach(tr => tr.stop()); if (micTest.ctx) micTest.ctx.close().catch(() => {}); Object.assign(micTest, { stream: null, ctx: null, raf: null }); }

/** Cài đặt › Dữ liệu › Bản Markdown trong thư mục (#165, bản desktop): chọn, đổi, tắt; báo thư mục nằm trong dịch vụ đồng bộ đám mây */
function mdFolderRow(row: (title: string, hint: string, control: string) => string): string {
  const dir = mdFolderDir();
  if (!dir) return row(t('settings.data.mdTitle'), t('settings.data.mdHintOff'), `<button class="btn btn-sm" data-action="md-folder-pick">${icon('folder', 'icon icon-sm')}${t('settings.data.mdPick')}</button>`);
  const notes = [t('settings.data.mdHintOn', { dir: `<code class="md-dir">${esc(dir)}</code>` })];
  if (mdStatus.kind === 'missing' || mdStatus.kind === 'not-picked') notes.push(`<span class="md-warn">${t('settings.data.mdMissing')}</span>`);
  if (cloudFolder(dir)) notes.push(`<span class="md-cloud">${t('settings.data.mdCloud')}</span>`);
  return `<div data-md-folder>${row(t('settings.data.mdTitle'), notes.join('<br>'), `<span class="od-row" style="--od-gap:8px"><button class="btn btn-sm" data-action="md-folder-pick">${icon('folder', 'icon icon-sm')}${t('settings.data.mdChange')}</button><button class="btn btn-sm btn-ghost" data-action="md-folder-off">${t('settings.data.mdOff')}</button></span>`)}</div>`;
}

/** Cài đặt › Ghi âm và micro › Thư mục nhập tự động (#157, bản desktop): bật, đổi, tắt; báo thư mục mất, thiếu quyền, file còn lại */
function inboxRow(row: (title: string, hint: string, control: string) => string): string {
  const s = inbox.state; if (!s) { void loadInbox(); return ''; }
  const btn = (action: string, label: string, cls = '', ic = '') => `<button class="btn btn-sm ${esc(cls)}" data-action="${esc(action)}">${ic ? icon(ic, 'icon icon-sm') : ''}${label}</button>`;
  const ctl = (...b: string[]) => `<span class="od-cluster" style="--od-gap:8px">${b.join('')}</span>`;
  const mac = desktopOs() === 'darwin';
  if (!s.dir) return `<div data-inbox>${row(t('settings.inbox.title'), t('settings.inbox.hintOff'), ctl(s.icloud ? btn('inbox-icloud', t('settings.inbox.icloud'), '', 'folder') : '', btn('inbox-pick', t('settings.data.mdPick'), '', s.icloud ? '' : 'folder')))}</div>`;
  const notes = [t('settings.inbox.hintOn', { dir: `<code class="md-dir">${esc(s.dir)}</code>` })];
  if (s.status === 'missing') notes.push(`<span class="md-warn">${t('settings.inbox.missing')}</span>`);
  if (s.status === 'denied') notes.push(`<span class="md-warn">${t(mac ? 'settings.inbox.deniedMac' : 'settings.inbox.denied')}</span>`);
  if (s.status === 'ok' && s.icloud && cloudFolder(s.dir)) notes.push(t('settings.inbox.phone'));
  if (s.downloading) notes.push(t('settings.inbox.downloading', { count: s.downloading }));
  for (const b of s.bad.slice(0, 3)) notes.push(`<span class="md-warn">${t(`settings.inbox.bad.${b.kind}`, { file: esc(b.name) })}</span>`);
  if (s.bad.length > 3) notes.push(t('settings.inbox.badMore', { count: s.bad.length - 3 }));
  return `<div data-inbox>${row(t('settings.inbox.title'), notes.join('<br>'), ctl(btn('inbox-pick', t('settings.data.mdChange'), '', 'folder'), btn('inbox-off', t('settings.data.mdOff'), 'btn-ghost')))}</div>`;
}

/** Đồng hồ bộ nhớ ghi chú ở Cài đặt › Dữ liệu (#160): số ký tự localStorage đang dùng trên hạn mức đo được (STORAGE_LIMIT).
    Từ 90% thì thêm câu nhắc sao lưu và xoá bớt. Bản desktop đã chuyển ghi chú sang file (notesOnFiles, #194): mỗi ghi chú một file
    trong userData/notes, không có hạn mức chung, localStorage chỉ còn cài đặt; hàng này nói đúng điều đó kèm số ghi chú. */
export function storeMeterRow(row: (title: string, hint: string, control: string) => string): string {
  if (notesOnFiles()) return row(t('settings.data.storeTitle'), t('settings.data.storeFilesHint'), `<span class="small od-nowrap" data-store-files>${t('settings.data.storeFilesCount', { count: state.notes.length })}</span>`);
  const used = storageUsed();
  const pct = Math.min(100, Math.round(used / STORAGE_LIMIT * 100));
  const nf = new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const usage = t('settings.data.storeUsage', { used: nf.format(used / 1e6), limit: nf.format(STORAGE_LIMIT / 1e6), pct });
  const hint = pct >= 90 ? `${t('settings.data.storeHint')}. <span class="store-meter-warn" data-store-warn>${t('settings.data.storeAlmostFull')}</span>` : t('settings.data.storeHint');
  return row(t('settings.data.storeTitle'), hint, `<span class="store-meter" data-store-meter><meter min="0" max="${STORAGE_LIMIT}" low="${esc(String(Math.round(STORAGE_LIMIT * 0.7)))}" high="${esc(String(Math.round(STORAGE_LIMIT * 0.9)))}" optimum="0" value="${esc(String(Math.min(used, STORAGE_LIMIT)))}" aria-label="${esc(t('settings.data.storeTitle'))}"></meter><span class="small od-nowrap">${usage}</span></span>`);
}
