import { esc } from '../core/dom';
import { slug } from '../core/files';
import { fmtTimer } from '../core/format';
import { isCompound, knownCalls, nameReplacer, nameWord, ownerNames, soleName, splitOwner } from '../data/owner-names';
import { outsideOwner, ownerName, personKeys } from '../data/people';
import { attendeesOf } from '../data/attendees';
import { folderOf, personName, whoName } from '../data/query';
import { isSpeakerId } from '../data/speaker-names';
import type { ActionItem, Note, TranscriptLine } from '../data/types';
import { allLocales, APP_NAME, t } from '../i18n';
import { baseMime, IMAGE_TYPES, MEDIA_RE, mediaRefs } from '../media/store';
import { lineTime } from '../transcript/times';
import { shownLine, trView } from '../transcript/translated';
import { minutesHtml } from './minutes-page';
import { STYLE } from './page-style';
import { meetingTime, pageLang, pageText, type PageText, shortDate } from './page-text';
import { quotesOut } from './share-parts';

/* ---------- Trang chia sẻ (#158): một cuộc họp thành một file HTML tự chứa ----------
   Hàm thuần, không đụng DOM. Trang là dãy mảnh: chuỗi HTML đã escape, và chỗ đặt file (âm thanh, ảnh) sẽ thành base64 lúc ghi
   (share-dialog.ts). Cỡ file tính từ đúng dãy mảnh đó nên khớp file ghi ra.
   Trang không gọi mạng và chỉ chạy đúng một script: CSP trong <meta> mặc định chặn hết, script và style cho phép theo hash.
   SCRIPT và STYLE là hằng số, không bao giờ ghép dữ liệu ghi chú vào.
   Phần biên bản nằm ở minutes-page.ts, nhãn và ngày theo ngôn ngữ biên bản ở page-text.ts (#350). */

export interface ShareOptions { summary: boolean; /** câu gốc của quyết định, chỉ có khi summary bật */ quotes: boolean; transcript: boolean; notes: boolean; images: boolean; audio: boolean; /** thư mục và nhãn */ filed: boolean; redact: boolean }
export type ShareKind = 'html' | 'pdf';
/** File nhúng được, theo khoá AUDIO hoặc imageKey(id). Blob dùng được trực tiếp. */
export type ShareAssets = Record<string, { type: string; size: number }>;
export type SharePart = string | { asset: string };

export const AUDIO = 'audio';
export const imageKey = (id: string) => `image:${id}`;

/* Tìm: từ khoá có dấu thì so đúng dấu, không dấu thì so theo chữ đã bỏ dấu; vị trí dấu thanh và dấu nháy như ô tìm trong app (core/fold.ts: matchText, spellings).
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
const q=$('q'),hits=$('hits'),same=s=>s.replace(/[\u2018\u2019\u02bc]/g,"'").toLowerCase().normalize('NFD'),fold=s=>same(s).replace(/\p{M}/gu,'').replace(/\u0111/g,'d'),
rx=v=>new RegExp(same(v).replace(/[.*+?^$(){}|[\]\\]/g,'\\$&').replace(/([ou])([\u0300\u0301\u0303\u0309\u0323]?)([aey])([\u0300\u0301\u0303\u0309\u0323]?)(?![\u0302\u0306])/g,(m,a,x,b,y)=>!x===!y||(a==='u')!==(b==='y')?m:'(?:'+a+b+(x||y)+'|'+a+(x||y)+b+')')+'(?!\\p{M})','u');
const rows=[...document.querySelectorAll('#lines>li')].map(el=>({el,low:same(el.textContent),fold:fold(el.textContent)}));
const run=()=>{const v=q.value.trim(),exact=/[\p{M}\u0111\u0110]/u.test(v.normalize('NFD')),w=exact?rx(v):fold(v);let n=0;for(const r of rows){const ok=exact?w.test(r.low):r.fold.includes(w);r.el.hidden=!ok;if(ok)n++}hits.textContent=v?n+' / '+rows.length:''};
q.addEventListener('input',run);find.hidden=false;
}
})()`;
/* Hash của SCRIPT ở trên và STYLE (page-style.ts, gồm cả font): sửa một ký tự thì trình duyệt chặn script hay style. tests/unit/share-page.test.ts tính lại và in giá trị mới. */
const STYLE_HASH = 'sha256-PGGacUWYaghFrze/VMXdqmb5xMByqXP3zYWR9sP4vWU=';
const SCRIPT_HASH = 'sha256-V60vO+v5T+PsZk7pMPKbbaQ/djMD8Da6t+eG0JOTRUI=';
const CSP = `default-src 'none'; script-src '${SCRIPT_HASH}'; style-src '${STYLE_HASH}'; img-src data:; font-src data:; media-src data:; base-uri 'none'; form-action 'none'`;
// PDF không có script
const CSP_PDF = CSP.replace(`script-src '${SCRIPT_HASH}'; `, '');

/* ---------- Tên người ---------- */
interface Names { who(id: string): string; owner(a: ActionItem): string;
  /** Chữ ngắn do người dùng đặt (tiêu đề, thư mục): thay tên đầy đủ và tên gọi đã biết */ label(s: string): string;
  /** Câu chữ (tóm tắt, việc, ghi chú tay, lời thoại): thay tên người dự, người nói, người dùng (#357) và người làm ngoài danh sách
      người dự (#349). Tên gọi một từ chỉ thay khi viết hoa */ text(s: string): string }

/* Tên app tự đặt ("Người bên kia 1", "Speaker 10") ở mọi ngôn ngữ: không phải tên người, không được tìm trong tiêu đề */
const DEFAULT_NAMES = ['transcript.otherSide', 'transcript.otherSideN', 'common.speakerN', 'transcript.import.unknownSpeaker'] as const;
/** Khoá và số của tên app tự đặt; tên khác thì null */
function defaultName(s: string): { key: typeof DEFAULT_NAMES[number]; n?: string } | null {
  for (const key of DEFAULT_NAMES) for (const x of allLocales(key)) {
    const [a, b = ''] = x.split('{n}'); if (!x.includes('{n}')) { if (s === x) return { key }; continue; }
    const n = s.startsWith(a) && s.endsWith(b) ? s.slice(a.length, s.length - b.length) : ''; if (/^\d+$/.test(n)) return { key, n };
  }
  return null;
}
const isDefaultName = (s: string) => !!defaultName(s);

const isCap = (w: string) => /^\p{Lu}/u.test(w);
/** Ẩn tên: mỗi người thành "Người N" theo thứ tự nói, rồi người dự, rồi người làm, rồi người làm ngoài danh sách người dự;
    hai id cùng tên là một người, cùng luật với trang của một người (data/people.ts). */
export function names(n: Note, redact: boolean, page: PageText): Names {
  if (!redact) {
    // Tên app tự đặt ("Tôi", "Người bên kia 2") cũng theo ngôn ngữ biên bản, kể cả khi model trả tên đó làm người làm
    const local = (name: string) => { const d = defaultName(name.trim()); return d ? page(d.key, d.n ? { n: d.n } : undefined) : name; };
    const who = (id: string) => { const name = String(whoName(n, id)); return id === 'me' && name === t('common.me') ? page('common.me') : local(name); };
    return { who, owner: a => ownerName(n, a, who, local), label: s => s, text: s => s };
  }
  const key = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase(); const same = personKeys();
  const generic = new Set([...allLocales('common.me'), ...allLocales('common.you')].map(key));
  // Người dùng không nói, không có trong danh sách người dự: tên vẫn có thể nằm trong câu chữ
  const ids = [...new Set([...n.transcript.map(l => l[0]), ...(n.attendees || []), ...(n.enhanced?.actions || []).map(a => a.owner).filter(Boolean), ...Object.keys(n.speakers || {}), ...(generic.has(key(String(whoName(n, 'me')))) ? [] : ['me'])])];
  const outside = [...new Set((n.enhanced?.actions || []).map(outsideOwner).filter(Boolean))];
  const byName = new Map<string, string>(); const byId = new Map<string, string>(); const known = new Map<string, string>();
  // Từng từ của tên nhiều từ ("1:1 với Minh" có người dự Văn Minh). Từ chung của hai người thì tính cho người đầu: cần ẩn, không cần đúng người
  const words = new Map<string, string>();
  // Từng từ đúng như người dùng gõ: tên gõ chữ thường ("mai") vẫn phải ẩn
  const typed = new Set<string>();
  const calls: Parameters<typeof nameReplacer>[0] = []; const literal: (readonly [RegExp, string])[] = [];
  /** Người app đã biết: mọi cách gọi người đó trong câu chữ */
  const meet = (name: string, person: string) => {
    if (isDefaultName(name.trim()) || generic.has(key(name))) return;
    // Tên có ký tự khác ("lan@acme.com", "Lan (Hoa)"): thay đúng cả chuỗi trước
    const s = name.normalize('NFC').trim(); if (/[^\p{L}\p{M}\p{N}\s.'’-]/u.test(s)) literal.push([new RegExp(`(?<![\\p{L}\\p{N}])${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), person]);
    calls.push({ calls: knownCalls(name), person });
  };
  const learn = (name: string, person: string, use: (word: string) => boolean = () => true) => {
    if (isDefaultName(name.trim())) return;
    if (!known.has(key(name))) known.set(key(name), person);
    const parts = name.normalize('NFC').trim().split(/\s+/);
    if (parts.length < 2) { typed.add(parts[0]); return; }
    for (const w of parts) if (w.length > 1 && !/^\d+$/.test(w) && use(w)) { typed.add(w); if (!words.has(key(w))) words.set(key(w), person); }
  };
  const personOf = (name: string) => { const k = same(name); if (!byName.has(k)) byName.set(k, page('exporter.share.person', { n: byName.size + 1 })); return byName.get(k)!; };
  for (const id of ids) {
    const name = String(whoName(n, id)); const person = personOf(name); byId.set(id, person); learn(name, person); meet(name, person);
    // Đã đổi tên trong ghi chú này: tên gốc (người trong danh bạ, Tên hiển thị, hay chính id là tên trong lịch) cũng là tên thật
    const base = String(personName(id)); if (base !== name && !isSpeakerId(base)) { learn(base, person); meet(base, person); }
  }
  // Chuỗi chỉ có một người thì đánh số theo tên người đó: "Mr. Carlos Vega" và "Carlos Vega" là một; người dự "Anh Minh" và "Minh" cũng vậy.
  // "Anh Minh" và "Chị Minh" là hai người.
  const single: { key: string; sex: string; person: string }[] = [];
  const add = (raw: string, person: string) => { const o = soleName(raw); if (o) single.push({ key: same(o.main), sex: o.sex, person }); };
  for (const [id, person] of byId) add(String(whoName(n, id)), person);
  const numbered = (raw: string) => {
    const o = soleName(raw); const k = o && same(o.main);
    return byName.get(same(raw)) || (o && (single.find(x => x.key === k && x.sex === o.sex) || single.find(x => x.key === k && (!x.sex || !o.sex)))?.person);
  };
  const people = ids.map(id => ({ id, name: String(whoName(n, id)) }));
  // Nhớ theo chuỗi: người đánh số sau không làm đổi số đã ghi cho chuỗi này
  const given = new Map<string, string>();
  const outsider = (raw: string): string => { let x = given.get(raw); if (!x) { x = numberFor(raw); given.set(raw, x); } return x; };
  const numberFor = (raw: string): string => {
    // Việc chung: ghi số của từng người (#356), chữ không phải tên thì bỏ. "Acme: Carlos Vega", "Carlos Vega (Acme Corp)" không có ai đã biết
    // thì là một người kèm nơi làm, một số
    const parts = splitOwner(raw, people); const numberOf = (p: typeof parts[number]) => (p.id ? byId.get(p.id) : numbered(p.text));
    const nfc = raw.normalize('NFC'); const place = parts.some((p, i) => i > 0 && /[:|\n(]/.test(nfc.slice(parts[i - 1].end, p.from)));
    if (parts.length > 1 && (parts.some(numberOf) || (!place && parts.filter(p => p.named).length > 1))) return [...new Set(parts.filter(p => p.id || p.named).map(p => numberOf(p) || outsider(p.text)))].join(', ');
    const got = numbered(raw) || (parts.length === 1 && numberOf(parts[0])); if (got) return got;
    const person = personOf(raw); add(raw, person); return person;
  };
  // Người đứng một mình có số trước, để "A and B" dùng lại được các số đó
  outside.filter(soleName).forEach(outsider); outside.forEach(outsider);
  const found = outside.flatMap(raw => ownerNames(raw).map(({ main, title, calls }) => ({ main, calls, person: numbered(`${title} ${main}`) || byId.get(splitOwner(`${title} ${main}`, people)[0]?.id ?? '') || outsider(raw) })));
  for (const { main, person } of found) learn(main, person, nameWord);
  // "Tôi", "bạn" là từ thường, không phải tên
  for (const w of [...allLocales('common.me'), ...allLocales('common.you'), '']) { known.delete(key(w)); words.delete(key(w)); }
  const matcher = (keys: string[]) => {
    const list = [...new Set(keys)].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'));
    return list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null;
  };
  const re = matcher([...known.keys(), ...words.keys()]); const swap = nameReplacer([...calls, ...found]);
  const text = (s: string) => swap(literal.reduce((x, [re, person]) => x.replace(re, person), s.normalize('NFC')));
  const who = (id: string) => byId.get(id) || page('exporter.share.person', { n: byName.size + 1 });
  return {
    who, owner: a => ownerName(n, a, who, outsider),
    // Một từ (tên một từ, hay một từ của tên dài) chỉ thay khi viết hoa chữ đầu, đúng như đã gõ, hay là cả tiêu đề, cả tên thư mục:
    // "sáng mai" không phải Mai, "doanh thu" không phải Minh Thu, "Thanh toán" không phải Thanh
    label: s => (re ? text(s).normalize('NFC').replace(re, (m, at, all) => {
      const person = known.get(key(m)) || words.get(key(m)) || m; const next = /^\s+([\p{L}\p{M}]+)/u.exec(all.slice(at + m.length));
      if (next && isCompound(m, next[1])) return m;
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

/** Tiêu đề dài hơn chừng này chữ thì dùng cỡ chữ nhỏ */
const LONG_TITLE = 44;
/** Trang của ghi chú theo các lựa chọn. File không có trong assets (hay ảnh không phải PNG, JPEG) thì không nhúng.
    pdf: cùng nội dung, không âm thanh, không script, không ô tìm. Chân trang giấy (tên, ngày, số trang) do electron/share-pdf.ts vẽ từ
    <title> và <meta name="footer">. */
export function sharePage(n: Note, o: ShareOptions, assets: ShareAssets, kind: ShareKind = 'html'): SharePart[] {
  const out: SharePart[] = []; const add = (...p: SharePart[]) => { out.push(...p); };
  const lang = pageLang(n); const page = pageText(lang);
  const { who, owner, label, text } = names(n, o.redact, page);
  const audio = kind === 'html' && o.audio && assets[AUDIO] ? assets[AUDIO] : null;
  const image = (id: string, caption: string, time?: number) => {
    const a = assets[imageKey(id)]; const mime = a ? baseMime(a.type) : '';
    if (!o.images || !IMAGE_TYPES.includes(mime)) return false;
    add(`<figure><img alt="${esc(caption)}" src="data:${esc(mime)};base64,`, { asset: imageKey(id) }, `">${caption || time !== undefined ? `<figcaption>${time !== undefined ? stamp(time) : ''}${esc(caption)}</figcaption>` : ''}</figure>`);
    return true;
  };
  const stamp = (s: number) => { const time = fmtTimer(s); return audio ? `<button type="button" class="ts" data-t="${esc(s)}" aria-label="${esc(page('exporter.share.play', { time }))}">[${time}]</button>` : `<span class="ts">[${time}]</span>`; };

  const name = label(n.title); const title = esc(name); const comma = lang === 'ja' ? '、' : ', ';
  // Mỗi tên một khối: xuống dòng giữa hai người, không cắt giữa một tên
  const people = attendeesOf(n).map((id, i, all) => `<span class="name">${esc(who(id))}${i < all.length - 1 ? comma.trim() : ''}</span>`).join(comma.trim() === comma ? '' : ' ');
  const folder = o.filed && n.folder ? folderOf(n.folder) : null;
  // Ẩn tên thì bỏ nhãn và chú thích ảnh: app lưu nhãn bằng chữ thường, chú thích lấy từ tên file, không phân biệt được tên người với từ thường
  const tags = (o.redact || !o.filed ? [] : n.tags || []).filter(x => String(x || '').trim());
  const filed = [folder ? `${page('exporter.folder')} ${esc(label(folder.name))}` : '', tags.length ? `${page('exporter.tags')} ${esc(tags.join(comma))}` : ''].filter(Boolean).join(' · ');
  const minutes = minutesHtml(n, { lang, t: page, owner, text, summary: o.summary, quote: quotesOut(n, o, who, text) }); const when = meetingTime(lang, n);
  add(`<!DOCTYPE html>
<html lang="${esc(lang)}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${esc(kind === 'pdf' ? CSP_PDF : CSP)}"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="footer" content="${esc((lang === 'ja' ? ' ' : ', ') + shortDate(lang, n.date))}"><title>${title}</title><style>${STYLE}</style></head>
<body><main><header class="top"><div class="in"><h1${name.length > LONG_TITLE ? ' class="long"' : ''}>${title}</h1>${when ? `<p class="meta when">${esc(when)}</p>` : ''}${people ? `<p class="meta people">${people}</p>` : ''}${filed ? `<p class="meta filed">${filed}</p>` : ''}${minutes.wave}</div></header>
${minutes.band}
`);
  if (audio) {
    // Mime lấy từ file người dùng nhập: chỉ nhận dạng audio/… hay video/…, còn lại để trình duyệt tự nhận
    const m = baseMime(audio.type); const mime = /^(audio|video)\/[a-z0-9.+-]+$/.test(m) ? m : 'audio/webm';
    add(`<section class="player in"><audio id="audio" controls preload="metadata" aria-label="${esc(page('exporter.share.audio'))}" src="data:${esc(mime)};base64,`, { asset: AUDIO }, `"></audio><p id="noplay" hidden>${page('exporter.share.cantPlay')}</p></section>
`);
  }
  add(minutes.rest);
  const section = (heading: string, cls = 'sec') => `<section class="in"><div class="${esc(cls)}"><h2>${heading}</h2>`;
  if (o.notes && n.raw.trim()) {
    add(`${section(page('exporter.myNotes'))}<div class="body notes">`);
    const raw = n.raw.trim(); let last = 0;
    for (const m of raw.matchAll(MEDIA_RE)) {
      add(esc(text(raw.slice(last, m.index)))); last = m.index + m[0].length;
      const cap = o.redact ? '' : m[1];
      if (!image(m[2], cap)) add(esc(`[${cap || page('media.caption.default')}]`));
    }
    add(esc(text(raw.slice(last))), '</div></div></section>\n');
  }
  const shots = o.images ? n.shots || [] : [];
  if (shots.length) {
    add(`${section(page('media.shot.label'))}<div class="body">`);
    for (const s of shots) {
      const time = fmtTimer(s.t);
      if (s.kind === 'video') add(`<p class="clip">${page('exporter.share.clip', { time })}</p>`);
      else if (!image(s.id, page('media.shot.caption', { time }), audio ? s.t : undefined)) add(`<p class="clip">${page('media.shot.caption', { time })}</p>`);
    }
    add('</div></div></section>\n');
  }
  if (o.transcript && n.transcript.length) {
    // Theo cách xem đang chọn (#287). Song song: bản dịch ở dòng dưới
    const view = trView(n); const lineOf = (l: TranscriptLine) => { const x = shownLine(l, view); return esc(text(x.text)) + (x.tr ? `<br>${esc(text(x.tr))}` : ''); };
    const find = kind === 'html' ? `<div class="find" id="find" hidden><input type="search" id="q" autocomplete="off" aria-label="${esc(page('exporter.share.search'))}" placeholder="${esc(page('exporter.share.search'))}"><output id="hits" for="q"></output></div>` : '';
    add(`${section(page('exporter.transcript'), 'sec full')}${find}<ol class="lines" id="lines">
${n.transcript.map((l, i) => `<li>${stamp(lineTime(l, i))}<b>${esc(who(l[0]))}:</b> ${lineOf(l)}</li>`).join('\n')}
</ol></div></section>
`);
  }
  add(`${kind === 'html' ? `<footer class="in">${APP_NAME}</footer>` : ''}</main>${kind === 'html' ? `<script>${SCRIPT}</script>` : ''}</body></html>
`);
  return out;
}

/** Cỡ file (byte) của trang: chữ UTF-8 cộng base64 của từng file nhúng */
export function shareSize(parts: SharePart[], assets: ShareAssets): number {
  return new Blob(parts.filter((p): p is string => typeof p === 'string')).size
    + parts.reduce((sum, p) => sum + (typeof p === 'string' ? 0 : 4 * Math.ceil(assets[p.asset].size / 3)), 0);
}
