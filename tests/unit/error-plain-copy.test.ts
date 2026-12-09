import { mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chatErrorHtml } from '../../src/ai/chat';
import { llmErrorHtml } from '../../src/ai/providers';
import { aiCfg } from '../../src/config/ai';
import { replaceState } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { setLocale } from '../../src/i18n';

/* #191: lỗi "không gọi được model" nói bằng lời người dùng. Câu hiện ra không có URL, cổng hay đường dẫn API;
   địa chỉ thật nằm trong phần Chi tiết thu gọn (<details>). */
const URLISH = /https?:\/\/|localhost|127\.0\.0\.1|:\d{2,5}\b|\/v1|\/api/;
/** Chữ người dùng thấy khi chưa mở Chi tiết: bỏ mọi <details> */
function shown(html: string) { const d = document.createElement('div'); d.innerHTML = html; d.querySelectorAll('details').forEach(x => x.remove()); return d.textContent || ''; }
function details(html: string) { const d = document.createElement('div'); d.innerHTML = html; return d.querySelector('details.err-details'); }

beforeEach(() => { replaceState(fresh()); mountApp(); });
afterEach(() => { setLocale('en'); });

const CASES: [string, () => void, RegExp, RegExp][] = [
  ['Ollama trên máy', () => {}, /Ollama isn't running on this computer\./, /Ollama chưa chạy trên máy này\./],
  ['LM Studio trên máy', () => { const c = aiCfg().llm; c.provider = 'oai-local'; c.endpoint = 'http://localhost:1234/v1'; }, /LM Studio isn't running on this computer\./, /LM Studio chưa chạy trên máy này\./],
  ['Ollama ở máy khác', () => { aiCfg().llm.endpoint = 'http://10.0.0.5:11434'; }, /Couldn't connect to Ollama\./, /Chưa kết nối được Ollama\./],
];

describe.each(CASES)('%s', (_name, setup, en, vi) => {
  beforeEach(setup);

  it('Hỏi đáp: một câu dễ hiểu, link Mở Cài đặt › Model AI, địa chỉ trong Chi tiết', () => {
    for (const [loc, want, link] of [['en', en, 'Open Settings › AI models'], ['vi', vi, 'Mở Cài đặt › Model AI']] as const) {
      setLocale(loc);
      const h = chatErrorHtml({ kind: 'net' });
      expect(shown(h)).toMatch(want);
      expect(shown(h)).not.toMatch(URLISH);
      expect(shown(h)).toContain(link);
      const det = details(h)!;
      expect(det).not.toBeNull();
      expect(det.hasAttribute('open')).toBe(false);
      expect(det.querySelector('code')!.textContent).toBe(aiCfg().llm.endpoint.replace(/\/+$/, ''));
    }
  });

  it('hộp lỗi tóm tắt: câu dễ hiểu trước, địa chỉ trong Chi tiết', () => {
    for (const [loc, want] of [['en', en], ['vi', vi]] as const) {
      setLocale(loc);
      const h = llmErrorHtml({});
      expect(shown(h)).toMatch(want);
      expect(shown(h)).not.toMatch(URLISH);
      expect(details(h)!.textContent).toContain(aiCfg().llm.endpoint.replace(/\/+$/, ''));
    }
  });
});

it('lỗi đã phân loại (HTTP, ngữ cảnh) không có phần Chi tiết', () => {
  expect(details(chatErrorHtml({ kind: 'http', status: 500 }))).toBeNull();
  expect(details(chatErrorHtml({ kind: 'ctx', max: 4096 }))).toBeNull();
});
