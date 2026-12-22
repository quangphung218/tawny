import { onSaved, save } from '../data/save';
import { APP_NAME, getLocale, isLocale, onLocaleChange, setLocale, t, type Locale } from '../i18n';
import { bridge } from '../platform/bridge';
import { render } from '../router';
import { rec, state } from './state';

/* ---------- Đổi ngôn ngữ giao diện (Cài đặt › Language) ----------
   Lưu vào settings.uiLang, đổi locale, vẽ lại toàn app (render() so khác DOM nên ô đang gõ ở màn Cài đặt giữ chữ),
   báo tiến trình chính để menubar, popup họp và hộp thoại đổi theo.
   Ngôn ngữ cuộc họp đổi theo khi người dùng chưa tự chọn (settings.languageFollowsUi, #318). */
export function changeUiLang(l: string) {
  if (!isLocale(l)) return;
  const st = state.settings; st.uiLang = l;
  // Đang ghi: mỗi đoạn lời thoại trực tiếp đọc lại settings.language, đổi ngay thì nửa sau cuộc họp bị chép sai ngôn ngữ
  if (st.languageFollowsUi) { if (rec.active) st.languageHeld = rec.noteId || ''; else if (st.languageHeld === undefined) st.language = l; }
  save();
  setLocale(l);
}
/** Đổi nốt ngôn ngữ cuộc họp đã hoãn vì lúc đổi giao diện đang ghi (settings.languageHeld). Chờ tới khi bản ghi đó dừng và có lời thoại;
    bắt đầu bản ghi mới (newRecording) thì đổi luôn. Gọi sau mỗi lần lưu, lúc dừng ghi và lúc bắt đầu ghi. */
export function followUiLang(o: { newRecording?: boolean } = {}) {
  const st = state.settings; const held = st.languageHeld;
  if (held === undefined || rec.active) return;
  if (!o.newRecording && state.notes.find(n => n.id === held)?.tsource === 'whisper-pending') return;
  delete st.languageHeld;
  if (st.uiLang) st.language = st.uiLang;
  save();
}

/** Phần tĩnh của index.html (tiêu đề trang, nút ở thanh trên di động): data-i18n / data-i18n-label giữ key */
export function applyDocText() {
  if (typeof document === 'undefined') return;
  document.title = t('shell.docTitle', { app: APP_NAME });
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n as any, { app: APP_NAME }); });
  document.querySelectorAll<HTMLElement>('[data-i18n-label]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nLabel as any, { app: APP_NAME })); });
}

/** Báo ngôn ngữ cho tiến trình chính (bản desktop) */
function tellMain(l: Locale) { bridge()?.locale?.set(l); }

/** Vẽ lại mà giữ chữ đang gõ dở: ô nhập có id mà giá trị khác giá trị ban đầu (Tên hiển thị, Câu thông báo ở màn Cài đặt
    chưa bấm Lưu) được gán lại sau khi vẽ, vì vẽ lại theo ngôn ngữ mới đặt lại value của ô */
function keepTyping(draw: () => void) {
  const dirty = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('#view input[id], #view textarea[id]')]
    .filter(el => el.type !== 'checkbox' && el.type !== 'radio' && el.value !== el.defaultValue).map(el => [el.id, el.value] as const);
  draw();
  for (const [id, v] of dirty) { const el = document.getElementById(id) as HTMLInputElement | null; if (el && el.value !== v) el.value = v; }
}

/** Gọi một lần lúc khởi động: áp chữ tĩnh, báo tiến trình chính, rồi theo dõi mỗi lần đổi */
export function initLocale() {
  applyDocText(); tellMain(getLocale());
  onLocaleChange(l => { applyDocText(); tellMain(l); keepTyping(render); });
  onSaved(() => followUiLang());
}
