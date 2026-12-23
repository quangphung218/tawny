import { $$, esc } from '../core/dom';
import { fmtDate } from '../core/format';
import { ui } from '../core/state';
import { personPage, type PersonPage } from '../data/people';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { mascot, noteRow } from '../shell/widgets';
import { taskCheck } from './tasks';

/* =====================================================================
   TRANG CỦA MỘT NGƯỜI (#313), #/person/<khoá>: việc còn mở, quyết định, các cuộc họp chung. Vào từ menu tên người nói trong
   lời thoại và từ ⌘K; không có mục ở thanh bên (#189). Dữ liệu: data/people.ts, tính lại mỗi lần vẽ.
   ===================================================================== */
/** Số dòng mỗi phần vẽ lúc đầu; Xem thêm vẽ thêm từng trang, như màn Việc cần làm (#138) */
export const PERSON_PAGE = 30;
type Part = 'tasks' | 'decisions' | 'meetings';
const keyOf = (arg: string) => { try { return decodeURIComponent(arg.split('?')[0]); } catch { return ''; } };
export function personTitle(arg: string): string { return personPage(keyOf(arg))?.name || t('person.notFound.title'); }

/** Link tới cuộc họp, mở ở tab Tóm tắt (events/click.ts open-summary): việc và quyết định nằm ở đó */
const summaryLink = (n: Note, cls: string, inner: string) => `<a class="${esc(cls)}" href="#/note/${esc(n.id)}" data-action="open-summary">${inner}</a>`;
const from = (n: Note) => `${esc(n.title || t('editor.titlePlaceholder'))} · ${fmtDate(n.date)}`;

export function renderPerson(arg: string) {
  const key = keyOf(arg); const p = personPage(key);
  if (!p) return `<section class="screen note-missing"><div class="empty">${mascot('sleep')}<h3>${t('person.notFound.title')}</h3><p>${t('person.notFound.body')}</p><a class="btn btn-primary" href="#/notes">${t('editor.notFound.back')}</a></div></section>`;
  // Sang người khác thì về trang đầu; tick một việc (vẽ lại cùng người) thì giữ số dòng
  if (!ui.personPage || ui.personPage.key !== key) ui.personPage = { key, tasks: PERSON_PAGE, decisions: PERSON_PAGE, meetings: PERSON_PAGE };
  const part = <T>(id: Part, all: T[], list: (shown: T[]) => string) => {
    const shown = all.slice(0, ui.personPage[id]); const more = all.length - shown.length;
    return `<section class="person-part" aria-labelledby="person-${esc(id)}"><div class="section-title"><h2 id="person-${esc(id)}">${t(`person.${id}`)}</h2>${all.length ? `<span class="chip-count">${all.length}</span>` : ''}</div>
      ${all.length ? list(shown) : `<p class="muted">${t(`person.${id}.empty`)}</p>`}
      ${more > 0 ? `<div class="notes-more"><button class="btn" data-action="person-more" data-value="${esc(id)}">${t('person.more', { count: Math.min(more, PERSON_PAGE) })}</button></div>` : ''}</section>`;
  };
  return `<section class="screen person" aria-labelledby="person-title" data-view="${esc(key)}|${esc([ui.personPage.tasks, ui.personPage.decisions, ui.personPage.meetings].join())}">
    <div class="screen-head"><div class="od-stack"><span class="eyebrow">${t('person.count', { count: p.meetings.length })}</span><h1 id="person-title">${esc(p.name)}</h1>${p.meetings.length ? `<p class="muted">${t('person.last', { date: fmtDate(p.meetings[0].date) })}</p>` : ''}</div></div>
    ${part('tasks', p.tasks, rows => `<ul class="list">${rows.map(({ note, action, index }) => `<li class="task-row"><div class="od-field od-fill">${taskCheck(note, action, index)}${summaryLink(note, 'person-from small', from(note))}</div></li>`).join('')}</ul>`)}
    ${part('decisions', p.decisions, (rows: PersonPage['decisions']) => `<div class="list">${rows.map(({ note, text }) => summaryLink(note, 'list-row person-decision', `<span class="od-field od-fill"><span class="person-text">${esc(text)}</span><span>${from(note)}</span></span>`)).join('')}</div>`)}
    ${part('meetings', p.meetings, rows => `<div class="list">${rows.map(n => noteRow(n)).join('')}</div>`)}
  </section>`;
}

const ROWS: Record<Part, string> = { tasks: '.task-row input', decisions: '.person-decision', meetings: '.note-row' };
/** Trang tiếp theo của một phần. Trả các dòng đang hiện để nơi gọi đưa focus sang dòng đầu vừa thêm. */
export function personRows(part: string): HTMLElement[] { return $$('#view ' + ROWS[part as Part]); }
export function showMorePerson(part: string) { ui.personPage = { ...ui.personPage, [part]: ui.personPage[part] + PERSON_PAGE }; }
