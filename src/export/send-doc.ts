import { dueTail, isDay, withoutDueTail } from '../ai/due';
import { fmtTimer } from '../core/format';
import { attendeesOf } from '../data/attendees';
import { folderOf } from '../data/query';
import type { Note } from '../data/types';
import { MEDIA_RE } from '../media/store';
import type { SendDoc, SendSection } from '../platform/bridge';
import { lineTime } from '../transcript/times';
import { lineReader } from '../transcript/translated';
import { hashText } from './md-folder';
import { decidedKey, dueDate, meetingTime, pageLang, pageText } from './page-text';
import { names, type ShareOptions } from './share-page';
import { quotesOut } from './share-parts';

/* ---------- Biên bản gửi tới Slack, Notion (#155) ----------
   Hàm thuần. Cùng lựa chọn, cùng cách ẩn tên và cùng ngôn ngữ với trang web và PDF (share-page.ts). Ảnh và file ghi âm không gửi được:
   ảnh trong Ghi chú của tôi còn lại chú thích, như trang web khi tắt Ảnh. Tiến trình chính đổi ra dạng của từng nơi (electron/send-*.ts). */
export function sendDoc(n: Note, o: ShareOptions): SendDoc {
  const lang = pageLang(n); const page = pageText(lang); const { who, owner, label, text } = names(n, o.redact, page);
  const line = lineReader(n); const comma = lang === 'ja' ? '、' : ', '; const sections: SendSection[] = [];
  const list = (arr: unknown): string[] => (Array.isArray(arr) ? arr : []).map(x => String(x || '').trim()).filter(Boolean).map(text);
  const add = (kind: 'text' | 'bullets', title: string, items: string[]) => { if (items.length) sections.push({ kind, title, items }); };

  const e = o.summary ? n.enhanced : null;
  if (e) {
    add('text', page('exporter.page.summary'), list([e.summary]));
    const quote = quotesOut(n, o, who, text); const decided = (e.decisions || []).map((d, i) => ({ item: text(String(d || '').trim()), quote: quote(i) })).filter(d => d.item);
    if (decided.length) sections.push({ kind: 'bullets', title: page(decidedKey(e)), items: decided.map(d => d.item), ...(decided.some(d => d.quote) ? { quotes: decided.map(d => d.quote) } : {}) });
    // Hạn nằm trong chữ của việc ("Gửi báo giá (hạn: thứ Sáu)") được tách ra như ở trang web (minutes-page.ts taskGroups)
    const tasks = (e.actions || []).flatMap(a => {
      const raw = String(a.text ?? '').trim(); if (!raw) return [];
      const day = isDay(a.due) ? a.due : ''; const said = day ? '' : dueTail(raw) || '';
      const own = ((day || said) && withoutDueTail(raw)) || raw;
      return [{ same: hashText(own), text: text(own), owner: owner(a).trim() || page('exporter.page.noOwner'), due: day ? dueDate(lang, day, n.date) : text(said), done: !!a.done }];
    });
    if (tasks.length) sections.push({ kind: 'tasks', title: page('exporter.page.tasks'), tasks });
    add('bullets', page('exporter.page.details'), list(e.points));
    add('bullets', page('exporter.page.open'), list(e.questions));
  }
  if (o.notes && n.raw.trim()) add('text', page('exporter.myNotes'), text(n.raw.trim().replace(MEDIA_RE, (_m, cap: string) => `[${(!o.redact && cap) || page('media.caption.default')}]`)).split(/\n{2,}/).filter(x => x.trim()));
  if (o.transcript && n.transcript.length) sections.push({ kind: 'lines', title: page('exporter.transcript'), lines: n.transcript.map((l, i) => ({ time: fmtTimer(lineTime(l, i)), who: who(l[0]), text: text(line(l)) })) });

  const people = attendeesOf(n).map(who); const folder = o.filed && n.folder ? folderOf(n.folder) : null;
  const tags = (o.redact || !o.filed ? [] : n.tags || []).filter(x => String(x || '').trim());
  const at = (day: string, time: string) => (/^\d{2}:\d{2}$/.test(time || '') ? `${day}T${time}:00` : '');
  const start = at(n.date, n.start); const end = start && (n.endDate || n.end >= n.start) ? at(n.endDate || n.date, n.end) : '';
  return {
    title: label(n.title), people,
    meta: [meetingTime(lang, n), people.join(comma), folder ? `${page('exporter.folder')} ${label(folder.name)}` : '', tags.length ? `${page('exporter.tags')} ${tags.join(comma)}` : ''].filter(Boolean),
    when: isDay(n.date) ? { start: start || n.date, ...(end ? { end } : {}), zone: Intl.DateTimeFormat().resolvedOptions().timeZone } : null,
    sections,
  };
}
