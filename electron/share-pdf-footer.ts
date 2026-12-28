/** Chân trang giấy: "Tên cuộc họp, 24/12/2026" bên trái, "1/2" bên phải. Tên lấy từ <title>, phần sau tên từ <meta name="footer">
    của trang (src/export/share-page.ts). Hai chỗ đó đã escape nên không chứa thẻ; mẫu khác thì không in chân trang. Chromium vẽ chân trang ở một
    tài liệu riêng: chép @font-face của trang sang để dùng cùng font. */
export function footerTemplate(html: string): string | null {
  const head = html.slice(0, Math.max(0, html.indexOf('<style>')));
  const after = /<meta name="footer" content="([^"<>]*)">/.exec(head)?.[1]; const title = /<title>([^<>]*)<\/title>/.exec(head)?.[1];
  if (after === undefined || title === undefined) return null;
  const from = head.length + '<style>'.length; const fonts = (html.slice(from, html.indexOf('</style>', from)).match(/@font-face\{[^{}]*\}/g) || []).join('');
  // Chữ mẫu mặc định của Chromium nhỏ theo khổ giấy: ghi rõ cỡ. Lề 17 mm bằng lề chữ của trang
  return `<style>${fonts}#footer{padding:0!important}.f{width:100%;min-width:0;margin:0 17mm 8mm;display:flex;gap:16px;font:700 8.5px Quicksand,"Hiragino Sans","Yu Gothic UI","Noto Sans CJK JP",sans-serif;color:#574E63;-webkit-print-color-adjust:exact}.t{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.d{flex:none;margin-left:-16px;white-space:pre}.n{flex:none;margin-left:auto}</style>`
    + `<div class="f"><span class="t">${title}</span><span class="d">${after}</span><span class="n"><span class="pageNumber"></span>/<span class="totalPages"></span></span></div>`;
}
