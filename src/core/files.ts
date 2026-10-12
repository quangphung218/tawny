import { toast } from './toast';

/* ---------- Tải file, sao chép ---------- */
export function download(name, content, type = 'text/markdown') { const blob = new Blob([content], { type: type + ';charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
export function slug(s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
export async function copyText(text, okMsg?) { try { await navigator.clipboard.writeText(text); toast(okMsg || 'Đã sao chép vào clipboard.'); } catch (e) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { if (!document.execCommand('copy')) throw new Error('execCommand copy'); toast(okMsg || 'Đã sao chép vào clipboard.'); } catch (err) { toast('Trình duyệt chặn sao chép. Hãy chọn chữ và sao chép tay.', 'error'); } ta.remove(); } }
/** Sao chép cả HTML lẫn chữ thường (nơi dán chọn bản hợp); clipboard không nhận HTML thì chỉ chép chữ thường. */
export async function copyRich(html, text, okMsg?) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
    toast(okMsg || 'Đã sao chép vào clipboard.');
  } catch (e) { await copyText(text, okMsg); }
}
export function downloadBlob(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800); }
