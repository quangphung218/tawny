import baloo700 from '@fontsource/baloo-2/files/baloo-2-latin-700-normal.woff2?inline';
import baloo700Ext from '@fontsource/baloo-2/files/baloo-2-latin-ext-700-normal.woff2?inline';
import baloo700Vi from '@fontsource/baloo-2/files/baloo-2-vietnamese-700-normal.woff2?inline';
import quick500 from '@fontsource/quicksand/files/quicksand-latin-500-normal.woff2?inline';
import quick700 from '@fontsource/quicksand/files/quicksand-latin-700-normal.woff2?inline';
import quick500Ext from '@fontsource/quicksand/files/quicksand-latin-ext-500-normal.woff2?inline';
import quick700Ext from '@fontsource/quicksand/files/quicksand-latin-ext-700-normal.woff2?inline';
import quick500Vi from '@fontsource/quicksand/files/quicksand-vietnamese-500-normal.woff2?inline';
import quick700Vi from '@fontsource/quicksand/files/quicksand-vietnamese-700-normal.woff2?inline';

/* ---------- STYLE của trang biên bản (#158, #350) ----------
   Hằng số, không bao giờ ghép dữ liệu ghi chú vào: CSP của trang chỉ cho đúng chuỗi này, theo hash. Font nằm trong chuỗi (khoảng 150 KB
   base64) nên trang mở được khi không có mạng. Chữ Nhật dùng font của máy người đọc.
   Cỡ chữ trên giấy bằng 3/4 cỡ trên màn hình, trừ chữ thường (15 px, khoảng 11 pt). */

// unicode-range chép từ @fontsource/quicksand/700.css (5.3.1). Baloo 2 từ bản 6 chia dải khác, nhưng ba file dưới đây vẫn có đủ chữ cũ
// nên dùng chung dải này, trang hiện như trước.
const VI = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';
const EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
// Thứ tự như @fontsource: hai subset cùng có một chữ thì subset ghi sau thắng
const FONTS = ([
  ['Baloo 2', 700, baloo700Vi, VI], ['Baloo 2', 700, baloo700Ext, EXT], ['Baloo 2', 700, baloo700, LATIN],
  ['Quicksand', 500, quick500Vi, VI], ['Quicksand', 500, quick500Ext, EXT], ['Quicksand', 500, quick500, LATIN],
  ['Quicksand', 700, quick700Vi, VI], ['Quicksand', 700, quick700Ext, EXT], ['Quicksand', 700, quick700, LATIN],
] as const).map(([name, weight, src, range]) => `@font-face{font-family:"${name}";font-weight:${weight};font-display:block;src:url("${src}") format("woff2");unicode-range:${range}}`).join('\n');

export const STYLE = `${FONTS}
:root{color-scheme:light;--ink:#2F2838;--ink-2:#574E63;--page:#FFFFFF;--paper:#FAF8FD;--dot:#DCD3E8;--band:#E6E0EE;--on-ink:#FFFFFF;--rule:#8F869B;--line:#D9D2E3;--brand:#5F4382;--focus:#5B3FA0;--label:205px}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--page);color:var(--ink);font:500 18px/1.5 "Quicksand","Hiragino Sans","Yu Gothic UI","Noto Sans CJK JP","Noto Sans JP",system-ui,sans-serif;overflow-wrap:anywhere;print-color-adjust:exact;-webkit-print-color-adjust:exact}
h1,h2,h3,.big,.num{font-family:"Baloo 2","Hiragino Sans","Yu Gothic UI","Noto Sans CJK JP","Noto Sans JP",system-ui,sans-serif;font-weight:700}
h2,h3{font-size:18px;line-height:1.5;margin:0}
h1,.big{text-wrap:balance}
p{margin:0}
ul,ol{list-style:none;margin:0;padding:0}
.in{max-width:924px;margin:0 auto;padding:0 20px}
.top{background:radial-gradient(circle at 11px 11px,var(--dot) 1.2px,transparent 1.7px) 0 0/22px 22px,var(--paper);padding-top:48px}
h1{font-size:60px;line-height:1.15;margin:0 0 14px}
h1.long,:lang(ja) h1{font-size:42px;line-height:1.2}
h1,.meta{width:fit-content;max-width:100%;background:var(--paper)}
.meta{color:var(--ink-2);font-size:17px;line-height:1.6}
.name{display:inline-block;max-width:100%}
.meta.when{color:var(--ink);font-weight:700}
.wave{position:relative;z-index:1;margin:26px 0 -4.1%}
.wave svg{display:block;width:100%;height:auto;overflow:visible}
.wave .narrow{display:none}
.bars{fill:none;stroke:var(--ink);stroke-width:5;stroke-linecap:round}
.flag{fill:var(--ink)}
.flag text{fill:var(--on-ink);text-anchor:middle}
.band{background:var(--band);padding:48px 0 34px}
.band.bare{padding:0;height:56px}
.band .in,.sec{position:relative}
.band h2,.sec>h2{position:absolute;width:calc(var(--label) - 16px)}
.band h2.over{position:static;width:auto;margin-bottom:12px}
.big{font-size:36px;line-height:1.3}
.big.small{font-size:26px}
:lang(ja) .big{font-size:28px;line-height:1.45}
:lang(ja) .big.small{font-size:22px}
.decided{margin-left:139px}
.decided li{display:flex;gap:30px;margin-bottom:14px}
.decided li>span,.decided li>div{min-width:0}
.said{margin:10px 0 12px;padding-left:15px;border-left:3px solid var(--rule);max-width:620px;font:500 16px/1.6 "Quicksand","Hiragino Sans","Yu Gothic UI","Noto Sans CJK JP","Noto Sans JP",system-ui,sans-serif}
.decided .flag{flex:none;width:36px;height:48px}
.small .flag{width:29px;height:38px;margin-top:-2px}
.small li{gap:37px}
.lead{margin-left:var(--label);font-size:30px;line-height:1.35;padding-bottom:14px;white-space:pre-line}
.lead.small{font-size:22px;line-height:1.45}
:lang(ja) .lead{font-size:24px;line-height:1.6}
:lang(ja) .lead.small{font-size:20px}
.sec{margin-top:40px}
.sec>.body{margin-left:var(--label);min-height:27px}
.sec p.text{white-space:pre-line}
.rows li{padding:9px 0;border-top:1px solid var(--line)}
.rows li:first-child{padding-top:0;border-top:0}
.tasks h2{position:static;width:auto;padding-bottom:6px;border-bottom:3px solid var(--ink)}
.group{display:grid;grid-template-columns:var(--label) minmax(0,1fr);padding:6px 0;border-top:1px solid var(--rule)}
h2+.group{border-top:0}
.group h3{padding:4px 16px 4px 0}
.group li{display:flex;justify-content:space-between;gap:24px;padding:4px 0}
.group li>span{min-width:0}
.group .due{flex:none;font-weight:700;font-variant-numeric:tabular-nums}
.group .due.said{flex:0 1 auto;max-width:45%;text-align:right}
.group .due.none{font-weight:500;color:var(--ink-2)}
.player{position:sticky;top:0;z-index:2;background:var(--page);padding-top:12px;padding-bottom:12px;margin-top:16px}
audio{display:block;width:100%}
.notes{white-space:pre-wrap}
figure{margin:0 0 16px}
.notes figure{margin:12px 0}
figure img{display:block;max-width:100%;border:1px solid var(--line);border-radius:8px}
figcaption,.clip{color:var(--ink-2);font-size:15px;margin-top:4px}
.full h2{position:static;width:auto;margin-bottom:10px;padding-bottom:6px;border-bottom:3px solid var(--ink)}
.find{display:flex;align-items:center;gap:12px;margin:0 0 14px}
.find input{flex:1;min-width:0;font:inherit;color:inherit;background:var(--page);border:1px solid var(--rule);border-radius:10px;padding:8px 12px}
.find output:empty{display:none}
.find output{color:var(--ink-2);font-size:15px;white-space:nowrap}
.lines li{margin:0 0 10px}
.ts{font:inherit;font-size:15px;font-variant-numeric:tabular-nums;color:var(--ink-2);background:none;border:0;padding:0;margin-right:6px}
button.ts:enabled{color:var(--brand);cursor:pointer;text-decoration:underline;text-underline-offset:3px}
footer.in{color:var(--ink-2);font-size:15px;margin-top:48px;margin-bottom:40px}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
[hidden]{display:none!important}
@media screen and (max-width:600px){
:root{--label:0px}
body{font-size:17px}
.top{padding-top:28px}
h1{font-size:38px}
h1.long,:lang(ja) h1{font-size:30px}
.wave{margin:20px 0 -10%}
.wave .wide{display:none}
.wave .narrow{display:block}
.band{padding:46px 0 24px}
.band h2,.sec>h2{position:static;width:auto;margin-bottom:8px}
.big{font-size:25px}
.big.small{font-size:21px}
:lang(ja) .big{font-size:22px}
:lang(ja) .big.small{font-size:19px}
.decided{margin-left:0}
.decided li,.small li{gap:14px}
.decided .flag{width:29px;height:38px;margin-top:-2px}
.lead{font-size:23px}
.lead.small{font-size:19px}
:lang(ja) .lead{font-size:20px}
:lang(ja) .lead.small{font-size:18px}
.group{grid-template-columns:minmax(0,1fr);padding:10px 0}
.group h3{padding:0}
.group li{gap:16px}
}
@media screen and (prefers-color-scheme:dark){:root{color-scheme:dark;--ink:#F1ECF7;--ink-2:#CFC7DA;--page:#16131B;--paper:#211D28;--dot:#3A3345;--band:#3A3244;--on-ink:#211D28;--rule:#6F6680;--line:#4F4760;--brand:#CDB3EA;--focus:#D3BCF0}}
@page{size:A4;margin:15mm 11mm 18mm}
@media print{
:root{--label:152px}
body{font-size:15px}
.in{max-width:none;padding:0 6mm}
.top{background:none;padding-top:5mm}
h1,.meta{background:none}
h1{font-size:45px;margin-bottom:10px}
h1.long,:lang(ja) h1{font-size:32px}
.meta{font-size:14px}
.wave{margin-top:20px}
h2,h3{font-size:15px}
h2{break-after:avoid}
.band{border-radius:3mm;padding:36px 0 18px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.band.bare{height:10mm;padding:0}
.big{font-size:27px}
.big.small{font-size:20px}
:lang(ja) .big{font-size:21px}
:lang(ja) .big.small{font-size:17px}
.decided{margin-left:103px}
.decided li{gap:22px;margin-bottom:12px}
.said{margin:6px 0 8px;font-size:13.5px}
.decided .flag{width:27px;height:36px;margin-top:0}
.small li{gap:27px}
.small .flag{width:22px;height:29px;margin-top:-1px}
.lead{font-size:23px}
.lead.small{font-size:17px}
:lang(ja) .lead{font-size:18px}
:lang(ja) .lead.small{font-size:16px}
.sec{margin-top:30px}
.sec>.body{min-height:23px}
.rows li{padding:7px 0}
.group{display:flow-root;padding:4px 0}
.group h3{float:left;width:var(--label);padding:3px 12px 3px 0}
.group ul{margin-left:var(--label)}
.group li{padding:3px 0}
.lines li{margin-bottom:8px}
figcaption,.clip,.ts{font-size:12.5px}
figure img{max-height:200mm}
.player,.find,footer{display:none}
li,figure,.group:not(:has(li:nth-child(5))){break-inside:avoid}
.group li:nth-child(-n+3):not(:last-child){break-after:avoid}
p,li{orphans:2;widows:2}
}`;
