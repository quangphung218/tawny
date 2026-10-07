import { $, esc, icon } from '../core/dom';
import { morph } from '../core/morph';
import { mascot } from '../shell/widgets';
import { policyItems } from './settings';

/* =====================================================================
   ONBOARDING
   ===================================================================== */
export let ob: Record<string, any> = { step: 0, name: '' };
let shownStep = -1; // bước đang hiện: chỉ đặt focus vào ô tên khi vừa tới bước 1, không giành focus mỗi lần vẽ lại
export function renderOnboarding() {
  $('#app').classList.add('hidden'); $('#bottom-nav').classList.add('hidden'); $('#recbar-root').innerHTML = '';
  const root = $('#onboard-root');
  const dots = `<div class="dots" aria-hidden="true">${[0, 1].map(i => `<i class="${i <= ob.step ? 'is-on' : ''}"></i>`).join('')}</div>`;
  let body = '';
  if (ob.step === 0) {
    body = `${mascot('done')}<div class="od-stack" style="text-align:center;--od-gap:8px"><span class="eyebrow">Bước 1 / 2</span><h1>Xin chào, mình là Cú Nốt!</h1><p class="muted" style="max-width:46ch;margin:0 auto">Họp xong là có ghi chú, không phải ngồi chép lại.</p></div>
      <ol class="value-steps" aria-label="Cú Nốt giúp bạn thế nào">${[['mic', 'Ghi âm', 'Bạn chỉ cần nghe và gõ vài ý'], ['sparkles', 'Tóm tắt', 'Có quyết định và việc cần làm sau vài giây'], ['tasks', 'Theo dõi việc', 'Mọi việc gom về một chỗ']].map(([ic, t, d], i) => `<li><span class="vs-icon" aria-hidden="true">${icon(ic)}</span><span class="od-field"><strong>${i + 1}. ${t}</strong><span>${d}</span></span></li>`).join('')}</ol>
      <form class="od-stack" style="--od-gap:16px" data-form="ob-name" novalidate>
        <div class="field"><label for="ob-name">Mình nên gọi bạn là gì? <span class="small muted">(không bắt buộc)</span></label><input class="input" id="ob-name" name="name" value="${esc(ob.name)}" placeholder="Ví dụ: Tuấn Anh" autocomplete="name"></div>
        <div class="od-row" style="justify-content:center"><button type="submit" class="btn btn-primary btn-lg">Tiếp tục ${icon('chevron')}</button></div>
      </form>`;
  } else {
    body = `<div class="od-stack" style="--od-gap:8px"><span class="eyebrow">Bước 2 / 2</span><h2>Dữ liệu của bạn ở đâu</h2><p class="muted">Đọc nhanh 7 điều trước khi bắt đầu ghi âm.</p></div>
      <ol class="policy-list ob-policy" aria-label="Chính sách quyền riêng tư">${policyItems().map(([t, d]) => `<li><strong>${t}</strong><span>${d}</span></li>`).join('')}</ol>
      <div class="field ob-agree ${ob.agreeError ? 'has-error' : ''}" id="ob-agree-field"><label class="check"><input type="checkbox" id="ob-agree" data-action="ob-agree" ${ob.agree ? 'checked' : ''} aria-describedby="ob-agree-err"><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main"><strong>Tôi đã đọc và đồng ý</strong> với chính sách quyền riêng tư của Cú Nốt</span><span class="small muted">Xem lại hoặc tải về lúc nào cũng được ở Cài đặt › Quyền riêng tư.</span></span></label>
        <span class="error" id="ob-agree-err">${icon('alert', 'icon icon-sm')}<span>Tích vào ô này để bắt đầu dùng Cú Nốt.</span></span></div>
      <div class="od-row" style="justify-content:space-between"><button type="button" class="btn" data-action="ob-back">${icon('back')}Quay lại</button><button type="button" class="btn btn-primary btn-lg" data-action="ob-finish" ${ob.agree ? '' : 'aria-disabled="true"'}>${icon('sparkles')}Đồng ý và bắt đầu</button></div>`;
  }
  // Vẽ lại (đổi bước, đổi giao diện sáng/tối…) chỉ đổi phần khác: mascot, ô tên đang gõ và focus được giữ
  const entered = !root.firstElementChild || shownStep !== ob.step; shownStep = ob.step;
  morph(root, `<div class="onboard"><div class="card onboard-card" role="region" aria-label="Thiết lập lần đầu">${dots}${body}</div></div>`);
  const inp = $('#ob-name'); if (inp && ob.step === 0 && entered) inp.focus();
}
