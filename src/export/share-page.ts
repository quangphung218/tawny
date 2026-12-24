import { esc } from '../core/dom';
import { slug } from '../core/files';
import { foldVi, hasDiacritics } from '../core/fold';
import { fmtTimer } from '../core/format';
import { outsideOwner, ownerName, personKey, personKeys } from '../data/people';
import { folderOf, personName, whoName } from '../data/query';
import type { ActionItem, Note } from '../data/types';
import { allLocales, getLocale, t } from '../i18n';
import { baseMime, IMAGE_TYPES, MEDIA_RE, mediaRefs } from '../media/store';
import { lineTime } from '../transcript/times';
import { summarySectionsHtml, when } from './index';

/* ---------- Trang chia sẻ (#158): một cuộc họp thành một file HTML tự chứa ----------
   Hàm thuần, không đụng DOM. Trang là dãy mảnh: chuỗi HTML đã escape, và chỗ đặt file (âm thanh, ảnh) sẽ thành base64 lúc ghi
   (share-dialog.ts). Cỡ file tính từ đúng dãy mảnh đó nên khớp file ghi ra.
   Trang không gọi mạng và chỉ chạy đúng một script: CSP trong <meta> mặc định chặn hết, script và style cho phép theo hash.
   SCRIPT và STYLE là hằng số, không bao giờ ghép dữ liệu ghi chú vào. */

export interface ShareOptions { summary: boolean; transcript: boolean; notes: boolean; images: boolean; audio: boolean; /** thư mục và nhãn */ filed: boolean; redact: boolean }
export type ShareKind = 'html' | 'pdf';
/** File nhúng được, theo khoá AUDIO hoặc imageKey(id). Blob dùng được trực tiếp. */
export type ShareAssets = Record<string, { type: string; size: number }>;
export type SharePart = string | { asset: string };

export const AUDIO = 'audio';
export const imageKey = (id: string) => `image:${id}`;

const STYLE = `:root{color-scheme:light;--ink:#2F2838;--ink-2:#574E63;--bg:#FAF9FC;--surface:#FFFFFF;--line:#E4DEEC;--brand:#5F4382;--focus:#5B3FA0}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere}
main{max-width:760px;margin:0 auto;padding:32px 20px 64px}
h1{font-size:28px;line-height:1.25;margin:0 0 8px}
h2{font-size:19px;line-height:1.3;margin:28px 0 8px}
p{margin:0 0 8px}
ul{margin:0;padding-left:22px}
.meta{color:var(--ink-2);font-size:14px;margin:0 0 4px}
.player{position:sticky;top:0;z-index:1;background:var(--bg);padding:12px 0;margin-top:16px}
audio{display:block;width:100%}
.notes{white-space:pre-wrap}
figure{margin:12px 0}
figure img{display:block;max-width:100%;border:1px solid var(--line);border-radius:8px}
figcaption{color:var(--ink-2);font-size:14px;margin-top:4px}
.find{display:flex;align-items:center;gap:12px;margin:0 0 12px}
.find input{flex:1;min-width:0;font:inherit;color:inherit;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:8px 12px}
.find output{color:var(--ink-2);font-size:14px;white-space:nowrap}
.lines{list-style:none;margin:0;padding:0}
.lines li{margin:0 0 10px}
.ts{font:inherit;font-size:14px;font-variant-numeric:tabular-nums;color:var(--ink-2);background:none;border:0;padding:0;margin-right:6px}
button.ts:enabled{color:var(--brand);cursor:pointer;text-decoration:underline;text-underline-offset:3px}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
[hidden]{display:none!important}
@media screen and (prefers-color-scheme:dark){:root{color-scheme:dark;--ink:#F1ECF7;--ink-2:#CFC7DA;--bg:#16131B;--surface:#211D28;--line:#4F4760;--brand:#CDB3EA;--focus:#D3BCF0}}
@page{size:A4;margin:16mm}
@media print{body{background:#fff;font-size:11pt;line-height:1.5}main{max-width:none;padding:0}h1{font-size:20pt}h2{font-size:13pt;break-after:avoid}.meta,.ts,figcaption{font-size:9.5pt}.player,.find{display:none}li,figure{break-inside:avoid}p,li{orphans:2;widows:2}figure img{max-height:200mm}}`;

/* Tìm: từ khoá có dấu thì so đúng dấu, không dấu thì so theo chữ đã bỏ dấu, như ô tìm trong app (core/fold.ts).
   Trình duyệt không phát được file ghi âm (Safari và webm/opus): hiện câu báo, khoá các mốc giờ, phần còn lại vẫn dùng được. */
const SCRIPT = String.raw`(()=>{
const $=i=>document.getElementById(i),audio=$('audio'),find=$('find');
if(audio){
const fail=()=>{audio.hidden=true;$('noplay').hidden=false;document.querySelectorAll('button.ts').forEach(b=>{b.disabled=true})};
audio.addEventListener('error',fail);
if(audio.error)fail();
document.addEventListener('click',e=>{const b=e.target.closest('button.ts');if(!b)return;audio.currentTime=+b.dataset.t;audio.play().catch(x=>{if(x.name==='NotSupportedError')fail()})});
}
if(find){
const q=$('q'),hits=$('hits'),low=s=>s.normalize('NFC').toLowerCase(),fold=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/\u0111/g,'d');
const rows=[...document.querySelectorAll('#lines>li')].map(el=>({el,low:low(el.textContent),fold:fold(el.textContent)}));
const run=()=>{const v=q.value.trim(),exact=/[\p{M}\u0111\u0110]/u.test(v.normalize('NFD')),k=exact?'low':'fold',w=exact?low(v):fold(v);let n=0;for(const r of rows){const ok=r[k].includes(w);r.el.hidden=!ok;if(ok)n++}hits.textContent=v?n+' / '+rows.length:''};
q.addEventListener('input',run);find.hidden=false;
}
})()`;
/* Hash của đúng hai chuỗi trên: sửa một ký tự thì trình duyệt chặn script hay style. tests/unit/share-page.test.ts tính lại và in giá trị mới. */
const STYLE_HASH = 'sha256-7iB7Okg1LMubnu8Iw8+LmgBhQAXVAHAzII1c/c/aWBQ=';
const SCRIPT_HASH = 'sha256-yW21UbenPyt6RuLKFMIYhaSf/Bscuw+XZBMox6TBin4=';
const CSP = `default-src 'none'; script-src '${SCRIPT_HASH}'; style-src '${STYLE_HASH}'; img-src data:; media-src data:; base-uri 'none'; form-action 'none'`;
// PDF không có script
const CSP_PDF = CSP.replace(`script-src '${SCRIPT_HASH}'; `, '');

/* ---------- Tên người ---------- */
interface Names { who(id: string): string; owner(a: ActionItem): string;
  /** Chữ ngắn do người dùng đặt (tiêu đề, thư mục): thay tên đầy đủ và tên gọi đã biết */ label(s: string): string;
  /** Câu chữ (tóm tắt, việc, ghi chú tay, lời thoại): chỉ thay tên đầy đủ của người làm ngoài danh sách người dự (#349) */ text(s: string): string }

/* Tên app tự đặt ("Người bên kia 1", "Speaker 10") ở mọi ngôn ngữ: không phải tên người, không được tìm trong tiêu đề */
const DEFAULT_NAMES = ['transcript.otherSide', 'transcript.otherSideN', 'common.speakerN', 'transcript.import.unknownSpeaker'] as const;
const isDefaultName = (s: string) => DEFAULT_NAMES.some(k => allLocales(k).some(x => { const [a, b = ''] = x.split('{n}'); return x.includes('{n}') ? s.startsWith(a) && s.endsWith(b) && /^\d+$/.test(s.slice(a.length, s.length - b.length)) : s === x; }));

const isCap = (w: string) => /^\p{Lu}/u.test(w);
/* Từ đứng trước tên, và từ viết hoa hay gặp trong nhãn chung ("Marketing", "Khách Hàng", "Sales Team"): tự nó không phải tên người */
const TITLES = new Set('anh chị ông bà cô chú bác em thầy bạn mr mrs ms miss mx dr prof sir madam'.split(' '));
const LABELS = new Set(('khách hàng cả nhóm đội team phòng ban bộ phận công ty đối tác mọi người tất toàn ai đó bên phía họ chúng ta quản lý giám đốc trưởng kế toán nhân sự kỹ thuật kinh doanh thiết kế ' +
  'everyone everybody someone anyone all the a an our we they client clients customer customers partner partners vendor vendors supplier staff group department company office board management manager director lead owner admin user users host speaker ' +
  'sales marketing finance legal hr it qa ops operations design product engineering dev developer developers support security data accounting procurement logistics research n/a tbd').split(' '));
/** Từ nối viết thường ở giữa một tên: "Ludwig van Dyke" */
const PARTICLES = new Set('van von der den ter ten de da do dos das del della di du la le el al bin ibn y'.split(' '));
/** Sau tên là nơi làm việc hay người khác: "Minh bên Acme", "Carlos from Acme" */
const AFTER = new Set('bên từ của ở tại thuộc phòng cùng from of at in for'.split(' '));
/** Tên riêng trong người làm do model trả. Chuỗi đó là chữ tự do: nhiều tên ("Carlos Vega and Dana Cole"), tên kèm nơi làm ("Carlos Vega (Acme)",
    "Minh bên Acme"), có xưng hô ("Anh Minh"), hay nhãn chung ("khách hàng", "Sales Team") không được tìm trong câu chữ.
    Tên riêng là một dãy từ viết hoa liền nhau. Dãy một từ chỉ tính khi đứng riêng, sau xưng hô, hay trước nơi làm: "Nhóm dự án" không phải tên. */
function properNames(raw: string): string[] {
  const out = new Set<string>(); const low = (w = '') => w.toLowerCase().replace(/\.$/, '');
  for (const part of raw.normalize('NFC').split(/[,;:|/&+()[\]\n]|\s(?:and|or|và|hoặc|với|with|[-–—])\s/iu)) {
    const own = part.trim().split(/\s+/); const ws = own.map(w => w.replace(/['’]s$/iu, '')); let first = true;
    for (let i = 0; i < ws.length; i++) {
      if (!isCap(ws[i])) continue;
      let from = i; let to = i + 1;
      while (to < ws.length && ws[to - 1] === own[to - 1]) { let k = to; while (k < ws.length && PARTICLES.has(ws[k])) k++; if (k >= ws.length || !isCap(ws[k])) break; to = k + 1; }
      i = to - 1;
      const whole = ws.slice(from, to); while (from < to - 1 && TITLES.has(low(ws[from]))) from++;
      const titled = from > to - whole.length || TITLES.has(low(ws[from - 1])); const run = ws.slice(from, to);
      if (run.every(w => LABELS.has(low(w)))) continue;
      const alone = to === ws.length || own[to - 1] !== ws[to - 1] || AFTER.has(low(ws[to]));
      if (run.length > 1 || titled || (first && alone)) { out.add(run.join(' ')); if (whole.length > run.length) out.add(whole.join(' ')); }
      first = false;
    }
  }
  return [...out].filter(s => s.length > 1);
}
/** Bỏ dấu từng chữ, giữ nguyên số ký tự để vị trí trong chuỗi bỏ dấu là vị trí trong chuỗi gốc (NFC) */
const foldEach = (s: string) => [...s].map(c => { const f = foldVi(c); return f.length === c.length ? f : c; }).join('');

/** Ẩn tên: mỗi người thành "Người N" theo thứ tự nói, rồi người dự, rồi người làm, rồi người làm ngoài danh sách người dự;
    hai id cùng tên là một người, cùng luật với trang của một người (data/people.ts). */
function names(n: Note, redact: boolean): Names {
  if (!redact) return { who: id => String(whoName(n, id)), owner: a => ownerName(n, a), label: s => s, text: s => s };
  const ids = [...new Set([...n.transcript.map(l => l[0]), ...(n.attendees || []), ...(n.enhanced?.actions || []).map(a => a.owner).filter(Boolean), ...Object.keys(n.speakers || {})])];
  const outside = [...new Set((n.enhanced?.actions || []).map(outsideOwner).filter(Boolean))];
  const key = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase(); const same = personKeys();
  const byName = new Map<string, string>(); const byId = new Map<string, string>(); const known = new Map<string, string>();
  // Từng từ của tên nhiều từ ("1:1 với Minh" có người dự Văn Minh). Từ chung của hai người thì tính cho người đầu: cần ẩn, không cần đúng người
  const words = new Map<string, string>();
  // Từng từ đúng như người dùng gõ: tên gõ chữ thường ("mai") vẫn phải ẩn
  const typed = new Set<string>();
  const learn = (name: string, person: string, use: (word: string) => boolean = () => true) => {
    if (isDefaultName(name.trim())) return;
    if (!known.has(key(name))) known.set(key(name), person);
    const parts = name.normalize('NFC').trim().split(/\s+/);
    if (parts.length < 2) { typed.add(parts[0]); return; }
    for (const w of parts) if (w.length > 1 && !/^\d+$/.test(w) && use(w)) { typed.add(w); if (!words.has(key(w))) words.set(key(w), person); }
  };
  const personOf = (name: string) => { const k = same(name); if (!byName.has(k)) byName.set(k, t('exporter.share.person', { n: byName.size + 1 })); return byName.get(k)!; };
  for (const id of ids) {
    const name = String(whoName(n, id)); const person = personOf(name); byId.set(id, person); learn(name, person);
    // Đã đổi tên trong ghi chú này: tên gốc (người trong danh bạ, Tên hiển thị) cũng là tên thật
    const base = String(personName(id)); if (base !== id) learn(base, person);
  }
  outside.forEach(personOf); // đánh số hết rồi mới tách tên: tên trong "A and B" đã có số riêng thì giữ số đó
  const found = outside.flatMap(raw => properNames(raw).map(name => ({ name, person: byName.get(same(name)) || personOf(raw) })));
  for (const { name, person } of found) learn(name, person, isCap);
  // "Tôi", "bạn" là từ thường, không phải tên
  for (const w of [...allLocales('common.me'), ...allLocales('common.you'), '']) { known.delete(key(w)); words.delete(key(w)); }
  const matcher = (keys: string[]) => {
    const list = [...new Set(keys)].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'));
    return list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null;
  };
  const re = matcher([...known.keys(), ...words.keys()]); const reText = matcher(found.map(x => foldEach(key(x.name))));
  /** Đoạn chữ khớp sau khi bỏ dấu là người nào: cùng khoá ("Thuý" là "Thúy"), hay tên nhiều từ mà một trong hai bên viết không dấu. Khác dấu là người khác. */
  const inText = (m: string) => {
    const k = personKey(m); const f = foldEach(key(m));
    return found.find(x => personKey(x.name) === k) || found.find(x => /\s/.test(m) && foldEach(key(x.name)) === f && (!hasDiacritics(m) || !hasDiacritics(x.name)));
  };
  // Tên một từ chỉ thay khi viết hoa chữ đầu: "sáng mai" không phải Mai
  const text = (raw: string) => {
    if (!reText) return raw;
    const s = raw.normalize('NFC'); let out = ''; let end = 0;
    for (const m of foldEach(s).matchAll(reText)) {
      const own = s.slice(m.index, m.index + m[0].length); const hit = /\s/.test(own) || isCap(own) ? inText(own) : undefined;
      if (hit) { out += s.slice(end, m.index) + hit.person; end = m.index + own.length; }
    }
    return out + s.slice(end);
  };
  const who = (id: string) => byId.get(id) || t('exporter.share.person', { n: byName.size + 1 });
  return {
    who, owner: a => ownerName(n, a, who, personOf),
    // Một từ (tên một từ, hay một từ của tên dài) chỉ thay khi viết hoa chữ đầu, đúng như đã gõ, hay là cả tiêu đề, cả tên thư mục:
    // "sáng mai" không phải Mai, "doanh thu" không phải Minh Thu
    label: s => (re ? text(s).normalize('NFC').replace(re, (m, at, all) => {
      const person = known.get(key(m)) || words.get(key(m)) || m;
      return /\s/.test(m) || isCap(m) || typed.has(m) || m === all.trim() ? person : m;
    }) : s),
    text,
  };
}

/* ---------- Ảnh ---------- */
/** Id ảnh trang sẽ nhúng. Ảnh trong Ghi chú của tôi chỉ đi kèm khi Ghi chú của tôi được đưa vào. Clip không nhúng. */
export function shareImageIds(n: Note, notes: boolean): string[] {
  return [...new Set([...(notes ? mediaRefs(n.raw).map(r => r.id) : []), ...(n.shots || []).filter(s => s.kind !== 'video').map(s => s.id)])];
}

/** Tên file tải về. Ẩn tên thì đặt theo ngày, không lấy từ tiêu đề: tiêu đề có thể có tên người app không biết */
export function shareFileName(n: Note, redact: boolean, kind: ShareKind): string {
  return `${slug(redact ? `${t('exporter.share.fileBase')} ${n.date || ''}` : n.title) || 'note'}.${kind}`;
}

/** Trang của ghi chú theo các lựa chọn. File không có trong assets (hay ảnh không phải PNG, JPEG) thì không nhúng.
    pdf: cùng nội dung, không âm thanh, không script, không ô tìm. */
export function sharePage(n: Note, o: ShareOptions, assets: ShareAssets, kind: ShareKind = 'html'): SharePart[] {
  const out: SharePart[] = []; const add = (...p: SharePart[]) => { out.push(...p); };
  const { who, owner, label, text } = names(n, o.redact);
  const audio = kind === 'html' && o.audio && assets[AUDIO] ? assets[AUDIO] : null;
  const image = (id: string, caption: string, time?: number) => {
    const a = assets[imageKey(id)]; const mime = a ? baseMime(a.type) : '';
    if (!o.images || !IMAGE_TYPES.includes(mime)) return false;
    add(`<figure><img alt="${esc(caption)}" src="data:${esc(mime)};base64,`, { asset: imageKey(id) }, `">${caption || time !== undefined ? `<figcaption>${time !== undefined ? stamp(time) : ''}${esc(caption)}</figcaption>` : ''}</figure>`);
    return true;
  };
  const stamp = (s: number) => { const time = fmtTimer(s); return audio ? `<button type="button" class="ts" data-t="${esc(s)}" aria-label="${t('exporter.share.play', { time })}">[${time}]</button>` : `<span class="ts">[${time}]</span>`; };

  const title = esc(label(n.title));
  const people = (n.attendees || []).map(who).join(', ');
  const folder = o.filed && n.folder ? folderOf(n.folder) : null;
  // Ẩn tên thì bỏ nhãn và chú thích ảnh: app lưu nhãn bằng chữ thường, chú thích lấy từ tên file, không phân biệt được tên người với từ thường
  const tags = (o.redact || !o.filed ? [] : n.tags || []).filter(x => String(x || '').trim());
  const filed = [folder ? `${t('exporter.folder')} ${esc(label(folder.name))}` : '', tags.length ? `${t('exporter.tags')} ${esc(tags.join(', '))}` : ''].filter(Boolean).join(' · ');
  add(`<!DOCTYPE html>
<html lang="${esc(getLocale())}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${esc(kind === 'pdf' ? CSP_PDF : CSP)}"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style></head>
<body><main><header><h1>${title}</h1><p class="meta">${esc(when(n, true))}</p>${people ? `<p class="meta">${t('exporter.attendees')} ${esc(people)}</p>` : ''}${filed ? `<p class="meta">${filed}</p>` : ''}</header>
`);
  if (audio) {
    // Mime lấy từ file người dùng nhập: chỉ nhận dạng audio/… hay video/…, còn lại để trình duyệt tự nhận
    const m = baseMime(audio.type); const mime = /^(audio|video)\/[a-z0-9.+-]+$/.test(m) ? m : 'audio/webm';
    add(`<section class="player"><audio id="audio" controls preload="metadata" aria-label="${t('exporter.share.audio')}" src="data:${esc(mime)};base64,`, { asset: AUDIO }, `"></audio><p id="noplay" hidden>${t('exporter.share.cantPlay')}</p></section>
`);
  }
  if (o.summary && n.enhanced) add(`<section>${summarySectionsHtml(n, h => `<h2>${h}</h2>`, owner, text)}</section>
`);
  if (o.notes && n.raw.trim()) {
    add(`<section><h2>${t('exporter.myNotes')}</h2><div class="notes">`);
    const raw = n.raw.trim(); let last = 0;
    for (const m of raw.matchAll(MEDIA_RE)) {
      add(esc(text(raw.slice(last, m.index)))); last = m.index + m[0].length;
      const cap = o.redact ? '' : m[1];
      if (!image(m[2], cap)) add(esc(`[${cap || t('media.caption.default')}]`));
    }
    add(esc(text(raw.slice(last))), '</div></section>\n');
  }
  const shots = o.images ? n.shots || [] : [];
  if (shots.length) {
    add(`<section><h2>${t('media.shot.label')}</h2>`);
    for (const s of shots) {
      const time = fmtTimer(s.t);
      if (s.kind === 'video') add(`<p class="meta">${t('exporter.share.clip', { time })}</p>`);
      else if (!image(s.id, t('media.shot.caption', { time }), audio ? s.t : undefined)) add(`<p class="meta">${t('media.shot.caption', { time })}</p>`);
    }
    add('</section>\n');
  }
  if (o.transcript && n.transcript.length) {
    const find = kind === 'html' ? `<div class="find" id="find" hidden><input type="search" id="q" autocomplete="off" aria-label="${t('exporter.share.search')}" placeholder="${t('exporter.share.search')}"><output id="hits" for="q"></output></div>` : '';
    add(`<section><h2>${t('exporter.transcript')}</h2>${find}<ol class="lines" id="lines">
${n.transcript.map((l, i) => `<li>${stamp(lineTime(l, i))}<b>${esc(who(l[0]))}:</b> ${esc(text(l[1]))}</li>`).join('\n')}
</ol></section>
`);
  }
  add(`</main>${kind === 'html' ? `<script>${SCRIPT}</script>` : ''}</body></html>
`);
  return out;
}

/** Cỡ file (byte) của trang: chữ UTF-8 cộng base64 của từng file nhúng */
export function shareSize(parts: SharePart[], assets: ShareAssets): number {
  return new Blob(parts.filter((p): p is string => typeof p === 'string')).size
    + parts.reduce((sum, p) => sum + (typeof p === 'string' ? 0 : 4 * Math.ceil(assets[p.asset].size / 3)), 0);
}
