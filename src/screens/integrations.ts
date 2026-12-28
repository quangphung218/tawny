import { $, esc, icon } from '../core/dom';
import { toast } from '../core/toast';
import { failText, loadSends, sendAvailable, sends } from '../export/send-to';
import { t } from '../i18n';
import { closeModal, confirmModal, openModal } from '../overlays/modal';
import { bridge, type NotionTarget, type SendDoc, type SendPlace } from '../platform/bridge';

/* ---------- Cài đặt › Tích hợp (#155, bản desktop) ----------
   Webhook và token chỉ đi một chiều: từ ô nhập sang tiến trình chính. Ô nhập nằm trong hộp thoại nên vẽ lại Cài đặt không xoá chữ đang gõ. */
type Row = (title: string, hint: string, control: string) => string;
const btn = (action: string, label: string, o: { id?: string; cls?: string; ic?: string; sr?: string } = {}) => `<button class="btn btn-sm ${esc(o.cls || '')}" data-action="${esc(action)}"${o.id ? ` data-id="${esc(o.id)}"` : ''}>${o.ic ? icon(o.ic, 'icon icon-sm') : ''}${label}${o.sr ? `<span class="sr-only">: ${o.sr}</span>` : ''}</button>`;
const group = (...b: string[]) => `<span class="od-cluster" style="--od-gap:8px">${b.join('')}</span>`;
const warn = (s: string) => `<span class="md-warn">${s}</span>`;

export function integrationsHtml(row: Row): string {
  if (!sendAvailable()) return '';
  const s = sends.state; if (!s) void loadSends();
  const slack = s?.places.filter(p => p.kind === 'slack') || []; const notion = s?.places.find(p => p.kind === 'notion');
  const off = (p: SendPlace, name: string) => btn('dest-remove', t('send.disconnect'), { id: p.id, cls: 'btn-ghost', sr: name });
  const test = (p: SendPlace, name: string) => btn('dest-test', t('send.test'), { id: p.id, sr: name });
  const body = !s ? '' : !s.available ? `<p class="small muted">${t('send.noStore')}</p>` : [
    row('Slack', t('send.slack.hint'), btn('dest-slack', t(slack.length ? 'send.slack.more' : 'send.slack.connect'), { ic: 'plus' })),
    ...slack.map(p => (p.unreadable ? row('Slack', warn(t('send.slack.unreadable')), group(off(p, 'Slack'))) : row(esc(p.name), '', group(test(p, esc(p.name)), off(p, esc(p.name)))))),
    !notion ? row('Notion', t('send.notion.hint'), btn('dest-notion', t('send.notion.connect'), { ic: 'plus' }))
      : notion.unreadable ? row('Notion', warn(t('send.notion.unreadable')), group(btn('dest-notion', t('send.notion.again')), off(notion, 'Notion')))
        : row('Notion', [notion.target ? t('send.notion.to', { name: esc(notion.target.title || t('send.untitled')) }) : warn(t('send.notion.noTarget')), notion.name ? t('send.notion.workspace', { name: esc(notion.name) }) : ''].filter(Boolean).join(' '),
          group(btn('dest-pick', t(notion.target ? 'send.notion.change' : 'send.notion.choose'), { sr: 'Notion' }), notion.target ? test(notion, 'Notion') : '', off(notion, 'Notion'))),
  ].join('');
  return `<section class="card settings-section" id="s-integrations"><h2>${icon('send')}${t('send.nav')}</h2>${body}</section>`;
}

/* ---------- Hộp nối ---------- */
const field = (id: string, label: string, attrs: string) => `<div class="field" data-field="${esc(id)}"><label for="dest-${esc(id)}">${label}</label><input class="input" id="dest-${esc(id)}" name="${esc(id)}" autocomplete="off" spellcheck="false" ${attrs}><span class="error" role="alert">${icon('alert', 'icon icon-sm')}<span data-error></span></span></div>`;
function setError(form: HTMLFormElement, id: string, text: string) {
  const f = form.querySelector<HTMLElement>(`[data-field="${CSS.escape(id)}"]`)!; f.classList.toggle('has-error', !!text); f.querySelector('[data-error]')!.textContent = text;
}
const value = (form: HTMLFormElement, id: string) => (form.elements.namedItem(id) as HTMLInputElement).value.trim();
/** Hộp có một form; submit trả câu lỗi theo ô, hoặc null khi xong. Đang gọi mạng thì nút khoá. */
function formModal(title: string, steps: string, fields: string, ok: string, submit: (form: HTMLFormElement) => Promise<[string, string][] | null>) {
  openModal({
    title, body: `<form class="od-stack" style="--od-gap:16px" id="dest-form" novalidate><p class="small">${steps}</p>${fields}</form>`,
    foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn btn-primary" type="submit" form="dest-form">${icon('check')}${ok}</button>`,
    onOpen(root) {
      const form = root.querySelector<HTMLFormElement>('#dest-form')!; const go = root.querySelector<HTMLElement>('[form="dest-form"]')!; let busy = false;
      form.onsubmit = async () => {
        if (busy) return; busy = true; go.setAttribute('aria-disabled', 'true'); go.classList.add('is-loading');
        const errors = await submit(form); busy = false; go.removeAttribute('aria-disabled'); go.classList.remove('is-loading');
        if (!errors) return;
        form.querySelectorAll<HTMLElement>('[data-field]').forEach(f => setError(form, f.dataset.field!, errors.find(e => e[0] === f.dataset.field)?.[1] || ''));
        if (form.isConnected) form.querySelector<HTMLElement>('.has-error input')?.focus();
      };
    },
  });
}
function slackModal() {
  formModal(t('send.slack.connect'), t('send.slack.steps'), field('name', t('send.slack.name'), 'maxlength="60" placeholder="#marketing"') + field('url', t('send.slack.url'), 'type="password" placeholder="https://hooks.slack.com/services/…"'), t('send.slack.connect'), async form => {
    const name = value(form, 'name'); if (!name) return [['name', t('send.slack.nameMissing')]];
    const r = await bridge()!.send!.addSlack(value(form, 'url'), name);
    if ('kind' in r) return [['url', t(r.kind === 'duplicate' ? 'send.slack.duplicate' : r.kind === 'nostore' ? 'send.noStore' : 'send.slack.invalid')]];
    closeModal(); await loadSends(); toast(t('send.slack.added', { name: esc(name) }), 'success', 5000); return null;
  });
}
function notionModal() {
  formModal(t('send.notion.connect'), t('send.notion.steps'), field('token', t('send.notion.token'), 'type="password" placeholder="ntn_…"'), t('send.notion.connect'), async form => {
    const r = await bridge()!.send!.connectNotion(value(form, 'token'));
    if ('kind' in r) return r.kind === 'stopped' ? null : [['token', r.kind === 'invalid' ? t('send.notion.invalid') : failText('notion', r)]];
    await loadSends(); if (form.isConnected) pickModal(); return null;
  });
}
/** Chọn trang hay database đã chia sẻ với kết nối */
function pickModal() {
  let found: NotionTarget[] = []; let turn = 0;
  openModal({
    title: t('send.pick.title'),
    body: `<form class="dest-search" id="dest-search" role="search"><label class="sr-only" for="dest-q">${t('send.pick.search')}</label><input class="input" id="dest-q" name="q" type="search" autocomplete="off" placeholder="${t('send.pick.search')}"><button class="btn" type="submit">${icon('search', 'icon icon-sm')}${t('send.pick.go')}</button></form><div id="dest-found" aria-live="polite"></div>`,
    onOpen(root) {
      const form = root.querySelector<HTMLFormElement>('#dest-search')!; const out = root.querySelector<HTMLElement>('#dest-found')!;
      const search = async () => {
        const mine = ++turn; out.innerHTML = `<p class="small muted">${t('send.notion.checking')}</p>`;
        const r = await bridge()!.send!.searchNotion(value(form, 'q')); if (mine !== turn || !out.isConnected) return;
        if ('kind' in r) { out.innerHTML = `<p class="small md-warn">${failText('notion', r)}</p>`; return; }
        found = r.found;
        out.innerHTML = found.length ? `<ul class="dest-list" aria-label="${t('send.pick.list')}">${found.map((x, i) => `<li><button type="button" class="btn btn-ghost" data-i="${esc(i)}"><span>${esc(x.title || t('send.untitled'))}</span><span class="small muted">${t(x.type === 'page' ? 'send.pick.page' : 'send.pick.database')}</span></button></li>`).join('')}</ul>` : `<p class="small">${t('send.pick.none')}</p>`;
      };
      form.onsubmit = () => { void search(); };
      out.onclick = async e => {
        const b = (e.target as Element).closest<HTMLElement>('[data-i]'); const x = b && found[Number(b.dataset.i)]; if (!x) return;
        if (!await bridge()!.send!.setTarget(x)) return;
        closeModal(); await loadSends(); toast(t('send.pick.done', { name: esc(x.title || t('send.untitled')) }), 'success', 4000);
      };
      void search();
    },
  });
}

/** Nội dung gửi thử: cùng dạng với biên bản thật */
const testDoc = (): SendDoc => ({ title: t('send.test.title'), meta: [], people: [], when: null, sections: [{ kind: 'text', title: 'Tawny', items: [t('send.test.body')] }] });
async function sendTest(p: SendPlace) {
  toast(t('send.testing'), 'info', 2000);
  const r = await bridge()!.send!.test(p.id, testDoc());
  if (!('kind' in r)) toast(p.kind === 'slack' ? t('send.test.slackOk', { name: esc(p.name) }) : t('send.test.notionOk'), 'success', 5000);
  else if (r.kind !== 'stopped') toast(failText(p.kind, r), 'error', 9000);
}
export async function onDestClick(el: HTMLElement) {
  if (!sendAvailable()) return;
  switch (el.dataset.action) {
    case 'dest-slack': slackModal(); return;
    case 'dest-notion': notionModal(); return;
    case 'dest-pick': pickModal(); return;
  }
  const p = sends.state?.places.find(x => x.id === el.dataset.id); if (!p) return;
  if (el.dataset.action === 'dest-test') { await sendTest(p); return; }
  const name = p.kind === 'notion' ? 'Notion' : p.unreadable ? 'Slack' : p.name;
  confirmModal({ title: t('send.remove.title', { name: esc(name) }), text: t('send.remove.text'), okLabel: t('send.disconnect'), danger: true, async onOk() {
    const gone = await bridge()!.send!.remove(p.id).catch(() => false); await loadSends();
    if (gone === true) toast(t('send.removed', { name: esc(name) }), 'info', 3000); else toast(t('send.removeFailed', { name: esc(name) }), 'error', 9000);
    if (!document.activeElement || document.activeElement === document.body) $('#view')?.focus();
  } });
}
