import { $, esc, icon } from '../core/dom';
import { morph } from '../core/morph';
import { t } from '../i18n';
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
    body = `${mascot('done')}<div class="od-stack" style="text-align:center;--od-gap:8px"><span class="eyebrow">${t('onboarding.step', { n: 1 })}</span><h1>${t('onboarding.hello')}</h1><p class="muted" style="max-width:46ch;margin:0 auto">${t('onboarding.lead')}</p></div>
      <ol class="value-steps" aria-label="${t('onboarding.valueLabel')}">${[['mic', t('onboarding.value.record'), t('onboarding.value.recordDesc')], ['sparkles', t('onboarding.value.summary'), t('onboarding.value.summaryDesc')], ['tasks', t('onboarding.value.tasks'), t('onboarding.value.tasksDesc')]].map(([ic, ttl, d], i) => `<li><span class="vs-icon" aria-hidden="true">${icon(ic)}</span><span class="od-field"><strong>${i + 1}. ${ttl}</strong><span>${d}</span></span></li>`).join('')}</ol>
      <form class="od-stack" style="--od-gap:16px" data-form="ob-name" novalidate>
        <div class="field"><label for="ob-name">${t('onboarding.nameLabel')} <span class="small muted">${t('onboarding.optional')}</span></label><input class="input" id="ob-name" name="name" value="${esc(ob.name)}" placeholder="${t('onboarding.namePlaceholder')}" autocomplete="name"></div>
        <div class="od-row" style="justify-content:center"><button type="submit" class="btn btn-primary btn-lg">${t('onboarding.continue')} ${icon('chevron')}</button></div>
      </form>`;
  } else {
    body = `<div class="od-stack" style="--od-gap:8px"><span class="eyebrow">${t('onboarding.step', { n: 2 })}</span><h2>${t('onboarding.dataTitle')}</h2><p class="muted">${t('onboarding.dataLead')}</p></div>
      <ol class="policy-list ob-policy" aria-label="${t('onboarding.policyLabel')}">${policyItems().map(([ttl, d]) => `<li><strong>${ttl}</strong><span>${d}</span></li>`).join('')}</ol>
      <div class="field ob-agree ${ob.agreeError ? 'has-error' : ''}" id="ob-agree-field"><label class="check"><input type="checkbox" id="ob-agree" data-action="ob-agree" ${ob.agree ? 'checked' : ''} aria-describedby="ob-agree-err"><span class="box">${icon('check')}</span><span class="check-text"><span class="check-text-main">${t('onboarding.agree')}</span><span class="small muted">${t('onboarding.agreeHint')}</span></span></label>
        <span class="error" id="ob-agree-err">${icon('alert', 'icon icon-sm')}<span>${t('onboarding.agreeError')}</span></span></div>
      <div class="od-row" style="justify-content:space-between"><button type="button" class="btn" data-action="ob-back">${icon('back')}${t('common.back')}</button><button type="button" class="btn btn-primary btn-lg" data-action="ob-finish" ${ob.agree ? '' : 'aria-disabled="true"'}>${icon('sparkles')}${t('onboarding.finish')}</button></div>`;
  }
  // Vẽ lại (đổi bước, đổi giao diện sáng/tối…) chỉ đổi phần khác: mascot, ô tên đang gõ và focus được giữ
  const entered = !root.firstElementChild || shownStep !== ob.step; shownStep = ob.step;
  morph(root, `<div class="onboard"><div class="card onboard-card" role="region" aria-label="${t('onboarding.regionLabel')}">${dots}${body}</div></div>`);
  const inp = $('#ob-name'); if (inp && ob.step === 0 && entered) inp.focus();
}
