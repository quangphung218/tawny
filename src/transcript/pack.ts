import { aiCfg } from '../config/ai';
import { privCfg } from '../config/privacy';
import { icon } from '../core/dom';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { closeModal, openModal } from '../overlays/modal';
import { mascot } from '../shell/widgets';
import { SpeechRec, speechLang } from './speech';
import { t } from '../i18n';

/* ---------- Gói nhận dạng trên máy của Chrome, hỏi gửi âm thanh lên Google ---------- */
export async function packState() {
  if (!SpeechRec) return 'none';
  if (!SpeechRec.available) return 'unknown';
  try { return await SpeechRec.available({ langs: [speechLang()], processLocally: true }); } catch (e) { return 'unavailable'; }
}
/* Getter: chữ tính lúc đọc nên đổi ngôn ngữ là áp ngay; hình giữ như cũ (src/screens/settings.ts đọc [class, chữ]) */
export const PACK_TEXT = {
  get available() { return ['badge-done', t('transcript.pack.available')]; }, get downloadable() { return ['badge-soon', t('transcript.pack.downloadable')]; },
  get downloading() { return ['badge-soon', t('transcript.pack.downloading')]; }, get unavailable() { return ['badge-raw', t('transcript.pack.unavailable')]; },
  get unknown() { return ['badge-later', t('transcript.pack.unknown')]; }, get none() { return ['badge-raw', t('transcript.pack.none')]; },
};
export async function installPack() {
  if (!SpeechRec || !SpeechRec.install) return false;
  try { return !!(await SpeechRec.install({ langs: [speechLang()], processLocally: true })); } catch (e) { return false; }
}
let modalChoice = null;
function choiceModal(opts) {
  return new Promise(resolve => {
    modalChoice = v => { modalChoice = null; resolve(v); };
    openModal({ ...opts, onClose() { if (modalChoice) modalChoice(opts.dismiss || 'sample'); } });
  });
}
/** Nút data-action="choice" trong hộp thoại của choiceModal (gọi từ bộ lắng nghe click). */
export function pickChoice(value) { if (modalChoice) { const f = modalChoice; modalChoice = null; closeModal(true); f(value); } }
export async function resolveSpeech() {
  if (aiCfg().stt.provider !== 'browser' || !SpeechRec) return 'sample';
  let st = await packState();
  if (st === 'available') return 'local';
  if (st === 'downloadable' || st === 'downloading') {
    const r = await choiceModal({ title: t('transcript.pack.askTitle'), dismiss: 'skip',
      body: `<div class="od-row-top" style="--od-gap:16px">${mascot('listening', 'mascot-sm')}<div class="od-stack" style="--od-gap:8px"><p>${t('transcript.pack.askBody', { lang: speechLang() === 'vi-VN' ? t('transcript.pack.langVi') : t('transcript.pack.langEn') })}</p><p class="small muted">${t('transcript.pack.askPrivacy')}</p></div></div>`,
      foot: `<button class="btn" data-action="choice" data-value="skip">${t('common.skip')}</button><button class="btn btn-primary" data-action="choice" data-value="install">${icon('download', 'icon icon-sm')}${t('transcript.pack.download')}</button>` });
    if (r === 'install') { toast(t('transcript.pack.installing'), 'info', 3000); if (await installPack()) { toast(t('transcript.pack.installed')); return 'local'; } toast(t('transcript.pack.installFail'), 'error', 3500); }
  }
  const p = privCfg();
  if (p.cloudSpeech === 'always') return 'cloud';
  if (p.cloudSpeech === 'never') { toast(t('transcript.pack.never'), 'info', 4500); return 'sample'; }
  const r = await choiceModal({ title: t('transcript.cloud.title'),
    body: `<div class="od-stack" style="--od-gap:12px"><p>${t('transcript.cloud.body')}</p>
      <ul class="perm-list"><li>${icon('mic', 'icon icon-sm')}<span>${t('transcript.cloud.local')}</span></li><li>${icon('globe', 'icon icon-sm')}<span>${t('transcript.cloud.google')}</span></li><li>${icon('settings', 'icon icon-sm')}<span>${t('transcript.cloud.change')}</span></li></ul></div>`,
    foot: `<button class="btn" data-action="choice" data-value="sample">${t('transcript.cloud.sample')}</button><button class="btn" data-action="choice" data-value="always">${t('transcript.cloud.always')}</button><button class="btn btn-primary" data-action="choice" data-value="once">${t('transcript.cloud.once')}</button>` });
  if (r === 'always') { p.cloudSpeech = 'always'; save(); return 'cloud'; }
  return r === 'once' ? 'cloud' : 'sample';
}
