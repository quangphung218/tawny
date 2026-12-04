import { freezeTime, mem, mountApp } from './helpers/env';
import { netError, stubChat } from './helpers/llm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickQuick, probeLocal, quick } from '../../src/ai/quick-setup';
import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { onClick, wipeAll } from '../../src/events/click';
import { render } from '../../src/router';
import { firstRunCard, setupOpen } from '../../src/screens/first-run';
import { micFrame, ob, OB_STEPS, obGo } from '../../src/screens/onboarding';

/* #65 Onboarding 4 bước: Tên → Quyền riêng tư → Micro → AI. Logic bước, bỏ qua, kết quả ghi vào firstRun.setup. */

const $ = (s: string) => document.querySelector<HTMLElement>(s);
const click = (sel: string) => { const el = $(sel); expect(el, sel).not.toBeNull(); onClick({ target: el, preventDefault() {} }); };
const eyebrow = () => $('#onboard-root .eyebrow')!.textContent;
const TAGS = { models: [{ name: 'qwen2.5:7b' }, { name: 'llama3.2:3b' }, { name: 'gpt-oss:120b-cloud' }] };

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = false;
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  // Không có Ollama/LM Studio: mặc định mọi lần dò đều lỗi mạng
  stubChat(() => netError());
  obGo(0); ob.name = ''; ob.agree = false; ob.mic = 'idle';
  render();
});
afterEach(() => { vi.useRealTimers(); });

describe('thứ tự bước và nút', () => {
  it('4 bước, 4 chấm; Tên → Quyền riêng tư → Micro → AI', async () => {
    expect(OB_STEPS).toEqual(['name', 'privacy', 'mic', 'ai']);
    expect(eyebrow()).toBe('Step 1 of 4');
    expect(document.querySelectorAll('#onboard-root .dots i')).toHaveLength(4);
    ob.name = 'Lan'; obGo(1);
    expect(eyebrow()).toBe('Step 2 of 4');
    // Chưa tích đồng ý: không qua, báo lỗi
    click('[data-action="ob-agree-next"]');
    expect(ob.step).toBe(1); expect($('#ob-agree-field')!.classList.contains('has-error')).toBe(true);
    ob.agree = true; obGo(1); click('[data-action="ob-agree-next"]');
    expect(eyebrow()).toBe('Step 3 of 4');
    // Micro chưa đạt: Tiếp tục mờ, Để sau bấm được
    expect($('[data-action="ob-next"]')!.getAttribute('aria-disabled')).toBe('true');
    click('[data-action="ob-skip"]');
    expect(eyebrow()).toBe('Step 4 of 4');
    expect($('[data-action="ob-finish"]')!.textContent).toContain('Later, start using Tawny');
    click('[data-action="ob-back"]');
    expect(eyebrow()).toBe('Step 3 of 4');
  });

  it('bỏ qua cả hai bước: firstRun.setup ghi để sau, thẻ Bắt đầu có hai mục mở', () => {
    ob.agree = true; obGo(3);
    click('[data-action="ob-finish"]');
    expect(state.settings.onboarded).toBe(true);
    expect(state.settings.firstRun!.setup).toEqual({ mic: 'skipped', ai: 'skipped' });
    expect(setupOpen()).toEqual(['mic', 'ai']);
    const card = document.createElement('div'); card.innerHTML = firstRunCard();
    expect(card.querySelector('.start-setup')!.textContent).toContain('Microphone not tested yet');
    expect(card.querySelector('.start-setup a[href="#/ai"]')!.textContent).toBe('Choose AI');
  });

  it('ob-finish mà chưa đồng ý (gọi thẳng, không qua bước 2): quay về bước quyền riêng tư, không vào app', () => {
    obGo(3); click('[data-action="ob-finish"]');
    expect(state.settings.onboarded).toBe(false); expect(ob.step).toBe(1);
  });

  it('mục mở tự hết: chọn model thì hết mục AI, ghi âm lần đầu thì hết mục micro', () => {
    state.settings.firstRun = { dismissed: false, done: {}, setup: { mic: 'skipped', ai: 'skipped' } };
    aiCfg().llm.model = 'qwen2.5:7b';
    expect(setupOpen()).toEqual(['mic']);
    state.settings.firstRun.done.record = true;
    expect(setupOpen()).toEqual([]);
  });

  it('dữ liệu cũ có firstRun nhưng không có setup: không có mục mở', () => {
    state.settings.firstRun = { dismissed: false, done: {} };
    expect(setupOpen()).toEqual([]);
    const card = document.createElement('div'); card.innerHTML = firstRunCard();
    expect(card.querySelector('.start-setup')).toBeNull();
  });

  it('Xoá toàn bộ dữ liệu: onboarding về bước 1, quên đồng ý và kết quả thử micro', async () => {
    ob.name = 'Lan'; ob.agree = true; ob.mic = 'heard'; obGo(3);
    await wipeAll();
    expect(ob.step).toBe(0); expect(ob.agree).toBeFalsy(); expect(ob.mic).toBe('idle'); expect(ob.name).toBe('');
  });
});

describe('bước micro: đạt khi nghe thấy tiếng thật, báo im lặng', () => {
  it('đủ 6 khung có tiếng (không cần liền nhau, tiếng nói có quãng ngắt) là đạt; đạt rồi thì giữ', () => {
    const c = { loud: 0, quiet: 0 }; let st: any = 'listening';
    for (let i = 0; i < 15; i++) st = micFrame(i % 3 ? 0 : 0.3, c, st);
    expect(st).toBe('listening');
    st = micFrame(0.3, c, st); expect(st).toBe('heard');
    for (let i = 0; i < 400; i++) st = micFrame(0, c, st);
    expect(st).toBe('heard');
  });
  it('mức dưới ngưỡng (tiếng ồn nền) không đạt; 300 khung im liền là báo im lặng; có tiếng lại thì về đang nghe', () => {
    const c = { loud: 0, quiet: 0 }; let st: any = 'listening';
    for (let i = 0; i < 299; i++) st = micFrame(0.05, c, st);
    expect(st).toBe('listening');
    st = micFrame(0.01, c, st); expect(st).toBe('silent');
    st = micFrame(0.3, c, st); expect(st).toBe('listening');
  });
  it('từ chối quyền: câu sửa theo trình duyệt, Thử lại; không ghi micro đạt', async () => {
    ob.agree = true; obGo(2);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => Promise.reject(new DOMException('no', 'NotAllowedError')) } });
    click('[data-action="ob-mic-test"]');
    await vi.waitFor(() => expect(ob.mic).toBe('denied'));
    expect($('#ob-mic-status')!.textContent).toContain('Tawny isn’t allowed to use the microphone.');
    expect($('[data-action="ob-mic-test"]')!.textContent).toContain('Test again');
  });
});

describe('bước AI: dò Ollama/LM Studio, chọn model một lần bấm', () => {
  it('Ollama có model: liệt kê (bỏ model chạy ở ollama.com khi Chỉ trên máy), bấm một lần là dùng, nút thành Bắt đầu', async () => {
    stubChat(call => call.url.endsWith('/api/tags') ? new Response(JSON.stringify(TAGS), { status: 200 }) : netError());
    ob.agree = true; quick.found = null; obGo(3);
    // Bản web không tự dò (trình duyệt ghi lỗi kết nối vào console): người dùng bấm Tìm AI trên máy
    expect($('#ai-quick')!.textContent).toContain('Tawny can look for Ollama and LM Studio');
    click('[data-action="ai-quick-retry"]');
    await vi.waitFor(() => expect(quick.found).not.toBeNull());
    // Dò không ghi gì vào cấu hình: Model AI vẫn "Chưa kết nối" tới khi người dùng chọn
    expect(aiCfg().pstatus.ollama).toBeUndefined();
    const btns = [...document.querySelectorAll<HTMLElement>('[data-action="ai-quick-pick"]')].map(b => b.dataset.model);
    expect(btns).toEqual(['qwen2.5:7b', 'llama3.2:3b']);
    click('[data-action="ai-quick-pick"][data-model="llama3.2:3b"]');
    expect(aiCfg().llm).toMatchObject({ provider: 'ollama', model: 'llama3.2:3b' });
    expect(aiCfg().pstatus.ollama).toMatchObject({ ok: true, models: ['qwen2.5:7b', 'llama3.2:3b', 'gpt-oss:120b-cloud'] });
    expect($('[data-action="ob-finish"]')!.textContent).toContain('Start using Tawny');
    click('[data-action="ob-finish"]');
    expect(state.settings.firstRun!.setup).toEqual({ mic: 'skipped', ai: 'ok' });
  });

  it('không có gì chạy: báo chưa thấy, không có nút model, chỉ có Thử lại', async () => {
    ob.agree = true; quick.found = null; obGo(3);
    // Bản web không tự dò (trình duyệt ghi lỗi kết nối vào console): người dùng bấm Tìm AI trên máy
    expect($('#ai-quick')!.textContent).toContain('Tawny can look for Ollama and LM Studio');
    click('[data-action="ai-quick-retry"]');
    await vi.waitFor(() => expect(quick.found).not.toBeNull());
    expect($('#ai-quick')!.textContent).toContain('aren’t running on this computer');
    expect(document.querySelectorAll('[data-action="ai-quick-pick"]')).toHaveLength(0);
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
