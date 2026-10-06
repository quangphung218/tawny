import { aiCfg } from '../config/ai';
import { privCfg } from '../config/privacy';
import { icon } from '../core/dom';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { closeModal, openModal } from '../overlays/modal';
import { mascot } from '../shell/widgets';
import { SpeechRec, speechLang } from './speech';

/* ---------- Gói nhận dạng trên máy của Chrome, hỏi gửi âm thanh lên Google ---------- */
export async function packState() {
  if (!SpeechRec) return 'none';
  if (!SpeechRec.available) return 'unknown';
  try { return await SpeechRec.available({ langs: [speechLang()], processLocally: true }); } catch (e) { return 'unavailable'; }
}
export const PACK_TEXT = { available: ['badge-done', 'Đã có trên máy'], downloadable: ['badge-soon', 'Chưa tải'], downloading: ['badge-soon', 'Đang tải'], unavailable: ['badge-raw', 'Chưa hỗ trợ'], unknown: ['badge-later', 'Trình duyệt chưa hỗ trợ'], none: ['badge-raw', 'Không có nhận dạng'] };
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
    const r = await choiceModal({ title: 'Tải gói nhận dạng về máy?', dismiss: 'skip',
      body: `<div class="od-row-top" style="--od-gap:16px">${mascot('listening', 'mascot-sm')}<div class="od-stack" style="--od-gap:8px"><p>Chrome nhận dạng được ${speechLang() === 'vi-VN' ? 'tiếng Việt' : 'tiếng Anh'} ngay trên máy sau khi tải gói ngôn ngữ một lần.</p><p class="small muted">Sau khi tải, âm thanh không rời khỏi máy.</p></div></div>`,
      foot: `<button class="btn" data-action="choice" data-value="skip">Bỏ qua</button><button class="btn btn-primary" data-action="choice" data-value="install">${icon('download', 'icon icon-sm')}Tải về</button>` });
    if (r === 'install') { toast('Đang tải gói nhận dạng…', 'info', 3000); if (await installPack()) { toast('Đã tải xong. Lời thoại sẽ chạy trên máy.'); return 'local'; } toast('Chưa tải được gói nhận dạng.', 'error', 3500); }
  }
  const p = privCfg();
  if (p.cloudSpeech === 'always') return 'cloud';
  if (p.cloudSpeech === 'never') { toast('Máy chưa có nhận dạng giọng nói. Mình dùng lời thoại mẫu, file ghi âm vẫn là thật.', 'info', 4500); return 'sample'; }
  const r = await choiceModal({ title: 'Gửi âm thanh lên Google để có lời thoại?',
    body: `<div class="od-stack" style="--od-gap:12px"><p>Máy này chưa nhận dạng được giọng nói ngay trên máy. Chrome có thể gửi âm thanh lên máy chủ Google để chuyển thành chữ trong lúc ghi.</p>
      <ul class="perm-list"><li>${icon('mic', 'icon icon-sm')}<span>File ghi âm vẫn chỉ lưu trên máy này.</span></li><li>${icon('globe', 'icon icon-sm')}<span>Phần âm thanh dùng để nhận dạng sẽ đi qua máy chủ Google.</span></li><li>${icon('settings', 'icon icon-sm')}<span>Đổi lựa chọn lúc nào cũng được ở Cài đặt › Lời thoại.</span></li></ul></div>`,
    foot: `<button class="btn" data-action="choice" data-value="sample">Dùng lời thoại mẫu</button><button class="btn" data-action="choice" data-value="always">Luôn cho phép</button><button class="btn btn-primary" data-action="choice" data-value="once">Cho phép lần này</button>` });
  if (r === 'always') { p.cloudSpeech = 'always'; save(); return 'cloud'; }
  return r === 'once' ? 'cloud' : 'sample';
}
