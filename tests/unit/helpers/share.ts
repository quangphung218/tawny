import { tIn } from '../../../src/i18n';

/* Đọc trang biên bản (#350). Số người theo ngôn ngữ biên bản ("Người 2", "Person 2"): test so một dạng "Person N" */
export const personN = (s: string) => s.replace(/Người (\d+)/g, 'Person $1');
/** Trang đã phân tích, "Người N" thành "Person N" */
export const parsePage = (html: string) => new DOMParser().parseFromString(personN(html), 'text/html');
/** Mục "Ai làm gì" thành từng dòng "☐ việc (người làm)" theo thứ tự trên trang; ☑ là đã xong; chưa giao thì không có ngoặc */
export function pageTasks(html: string): string[] {
  const nobody = [tIn('en', 'exporter.page.noOwner'), tIn('vi', 'exporter.page.noOwner')]; const done = [tIn('en', 'exporter.page.done'), tIn('vi', 'exporter.page.done')];
  return [...parsePage(html).querySelectorAll('.group')].flatMap(g => { const who = g.querySelector('h3')!.textContent!; return [...g.querySelectorAll('li')].map(l => `${done.includes(l.querySelector('.due')!.textContent!) ? '☑' : '☐'} ${l.firstElementChild!.textContent}${nobody.includes(who) ? '' : ` (${who})`}`); });
}
/** Chữ của mục Tóm tắt, ở đầu trang hay dưới mục việc */
export const pageSummary = (html: string) => parsePage(html).querySelector('.lead, p.text')!.textContent;
