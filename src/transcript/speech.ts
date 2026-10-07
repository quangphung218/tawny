import { isDesktop } from '../config/platform';
import { $ } from '../core/dom';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { save } from '../data/save';
import { media } from '../recording/capture';
import { appendLine, scheduleLine } from '../recording/live';
import { render } from '../router';

/* ---------- Nhận dạng giọng nói của trình duyệt (Web Speech) ---------- */
// Electron có webkitSpeechRecognition nhưng không nhận dạng được (không có dịch vụ của Google): bản desktop coi như không có.
export const SpeechRec = isDesktop() ? null : (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
export function speechLang() { return state.settings.language === 'en' ? 'en-US' : 'vi-VN'; }

export function speechStart(n, local) {
  try {
    const sr = new SpeechRec(); media.sr = sr; media.srOn = true;
    sr.lang = speechLang(); sr.continuous = true; sr.interimResults = true; if (local && 'processLocally' in sr) sr.processLocally = true;
    sr.onresult = ev => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i]; const text = r[0].transcript.trim(); if (!text) continue;
        if (r.isFinal) { const words = text.split(/\s+/).length; appendLine(n, [rec.speaker || 'me', text.charAt(0).toUpperCase() + text.slice(1), Math.max(0, rec.seconds - Math.round(words / 2.5))]); }
        else interim += text + ' ';
      }
      const el = $('#t-interim'); if (el) el.textContent = interim.trim();
    };
    sr.onerror = ev => { if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed' || ev.error === 'network' || ev.error === 'language-not-supported') { media.srOn = false; n.tsource = 'model-sample'; save(); toast('Trình duyệt không nhận dạng được giọng nói lúc này. Mình chuyển sang lời thoại mẫu, file ghi âm vẫn được lưu.', 'info', 4500); scheduleLine(); render(); } };
    sr.onend = () => { if (media.srOn && rec.active && !rec.paused) { try { sr.start(); } catch (e) { /* đang chạy */ } } };
    sr.start();
  } catch (e) { media.srOn = false; n.tsource = 'model-sample'; save(); scheduleLine(); }
}
export function speechStop() { media.srOn = false; if (media.sr) { try { media.sr.stop(); } catch (e) { /* đã dừng */ } } }
