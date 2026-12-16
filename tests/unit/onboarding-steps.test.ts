import { freezeTime, mem, mountApp } from './helpers/env';
import { netError, stubChat } from './helpers/llm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickQuick, probeLocal, quick } from '../../src/ai/quick-setup';
import { aiCfg, defaultAI, peekAI } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { onClick, wipeAll } from '../../src/events/click';
import { onInput, onSubmit } from '../../src/events/forms';
import { render } from '../../src/router';
import { setLocale } from '../../src/i18n';
import { ob, patchObStatus, renderOnboarding, resetOnboarding } from '../../src/screens/onboarding';

/* #190 Onboarding một màn: owl, 3 câu quyền riêng tư + link chính sách đầy đủ, tên (không bắt buộc), hai thẻ tự dò
   (Lời thoại, Tóm tắt), nút Bắt đầu dùng Tawny. Bấm Bắt đầu là đồng ý: policyAccepted ghi như trước. */

const $ = (s: string) => document.querySelector<HTMLElement>(s);
const click = (sel: string) => { const el = $(sel); expect(el, sel).not.toBeNull(); onClick({ target: el, preventDefault() {} }); };
const TAGS = { models: [{ name: 'qwen2.5:7b' }, { name: 'llama3.2:3b' }, { name: 'gpt-oss:120b-cloud' }] };
const type = (v: string) => { const inp = $('#ob-name') as HTMLInputElement; inp.value = v; onInput({ target: inp }); return inp; };

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = false;
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  // Không có Ollama/LM Studio: mặc định mọi lần dò đều lỗi mạng
  stubChat(() => netError());
  resetOnboarding();
  render();
});
afterEach(() => { delete (window as any).tawny; vi.useRealTimers(); });

describe('#215, #222 thẻ Lời thoại không nói "trên máy"', () => {
  afterEach(() => setLocale('en'));
  const ready = (lang: string) => {
    setLocale(lang);
    state.settings.ai = defaultAI(); state.settings.ai.stt.provider = 'local-stt';
    resetOnboarding(); document.querySelector('#onboard-root')!.innerHTML = ''; render();
    return $('#ob-stt')!.textContent!.replace(/\s+/g, ' ');
  };
  it('en: whisper.cpp, ready.', () => {
    const txt = ready('en');
    expect(txt).toContain('whisper.cpp, ready.');
    expect(txt).not.toMatch(/on this (computer|device|Mac)|on device/);
  });
  it('vi: whisper.cpp, sẵn sàng.', () => {
    const txt = ready('vi');
    expect(txt).toContain('whisper.cpp, sẵn sàng.');
    expect(txt).not.toMatch(/trên máy|máy này/);
  });
});

describe('một màn chào', () => {
  it('có đủ phần của màn: tiêu đề, 2 câu quyền riêng tư, link chính sách, ô tên, hai thẻ trạng thái, một nút chính; không còn bước', () => {
    expect($('#onboard-root h1')!.textContent).toBe('Hi, I’m Tawny');
    // #281 bỏ câu "Mọi thứ ở trên máy này"; còn câu micro và câu báo người dự họp
    expect(document.querySelectorAll('#onboard-root .ob-facts3 li')).toHaveLength(2);
    expect($('#onboard-root .ob-facts3')!.textContent).not.toContain('Everything stays on this device.');
    expect($('#onboard-root .ob-facts3')!.textContent).toContain('The mic is on only when you press Record.');
    expect($('[data-action="ob-policy"]')!.textContent).toBe('Read the full policy');
    expect($('#ob-name')).not.toBeNull();
    expect($('#ob-stt')!.textContent).toContain('Transcript');
    expect($('#ob-llm')!.textContent).toContain('Summary');
    expect(document.querySelectorAll('#onboard-root .btn-primary')).toHaveLength(1);
    expect($('[data-action="ob-finish"]')!.textContent).toContain('Start using Tawny');
    expect($('[data-action="ob-finish"]')!.getAttribute('aria-describedby')).toBe('ob-consent');
    expect($('#ob-consent')!.textContent).toBe('Pressing Start means you agree to the privacy policy.');
    // Không còn dãy chấm, "Step n of 4", ô tích đồng ý hay bước micro
    for (const sel of ['.dots', '.eyebrow', '#ob-agree', '[data-action="ob-skip"]', '[data-action="ob-mic-test"]']) expect($('#onboard-root ' + sel), sel).toBeNull();
    expect(document.activeElement).toBe($('#ob-name'));
  });

  it('Bắt đầu: ghi policyAccepted (version 1, giờ bấm), onboarded, firstRun.setup; vào Trang chủ', () => {
    click('[data-action="ob-finish"]');
    expect(state.settings.onboarded).toBe(true);
    expect(state.settings.policyAccepted).toEqual({ at: Date.now(), version: 1 });
    expect(state.settings.firstRun).toMatchObject({ done: {}, setup: { mic: 'skipped', ai: 'skipped' } });
    expect(JSON.parse(mem.get('tawny-v1')!).settings.policyAccepted).toEqual({ at: Date.now(), version: 1 });
    expect(location.hash).toBe('#/home');
  });

  it('gõ tên rồi bấm Bắt đầu bằng chuột (không Enter): tên được lưu', () => {
    type('  Lan Anh ');
    click('[data-action="ob-finish"]');
    expect(state.settings.name).toBe('Lan Anh');
  });

  it('Enter trong ô tên = Bắt đầu', () => {
    type('Minh');
    const form = $('[data-form="ob-name"]')!;
    onSubmit({ target: form, preventDefault() {} });
    expect(state.settings.onboarded).toBe(true);
    expect(state.settings.name).toBe('Minh');
  });

  it('vẽ lại màn khi đang gõ (đổi giao diện, kết quả dò về): ô tên giữ chữ', () => {
    const inp = type('Hương');
    inp.blur();
    renderOnboarding(); patchObStatus();
    expect(($('#ob-name') as HTMLInputElement).value).toBe('Hương');
    expect(ob.name).toBe('Hương');
  });

  it('Đọc chính sách đầy đủ: hộp có đủ 7 mục như Cài đặt › Quyền riêng tư', () => {
    click('[data-action="ob-policy"]');
    expect($('#modal-root .modal #modal-title')!.textContent).toBe('Privacy policy');
    expect(document.querySelectorAll('#modal-root .policy-list > li')).toHaveLength(7);
    expect(state.settings.policyAccepted).toBeFalsy();
  });

  it('Xoá toàn bộ dữ liệu: về màn chào, quên tên đã gõ và kết quả dò AI', async () => {
    type('Lan'); click('[data-action="ob-finish"]'); render();
    quick.found = [{ id: 'ollama', name: 'Ollama', ok: true, models: ['qwen2.5:7b'] }];
    await wipeAll();
    expect(ob.name).toBe(''); expect(quick.found).toBeNull();
    expect(($('#ob-name') as HTMLInputElement).value).toBe('');
  });
});

describe('thẻ Tóm tắt: dò Ollama/LM Studio không khoá nút Bắt đầu', () => {
  const llm = () => $('#ob-llm')!.textContent;

  it('bản web không tự dò (trình duyệt ghi lỗi kết nối vào console): báo tóm tắt nhanh, chọn model sau', () => {
    expect(quick.checking).toBe(false); expect(quick.found).toBeNull();
    expect(llm()).toContain('Quick summaries work without AI. Pick a model later in Settings › AI models.');
  });

  it('bản desktop: tự dò khi mở màn; đang dò vẫn bấm Bắt đầu được; dò xong vá thẻ tại chỗ', async () => {
    // Bản desktop gọi Ollama qua tiến trình chính (bridge.http); http giả chờ gate rồi lỗi, như khi không có gì chạy
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    (window as any).tawny = { platform: 'darwin', http: { fetch: vi.fn(async () => { await gate; throw new TypeError('net'); }), abort: vi.fn() } };
    resetOnboarding(); document.querySelector('#onboard-root')!.innerHTML = ''; renderOnboarding();
    expect(quick.checking).toBe(true);
    expect(llm()).toContain('Looking for Ollama and LM Studio…');
    const name = type('Lan'); name.focus();
    release();
    await vi.waitFor(() => expect(quick.found).not.toBeNull());
    await vi.waitFor(() => expect(llm()).toContain('No Ollama found.'));
    expect($('#ob-name')).toBe(name); expect(document.activeElement).toBe(name);
    click('[data-action="ob-finish"]');
    expect(state.settings.onboarded).toBe(true);
    expect(state.settings.firstRun!.setup).toEqual({ mic: 'skipped', ai: 'skipped' });
  });

  it('đang dò mà bấm Bắt đầu: vào app ngay, kết quả dò về sau không vẽ lại màn chào', async () => {
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    (window as any).tawny = { platform: 'darwin', http: { fetch: vi.fn(async () => { await gate; throw new TypeError('net'); }), abort: vi.fn() } };
    resetOnboarding(); document.querySelector('#onboard-root')!.innerHTML = ''; renderOnboarding();
    expect(quick.checking).toBe(true);
    click('[data-action="ob-finish"]');
    expect(state.settings.onboarded).toBe(true);
    release();
    await vi.waitFor(() => expect(quick.checking).toBe(false));
    expect($('#onboard-root')!.innerHTML).toBe('');
  });

  it('vẽ màn chào và dò trên desktop không chuyển đổi hay ghi cấu hình AI (hàm vẽ không ghi kho)', async () => {
    // Dữ liệu cũ: lời thoại còn "browser". aiCfg() đổi sang whisper.cpp và ghi cả kho; màn chào chỉ đọc qua peekAI()
    state.settings.ai = defaultAI();
    (window as any).tawny = { platform: 'darwin', http: { fetch: vi.fn(async () => { throw new TypeError('net'); }), abort: vi.fn() } };
    resetOnboarding(); quick.found = null; render();
    await vi.waitFor(() => expect(quick.checking).toBe(false));
    expect(quick.found).not.toBeNull();
    expect(state.settings.ai!.stt.provider).toBe('browser');
    // Thẻ Lời thoại vẫn tả cấu hình sau chuyển đổi (whisper.cpp trên máy)
    expect(peekAI().stt.provider).toBe('local-stt');
  });

  it('tìm thấy Ollama: thẻ báo tên, chọn model sau; dò không ghi gì vào cấu hình', () => {
    quick.found = [{ id: 'ollama', name: 'Ollama', ok: true, models: ['qwen2.5:7b'] }, { id: 'oai-local', name: 'LM Studio', ok: false, models: [] }];
    (window as any).tawny = { platform: 'darwin', http: {} };
    patchObStatus();
    expect(llm()).toContain('Found Ollama. Pick a model the first time you summarize, or in Settings › AI models.');
    expect(aiCfg().pstatus.ollama).toBeUndefined();
    expect(aiCfg().llm.model).toBe('');
  });

  it('không thấy gì chạy: báo chưa thấy Ollama, vẫn tóm tắt nhanh được', () => {
    quick.found = [{ id: 'ollama', name: 'Ollama', ok: false, models: [] }, { id: 'oai-local', name: 'LM Studio', ok: false, models: [] }];
    (window as any).tawny = { platform: 'darwin', http: vi.fn() };
    patchObStatus();
    expect(llm()).toContain('No Ollama found. Quick summaries still work; change this later in Settings › AI models.');
  });

  it('đã chọn model từ trước (dữ liệu sao lưu, Model AI): thẻ ghi model đang dùng, setup.ai = ok', () => {
    aiCfg().llm.provider = 'ollama'; aiCfg().llm.model = 'qwen2.5:7b';
    patchObStatus();
    expect(llm()).toContain('Uses Ollama · qwen2.5:7b.');
    click('[data-action="ob-finish"]');
    expect(state.settings.firstRun!.setup).toEqual({ mic: 'skipped', ai: 'ok' });
  });

  it('pickQuick chỉ nhận model có trong danh sách vừa dò', async () => {
    quick.found = [{ id: 'ollama', name: 'Ollama', ok: true, models: ['qwen2.5:7b'] }];
    expect(pickQuick('ollama', 'khong-co')).toBe(false);
    expect(pickQuick('anthropic', 'claude')).toBe(false);
    expect(aiCfg().llm.model).toBe('');
    expect(pickQuick('ollama', 'qwen2.5:7b')).toBe(true);
  });

  it('dò lần cũ về muộn hơn lần mới: bỏ kết quả cũ', async () => {
    let first = true; let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    stubChat(async call => { if (call.url.endsWith('/api/tags') && first) { first = false; await gate; return new Response(JSON.stringify(TAGS), { status: 200 }); } return netError(); });
    const a = probeLocal(() => {}); const b = probeLocal(() => {});
    await b; release(); await a;
    expect(quick.found!.map(f => [f.id, f.ok])).toEqual([['ollama', false], ['oai-local', false]]);
  });
});
