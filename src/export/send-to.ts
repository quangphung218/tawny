import { isDesktop } from '../config/platform';
import { esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { save, saved } from '../data/save';
import { anyNote } from '../data/trash';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { confirmModal } from '../overlays/modal';
import { bridge, type SendFail, type SendPlace, type SendState } from '../platform/bridge';
import { render, settingsHome } from '../router';
import { sendDoc } from './send-doc';
import type { ShareOptions } from './share-page';
import { hasQuotes } from './share-parts';

/* ---------- Gửi biên bản tới Slack, Notion (#155, chỉ bản desktop) ----------
   Renderer chỉ biết tên nơi nhận. Webhook, token và mọi lời gọi mạng ở tiến trình chính (electron/send.ts). Mở bảng hay mở Cài đặt chỉ
   hỏi tiến trình chính, không gọi mạng. "Đã gửi" chỉ hiện khi tiến trình chính trả ok, tức là mọi yêu cầu đều nhận 2xx. */

export const sends: { state: SendState | null } = { state: null };
export const sendAvailable = () => isDesktop() && !!bridge()?.send;
let loading: Promise<void> | null = null;
/** Đọc lại danh sách nơi nhận; Cài đặt đang mở thì vẽ lại khi danh sách đổi */
export function loadSends(): Promise<void> {
  const api = bridge()?.send; if (!api) return Promise.resolve();
  return loading ||= api.state().then(s => { const was = JSON.stringify(sends.state); sends.state = s; if (JSON.stringify(s) !== was && settingsHome()) render(); }, () => {}).finally(() => { loading = null; });
}

const SERVICE = { slack: 'Slack', notion: 'Notion' } as const;
/** Tên nơi nhận, đã escape. Ghi chú đã có trang Notion thì là nơi chứa trang đó. */
export function placeName(p: SendPlace, n?: Note): string {
  if (p.kind === 'slack') return t('send.place.slack', { name: esc(p.name) });
  const target = (n && linkOf(n)?.target) || p.target; return t('send.place.notion', { name: esc(target?.title || t('send.untitled')) });
}
/** Trang Notion đã gửi; lần tạo chưa rõ kết quả (page rỗng) không tính */
const linkOf = (n: Note) => (n.links?.notion?.page ? n.links.notion : null);
/** Link nằm trong ghi chú nên file sao lưu của người khác đổi được: chỉ mở trang của Notion */
export function pageUrl(raw: unknown): string { try { const u = new URL(String(raw)); return u.protocol === 'https:' && /(^|\.)notion\.(so|com|site)$/.test(u.hostname) ? u.href : ''; } catch { return ''; } }

let active = 0;
/** Đang gửi: khôi phục bản sao lưu phải chờ, vì link trang Notion sẽ ghi vào ghi chú (screens/restore.ts) */
export const sendingNow = () => active > 0;

export function failText(kind: SendPlace['kind'], f: SendFail): string {
  const service = SERVICE[kind]; const slack = kind === 'slack';
  const main = (() => {
    switch (f.kind) {
      case 'auth': return t(slack ? 'send.fail.slackAuth' : 'send.fail.notionAuth');
      case 'forbidden': return t(slack ? 'send.fail.slackForbidden' : 'send.fail.notionForbidden');
      case 'missing': case 'page': return t(slack ? 'send.fail.slackMissing' : 'send.fail.notionMissing');
      case 'archived': return slack ? t('send.fail.slackArchived') : t('send.fail.bad', { service, status: f.status || '' });
      case 'unsure': return t(slack ? 'send.fail.slackUnsure' : 'send.fail.notionUnsure');
      case 'target': return t('send.fail.target');
      case 'notarget': return t('send.fail.notarget');
      case 'nokey': return t('send.fail.nokey', { service });
      case 'rate': return t('send.fail.rate', { service });
      case 'net': return t('send.fail.net', { service });
      case 'server': return t('send.fail.server', { service });
      case 'unsaved': return t('send.fail.unsaved');
      case 'running': return t('send.fail.running');
      case 'nostore': return t('send.noStore');
      default: return t('send.fail.bad', { service, status: f.status || f.kind });
    }
  })();
  // Notion "unsure" đã nói gửi lại thì làm tiếp
  const part = !f.partial ? '' : slack ? t('send.fail.slackPart', { done: f.done || 0, total: f.total || 0 }) : f.kind === 'unsure' ? '' : t('send.fail.notionPart');
  return part ? `${main} ${part}` : main;
}

/** Gửi; báo kết quả bằng toast vì bảng có thể đã đóng. onFail: bảng còn mở thì hiện câu lỗi trong bảng, toast sẽ che nút gửi lại.
    Trả true khi mọi yêu cầu đều nhận 2xx. */
export async function sendMinutes(n: Note, o: ShareOptions, p: SendPlace, how: { confirm: boolean; fresh?: boolean }, onFail: (text: string) => void = s => { toast(s, 'error', 9000); }): Promise<boolean> {
  const api = bridge()?.send; if (!api) return false;
  const doc = sendDoc(n, o); active++; const r = await api.run({ id: p.id, note: n.id, doc, link: p.kind === 'notion' ? n.links?.notion || null : null, ...how }).catch((): SendFail => ({ ok: false, kind: 'unsure' })).finally(() => { active--; });
  void loadSends();
  if (!('kind' in r)) {
    const url = pageUrl(r.url); const place = placeName(p, anyNote(n.id) || n);
    toast([t(r.updated ? 'send.done.updated' : 'send.done.sent', { place }), r.kept ? t('send.done.kept', { count: r.kept }) : '', r.updated && o.redact ? t('send.done.keptNames') : '', url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${t('send.to.open')}</a>` : ''].filter(Boolean).join(' '), 'success', url ? 8000 : 4000);
    return true;
  }
  if (r.kind === 'stopped') return false; // người dùng vừa ngắt nơi nhận hay xoá toàn bộ
  if (r.kind === 'page' && p.target) {
    confirmModal({ title: t('send.gone.title'), text: t('send.gone.text', { name: esc(p.target.title || t('send.untitled')) }), okLabel: t('send.gone.ok'), onOk() { void sendMinutes(n, o, p, { confirm: true, fresh: true }); } });
    return false;
  }
  // Ghi chú bị xoá hẳn trong lúc gửi: không còn chỗ lưu link trang, không phải lỗi ổ đĩa
  onFail(r.kind === 'unsaved' && !anyNote(n.id) ? t('send.fail.noteGone') : failText(p.kind, r));
  return false;
}

/* ---------- Phần gửi trong bảng Chọn phần đưa vào ---------- */
/** ask: nơi nhận đang chờ xác nhận lần đầu. busy: nơi đang gửi. fail: câu lỗi của lần gửi vừa rồi. */
export function sendToHtml(n: Note, o: ShareOptions, ask: string, busy: string, fail = ''): string {
  const s = sends.state; if (!sendAvailable() || !s) return '';
  const link = linkOf(n); const places = s.places.filter(p => !p.unreadable && (p.kind === 'slack' || p.target || link));
  if (!places.length) return s.available ? `<a class="small" href="#/settings#integrations">${t('send.connectLink')}</a>` : '';
  // Lần gửi trước dừng giữa chừng, kể cả vì app tắt
  const last = n.links?.notion; const unfinished = !busy && !fail && last && (!last.page || last.pending?.length) ? `<p class="small muted">${t('send.to.unfinished')}</p>` : '';
  const noFiles = o.images || o.audio ? `<p class="small muted">${t('send.to.noFiles')}</p>` : '';
  const asking = places.find(p => p.id === ask);
  if (asking) {
    const parts = [t('send.ask.head'), ...([['summary', 'exporter.share.summary', !!n.enhanced], ['quotes', 'exporter.share.quotes', o.summary && hasQuotes(n)], ['transcript', 'exporter.transcript', !!n.transcript.length], ['notes', 'exporter.myNotes', !!n.raw.trim()], ['filed', 'exporter.share.filed', true]] as const).filter(([k, , has]) => o[k] && has).map(([, label]) => t(label).toLocaleLowerCase())].join(', ');
    return `<div class="send-ask" role="group" aria-labelledby="send-ask-title"><strong id="send-ask-title">${t('send.ask.title', { place: placeName(asking, n) })}</strong><p class="small">${t(asking.kind === 'slack' ? 'send.ask.slack' : 'send.ask.notion', { parts })}${o.redact ? ` ${t('send.ask.redacted')}` : ''}</p>${noFiles}
      <div class="send-acts"><button type="button" class="btn" data-to-back>${t('common.cancel')}</button><button type="button" class="btn btn-primary" data-to-go="${esc(asking.id)}">${icon('send', 'icon icon-sm')}<span>${t('send.ask.go')}</span></button></div></div>`;
  }
  const url = link ? pageUrl(link.url) : '';
  return `<div class="send-to" role="group" aria-label="${t('send.to.label')}">${places.map(p => `<button type="button" class="btn" data-to="${esc(p.id)}" aria-disabled="${busy ? 'true' : 'false'}">${icon('send', 'icon icon-sm')}<span>${busy === p.id ? t('send.to.sending') : t(p.kind === 'notion' && link ? 'send.to.update' : 'send.to.send', { place: placeName(p, n) })}</span></button>`).join('')}${url ? `<a class="small" href="${esc(url)}" target="_blank" rel="noopener">${t('send.to.open')}</a>` : ''}</div>${fail ? `<p class="small send-fail" role="alert">${fail}</p>` : unfinished}${noFiles}`;
}

/** Lúc mở app: nghe link trang Notion do tiến trình chính báo, và báo nơi nhận không giải mã được nữa */
export function initSends() {
  const api = bridge()?.send; if (!sendAvailable() || !api) return;
  api.onLink(async (id, link) => {
    const n = anyNote(id); if (!n) return false;
    if (link) n.links = { ...n.links, notion: link }; else delete n.links;
    return save() && saved();
  });
  void loadSends().then(() => {
    const bad = [...new Set((sends.state?.places || []).filter(p => p.unreadable).map(p => SERVICE[p.kind]))];
    if (bad.length) toast(t('send.unreadableNotice', { names: bad.join(', ') }), 'error', 12000);
  });
}
