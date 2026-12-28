import { mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { models, setRow } from '../../src/desktop/model-status';
import { loadModels, modelAction } from '../../src/desktop/whisper-models';
import { comp, setFront } from '../../src/detect/companion';
import { STAY_MS } from '../../src/detect/voices';
import { onClick } from '../../src/events/click';
import { onContentClick } from '../../src/events/content';
import { onSubmit } from '../../src/events/forms';
import { media } from '../../src/recording/capture';
import { appendLine, dropLine, fixLine, newLines } from '../../src/recording/live';
import { enterReading, stageStart } from '../../src/recording/live-stage';
import { holdTranslate, startTranslateRec, syncTranslate, translateFixed, translateNew } from '../../src/recording/live-translate';
import { noteVoice } from '../../src/recording/line-voice';
import { render } from '../../src/router';
import { recCaptureMenu } from '../../src/screens/editor';
import { LATE_MS } from '../../src/transcript/translate';

/* #287, #328, #329: nút Dịch, chỗ hiện bản dịch ở màn đang ghi và dữ liệu gửi cửa sổ nổi. window.tawny giả; server thật: translate-server.test.ts */
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
const ROW = { id: 'hy', file: 'Hy-MT3-1.8B-Q4_K_M.gguf', sizeMB: 1348, quality: 0, speed: 0, sha256: '', url: '', state: 'ready', have: 0, total: 0, active: false };
let n: any; let row: any; let calls: string[]; let asks: { a: any; done: (tr: string) => void }[]; let views: any[]; let lines: any[][];
const list = () => ({ models: [], bundled: null, free: 9e9, dir: '', ready: true, translate: row });
const button = () => $<HTMLButtonElement>('#rec-translate');
const click = (el: Element | null) => { expect(el).not.toBeNull(); const e = { target: el, preventDefault() {} } as any; onClick(e); onContentClick(e); };
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const big = () => $('.rl-say')!.textContent; const orig = () => $('.rl-orig')!.textContent;
const say = (text: string, at: number, track: 'me' | 'them' = 'them', lang = 'en') => { const l: any = [track === 'me' ? 'me' : 'spk2', text, at, at + 1]; noteVoice(l, track); appendLine(n, l); translateNew(n, l, track, lang); return l; };
const progress = (more: any) => { row = { ...row, ...more }; setRow(row); };

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-10-02T13:45:00') }); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.uiLang = 'en';
  calls = []; asks = []; views = []; lines = []; row = { ...ROW };
  (window as any).tawny = { platform: 'darwin',
    whisperModels: { list: async () => list(), onProgress() {}, async download(id: string) { calls.push('download ' + id); row = { ...row, state: 'downloading', total: 1000 }; return list(); }, async pause(id: string) { calls.push('pause ' + id); row = { ...row, state: 'partial' }; return list(); },
      cancel: async () => list(), use: async () => ({ result: 'ok', list: list() }), remove: async (id: string) => { calls.push('remove ' + id); return { result: 'active', list: list() }; } },
    translate: { start: async () => { calls.push('start'); return true; }, line: (a: any) => new Promise<string>(done => { asks.push({ a, done }); }), abort: (id: number) => { calls.push('abort ' + id); }, stop: () => { calls.push('stop'); } },
    popup: { show: (v: any) => { views.push(v); }, hide() {}, live() {}, lines: (l: any[]) => { lines.push(l); }, notify() {}, openMain() {}, onAction() {} } };
  n = blankNote('Họp nhóm'); Object.assign(n, { tsource: 'whisper-pending', attendees: ['me', 'Lan Anh', 'spk3'] }); state.notes.unshift(n); history.replaceState(null, '', '#/note/' + n.id);
  Object.assign(ui, { current: null, scroll: {}, chatOpen: false, noteTab: 'mine', tBar: null, tEdit: null }); Object.assign(media, { channels: 'mic+system', live: { session: { ok: true, turns: [] } } });
  Object.assign(rec, { active: true, noteId: n.id, paused: false, mode: 'real', seconds: 30, other: 'on', otherWarn: false, micWarn: '' }); recCfg().vocab = 'Contour\nTawny';
  await loadModels(); newLines(n); stageStart(n.id); startTranslateRec(); render();
});
afterEach(() => { Object.assign(rec, { active: false, noteId: null, paused: false, mode: null, other: '' }); syncTranslate(); Object.assign(media, { live: null, channels: '' }); models.list = null; setFront('front'); if (comp.timer) clearInterval(comp.timer); comp.timer = null; render(); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); });

describe('nút Dịch', () => {
  it('mặc định tắt: không chạy server, không gửi câu nào; bật thì dịch từ câu sau, tắt thì server dừng và câu đang dịch bị huỷ', async () => {
    expect(button()!.getAttribute('aria-pressed')).toBe('false'); expect(button()!.getAttribute('aria-label')).toBe('Translate to Vietnamese'); say('Before.', 1); expect(calls).toEqual([]); expect(asks).toEqual([]);
    click(button()); expect(calls).toEqual(['start']); expect(recCfg().translate).toBe(true); expect(button()!.getAttribute('aria-pressed')).toBe('true'); expect(asks).toEqual([]);
    const a = say('After.', 3); expect(asks.map(x => x.a.text)).toEqual(['After.']);
    click(button()); expect(calls).toEqual(['start', 'abort ' + asks[0]!.a.id, 'stop']); expect(recCfg().translate).toBe(false); asks[0]!.done('Sau.'); await tick(); say('Off.', 5); expect(asks).toHaveLength(1); expect(a[1]).toBe('After.');
  });
  it('đã bật từ lần trước: bắt đầu ghi là chạy server; dừng ghi là dừng server', () => { recCfg().translate = true; startTranslateRec(); expect(calls).toEqual(['start']); rec.active = false; syncTranslate(); expect(calls).toEqual(['start', 'stop']); });
  it('chưa có model chép lời, không mở được lời thoại trực tiếp, trình duyệt chép, bản mẫu: ẩn nút', () => {
    const shown = () => { render(); return !!button(); }; expect(shown()).toBe(true);
    // Chưa có model chép lời thì startLiveTap không chạy, media.live là null
    const live = media.live; media.live = null; expect(shown()).toBe(false); media.live = live;
    n.tsource = 'browser'; expect(shown()).toBe(false); n.tsource = 'whisper-pending'; rec.mode = 'sample'; expect(shown()).toBe(false); rec.mode = 'real'; expect(shown()).toBe(true);
  });
  it('ghi một nguồn, bản web hay app không có llama-server: không có nút, không chạy server', () => {
    recCfg().translate = true; media.channels = ''; syncTranslate(); render(); expect(button()).toBeNull();
    media.channels = 'mic+system'; models.list!.translate = null; syncTranslate(); render(); expect(button()).toBeNull(); expect(calls).toEqual([]);
  });
  it('chưa có model: hỏi kèm cỡ, huỷ thì không tải; đồng ý thì tải nền có phần trăm, tải xong tự dịch', async () => {
    row = { ...ROW, state: 'none' }; await loadModels(); render(); click(button()); expect($('.modal')!.textContent).toContain('Download the translation model?'); expect($('.modal')!.textContent).toMatch(/1[.,]3\d? GB/); expect(calls).toEqual([]);
    click($('.modal-foot [data-action="close-modal"]')); await tick(200); expect($('.modal')).toBeNull(); expect(recCfg().translate).toBe(false); expect(calls).toEqual([]);
    click(button()); $('[data-action="confirm-ok"]')!.click(); await tick(); expect(calls).toEqual(['download hy']);
    progress({ have: 420 }); expect(button()!.textContent).toContain('42%'); expect(button()!.getAttribute('aria-label')).toContain('42%'); say('Early.', 1); expect(asks).toEqual([]);
    progress({ state: 'ready' }); expect(calls).toEqual(['download hy', 'start']); expect(button()!.textContent).toContain('Translate'); say('Now.', 3); expect(asks).toHaveLength(1);
  });
  it('tắt lúc đang tải: tạm dừng, bật lại thì tải tiếp không hỏi lại', async () => {
    row = { ...ROW, state: 'none' }; await loadModels(); recCfg().translate = true; await (window as any).tawny.whisperModels.download('hy'); progress({ have: 100 }); render(); calls = [];
    click(button()); await tick(); expect(calls).toEqual(['pause hy']); expect(recCfg().translate).toBe(false); click(button()); await tick(); expect(calls).toEqual(['pause hy', 'download hy']); expect($('.modal')).toBeNull();
  });
  it('lời thoại trực tiếp lỗi giữa chừng: server dừng, nút biến mất', () => {
    click(button()); expect(calls).toEqual(['start']); media.live!.session = { ok: false, turns: [] } as any; holdTranslate(false); expect(calls).toEqual(['start', 'stop']); expect(button()).toBeNull();
  });
  it('mất mạng: vẫn chờ tải tiếp, ghi và chép lời không đổi; tải hỏng hẳn thì nút về tắt và nói lý do một lần', async () => {
    row = { ...ROW, state: 'downloading', have: 100, total: 1000 }; await loadModels(); recCfg().translate = true; progress({ have: 200 }); progress({ state: 'partial', error: 'network' }); expect(recCfg().translate).toBe(true); expect(button()!.textContent).toBe('Offline'); expect(button()!.classList.contains('is-getting')).toBe(true); expect(button()!.getAttribute('aria-label')).toContain('Translate to Vietnamese. '); progress({ state: 'partial', error: 'stalled' }); expect(toasts()).toHaveLength(1);
    say('Still here.', 1); expect(big()).toBe('Still here.'); progress({ state: 'downloading', error: '' }); progress({ state: 'none', error: 'checksum' }); progress({ state: 'none', error: 'checksum' }); expect(recCfg().translate).toBe(false); expect(toasts()).toHaveLength(2); expect(button()!.getAttribute('aria-pressed')).toBe('false');
  });
  it('cửa sổ hẹp: mục trong menu "+"', () => {
    const w = innerWidth; const labels = () => { recCaptureMenu(n.id, $('.rl [data-action="rec-stop"]')!); const l = [...document.querySelectorAll('.menu [data-action="rec-translate"]')].map(x => x.textContent!.trim()); return l; };
    expect(labels()).toEqual([]); (window as any).innerWidth = 700; expect(labels()).toEqual(['Translate to Vietnamese']); (window as any).innerWidth = w;
  });
});

describe('màn đang ghi (#329)', () => {
  beforeEach(() => { click(button()); });
  it('câu gốc hiện to ngay cùng "Translating…"; bản dịch tới thì vào chỗ đó, câu gốc lên trên; câu sau thay sau khi bản dịch đứng đủ 1,5 giây', async () => {
    say('Hello there.', 1); expect([big(), orig()]).toEqual(['Hello there.', 'Translating…']); expect($('.rl-say')!.classList.contains('is-src')).toBe(true);
    await tick(1000); asks[0]!.done('Xin chào.'); await tick(); expect([big(), orig()]).toEqual(['Xin chào.', 'Hello there.']); expect($('.rl-say')!.classList.contains('is-src')).toBe(false);
    say('Next one.', 3); await tick(STAY_MS - 1); expect(big()).toBe('Xin chào.'); await tick(1); expect([big(), orig()]).toEqual(['Next one.', 'Translating…']);
    const old = $('.t-line[data-i="0"]')!; expect([old.querySelector('.t-text')!.textContent, old.querySelector('.t-tr')!.textContent]).toEqual(['Hello there.', 'Xin chào.']); expect(n.transcript[0]).toEqual(['spk2', 'Hello there.', 1, 2]);
  });
  it('bản dịch tới sau khi câu khác đã lớn: vào đúng dòng của nó, không gỡ node', async () => {
    say('One.', 1); await tick(STAY_MS); say('Two.', 3); const text = $('.t-line[data-i="0"] .t-text'); asks[0]!.done('Một.'); await tick(); expect($('.t-line[data-i="0"] .t-tr')!.textContent).toBe('Một.'); expect($('.t-line[data-i="0"] .t-text')).toBe(text); expect(big()).toBe('Two.');
    render(); expect($('.t-line[data-i="0"] .t-tr')!.textContent).toBe('Một.');
  });
  it('dịch lỗi hay trễ hơn 8 giây: câu gốc ở lại, không báo lỗi', async () => {
    say('Fails.', 1); asks[0]!.done(''); await tick(); expect([big(), orig()]).toEqual(['Fails.', '']);
    await tick(STAY_MS); say('Slow.', 3); await tick(LATE_MS); expect(calls.at(-1)).toBe('abort ' + asks[1]!.a.id); asks[1]!.done('Muộn.'); await tick(); expect([big(), orig()]).toEqual(['Slow.', '']); expect(toasts()).toEqual([]);
  });
  it('chỉ câu tiếng Anh của người khác; whisper bận thì chờ; gửi kèm các câu trước và tên có trong câu', async () => {
    say('Tôi nói.', 1, 'me'); say('Nói tiếng Việt.', 2, 'them', 'vi'); expect(asks).toEqual([]); expect(orig()).toBe('');
    holdTranslate(true); say('Ask Lan about Contour.', 4); expect(asks).toEqual([]); holdTranslate(false); expect(asks[0]!.a).toMatchObject({ text: 'Ask Lan about Contour.', before: ['Nói tiếng Việt.'], names: ['Lan', 'Contour'] });
  });
  it('câu tiếng Nhật của người khác cũng được dịch, tên viết katakana có trong danh sách thì gửi kèm (#287)', () => {
    say('来週、ランさんに送ります。', 1, 'them', 'ja'); expect(asks[0]!.a).toMatchObject({ text: '来週、ランさんに送ります。', alias: [['ラン', 'Lan', expect.any(String)]] }); say('私です。', 3, 'me', 'ja'); expect(asks).toHaveLength(1);
  });
  it('bật dịch lúc ghi: ghi chú nhớ để dịch sau cuộc họp, kèm phụ đề đã hiện; tắt giữa chừng thì thôi', async () => {
    expect(n.tr).toEqual({ on: true }); say('One.', 1); asks[0]!.done('Một.'); await tick(); say('Two.', 3); asks[1]!.done(''); await tick(); expect(n.captions).toEqual([[1, 2, 'Một.']]); click(button()); expect(n.tr).toBeUndefined();
  });
  it('hộp Tên và thuật ngữ mở được từ menu "+" của thanh ghi; tên vừa thêm dùng cho câu sau; danh sách không hiện ở màn đang ghi', () => {
    recCaptureMenu(n.id, $('.rl [data-action="rec-stop"]')!); const item = [...document.querySelectorAll('.menu [data-action="terms-open"]')].at(-1)!; expect(item.textContent).toContain('Names and terms'); click(item); const i = $<HTMLInputElement>('#term-new')!; i.value = 'Kubernetes';
    onSubmit({ target: i.form!, preventDefault() {} } as any); expect(document.querySelector('.rl')!.textContent).not.toContain('Kubernetes'); say('We use Kubernetes.', 9); expect(asks.at(-1)!.a.names).toEqual(['Kubernetes']);
  });
  it('dừng ghi giữa lúc dịch: câu đang dịch bị huỷ, server dừng, lời thoại chỉ có câu gốc', async () => {
    say('Half way.', 1); rec.active = false; syncTranslate(); expect(calls.slice(-2)).toEqual(['abort ' + asks[0]!.a.id, 'stop']); asks[0]!.done('Giữa chừng.'); await tick(); render(); expect($('.t-tr')).toBeNull(); expect(n.transcript).toEqual([['spk2', 'Half way.', 1, 2]]);
  });
  /** Kết quả của một câu × chỗ câu đang đứng: ở ô nào cũng hết "Translating…", câu gốc còn nguyên */
  const ENDS: Record<string, () => Promise<unknown>> = {
    'dịch xong': async () => { asks[0]!.done('Xong.'); }, 'lỗi': async () => { asks[0]!.done(''); }, 'quá 8 giây': () => tick(LATE_MS), 'bị huỷ': async () => { click(button()); },
  };
  for (const [end, go] of Object.entries(ENDS)) for (const place of ['câu lớn', 'câu trước', 'đang đọc lại']) it(`${end} × ${place}`, async () => {
    say('Source.', 1); if (place !== 'câu lớn') { await tick(STAY_MS); say('Mine.', 3, 'me'); expect(big()).toBe('Mine.'); } if (place === 'đang đọc lại') enterReading(0);
    await go(); await tick(); const done = end === 'dịch xong';
    expect(orig()).toBe(place === 'câu lớn' && done ? 'Source.' : ''); expect($('.t-line[data-i="0"] .t-text')!.textContent).toBe('Source.'); expect($('.t-line[data-i="0"] .t-tr')!.textContent).toBe(done ? 'Xong.' : ''); if (place === 'câu lớn') expect(big()).toBe(done ? 'Xong.' : 'Source.');
    render(); expect($('.t-line[data-i="0"] .t-tr')?.textContent || '').toBe(done ? 'Xong.' : '');
  });
  it('sửa chữ của dòng trước hay sau khi bản dịch tới, gỡ dòng lúc đang dịch: không còn bản dịch của chữ cũ', async () => {
    const a = say('Wrong.', 1); a[1] = 'Right.'; asks[0]!.done('Sai.'); await tick(); render(); expect([big(), orig()]).toEqual(['Right.', '']);
    await tick(STAY_MS); const b = say('Two.', 3); asks[1]!.done('Hai.'); await tick(); expect(big()).toBe('Hai.'); b[1] = 'Two two.'; render(); expect([big(), orig()]).toEqual(['Two two.', '']);
    await tick(STAY_MS); const c = say('Gone.', 5); dropLine(n, c); asks[2]!.done('Mất.'); await tick(); expect(big()).toBe('Two two.'); expect(document.body.textContent).not.toContain('Mất.');
  });
  it('tạm dừng ghi lúc còn câu chờ dịch: bản dịch vẫn tới, ghi tiếp thì dịch tiếp', async () => {
    say('Before pause.', 1); rec.paused = true; render(); asks[0]!.done('Trước khi dừng.'); await tick(); expect(big()).toBe('Trước khi dừng.'); rec.paused = false; render(); await tick(STAY_MS); say('After.', 5); expect(asks).toHaveLength(2); expect(calls).toEqual(['start']);
  });
  it('trình đọc màn hình không đọc từng bản dịch', () => { say('Hello.', 1); expect($('.rl-orig')!.closest('[aria-live]')?.getAttribute('aria-live') || 'off').toBe('off'); });
});

it('cửa sổ nổi (#328): nhận trạng thái chờ, rồi bản dịch; tắt dịch thì khung về như cũ', async () => {
  click(button()); setFront('hidden'); expect(views.at(-1)).toMatchObject({ kind: 'bar', tr: true }); say('Hello.', 1); await tick(300); expect(lines.at(-1)!.at(-1)).toMatchObject({ text: 'Hello.', tr: '', wait: true });
  asks[0]!.done('Xin chào.'); await tick(300); expect(lines.at(-1)!.at(-1)).toMatchObject({ text: 'Hello.', tr: 'Xin chào.' }); expect(lines.at(-1)!.at(-1).wait).toBeUndefined(); click(button()); await tick(300); expect(views.at(-1).tr).toBeUndefined();
});

it('Model AI: dòng model dịch có cỡ và nút tải, không có chất lượng hay nút Dùng; đang dùng thì báo tắt dịch trước', async () => {
  row = { ...ROW, state: 'none' }; await loadModels(); rec.active = false; history.replaceState(null, '', '#/settings/ai'); render(); const r = $('#tr-table')!; expect(r.textContent).toContain('Hy-MT3-1.8B'); expect(r.textContent).toMatch(/1[.,]3\d? GB/); expect(r.textContent).not.toContain('Quality'); expect(r.querySelector('[data-action="wm-download"]')).not.toBeNull();
  progress({ state: 'ready' }); expect($('#tr-table [data-action="wm-use"]')).toBeNull(); expect($('#tr-table [data-action="wm-remove"]')).not.toBeNull();
  await modelAction('wm-remove', 'hy'); $('[data-action="confirm-ok"]')!.click(); await tick(); expect(calls).toContain('remove hy'); expect(toasts().join()).toContain('Turn off the translation first');
});

describe('dòng trước đổi phần cuối vì câu chưa hết (#330)', () => {
  const fix = (l: any, text: string) => { const was = l[1]; const ok = fixLine(n, l, text, l[3]); if (ok) translateFixed(n, l, was); return ok; };
  it('đã dịch: chỉ đổi dấu câu thì giữ bản dịch, đổi chữ thì dịch lại theo chữ mới', async () => {
    click(button()); const a = say('We asked for three more.', 1); asks[0]!.done('Xin thêm ba.'); await tick(); expect(big()).toBe('Xin thêm ba.');
    expect(fix(a, 'We asked for three more')).toBe(true); expect(big()).toBe('Xin thêm ba.'); expect(orig()).toBe('We asked for three more'); expect(asks).toHaveLength(1);
    expect(fix(a, 'We asked for')).toBe(true); expect(asks.map(x => x.a.text)).toEqual(['We asked for three more.', 'We asked for']); asks[1]!.done('Chúng tôi xin.'); await tick(); expect(big()).toBe('Chúng tôi xin.');
  });
  it('đang dịch: bỏ request cũ, dịch theo chữ mới', async () => {
    click(button()); const a = say('It is 100.', 1); fix(a, 'It is'); expect(calls).toContain('abort ' + asks[0]!.a.id); await tick(); expect(asks.map(x => x.a.text)).toEqual(['It is 100.', 'It is']);
    asks[0]!.done('Là 100.'); await tick(); expect(document.body.textContent).not.toContain('Là 100.'); asks[1]!.done('Đó là'); await tick(); expect(big()).toBe('Đó là');
  });
  it('chưa bật dịch: đổi chữ, không gửi gì', () => { const a = say('It is 100.', 1); expect(fix(a, 'It is')).toBe(true); expect(big()).toBe('It is'); expect(asks).toEqual([]); });
});
