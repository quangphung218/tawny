// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* Guard cho lớp lỗi #92: chốt chặn ở llmChat (src/ai/llm.ts: prompt vượt trần ngữ cảnh) chỉ đúng khi mọi request mang lời thoại
   tới model đều đi qua llmChat. Quét toàn bộ src/: chỉ các file trong ALLOW được nhắc tới đường gọi model trực tiếp
   (hàm gửi request, endpoint chat của Ollama và API tương thích OpenAI, IPC gọi nhà cung cấp đám mây).
   Tính cả comment và chuỗi: cách viết nào nhắc tới đường gọi thì người thêm phải ghi lý do vào ALLOW. */
const SRC = path.resolve(import.meta.dirname, '../../src');

export const PATTERNS: Record<string, RegExp> = {
  chatRequest: /\bchatRequest\b/, // gửi POST tới server trên máy (src/ai/http.ts)
  chatCloud: /\bchatCloud\b/, // gửi qua tiến trình chính tới nhà cung cấp đám mây (src/ai/cloud.ts)
  // gọi thẳng tawny.ai.chat; bỏ qua key từ điển trong chuỗi như t('ai.chat.failed') (vùng "ai" của src/i18n)
  bridgeChat: /(?<!['"`])\bai\s*[!?]?\s*\.\s*chat\b|\[\s*['"]chat['"]\s*\]/,
  ipcChat: /tawny:ai-chat/,
  ollamaEndpoint: /\/api\/(chat|generate)\b/,
  openaiEndpoint: /\/(chat\/)?completions\b|\/v1\/responses\b/,
};

/** File được phép, kèm mẫu được phép và lý do */
export const ALLOW: Record<string, { patterns: string[]; why: string }> = {
  'ai/llm.ts': { patterns: ['chatRequest', 'chatCloud'], why: 'llmChat: chỗ duy nhất gọi model, có chốt trần ngữ cảnh' },
  'ai/http.ts': { patterns: ['chatRequest', 'ollamaEndpoint', 'openaiEndpoint'], why: 'định nghĩa chatRequest, chỉ llm.ts được gọi' },
  'ai/cloud.ts': { patterns: ['chatCloud', 'bridgeChat', 'ipcChat'], why: 'định nghĩa chatCloud, chỉ llm.ts được gọi' },
  'platform/bridge.ts': { patterns: ['ipcChat'], why: 'chỉ khai báo kiểu kết quả của tawny:ai-chat' },
};

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : /\.(ts|js|mjs)$/.test(e.name) ? [path.join(dir, e.name)] : []);
}
/** Mọi chỗ vi phạm trong một đoạn mã: "file:dòng mẫu" */
export function violations(rel: string, text: string): string[] {
  const ok = ALLOW[rel]?.patterns || [];
  const out: string[] = [];
  text.split('\n').forEach((line, i) => { for (const [k, re] of Object.entries(PATTERNS)) if (!ok.includes(k) && re.test(line)) out.push(`${rel}:${i + 1} ${k}`); });
  return out;
}

describe('guard #92: mọi request tới model đi qua llmChat', () => {
  it('quét src/: không file nào ngoài danh sách cho phép gọi model trực tiếp', () => {
    const all = files(SRC).flatMap(f => violations(path.relative(SRC, f).split(path.sep).join('/'), readFileSync(f, 'utf8')));
    expect(all).toEqual([]);
  });
  it('mọi file trong danh sách cho phép còn tồn tại và còn dùng mẫu được phép (danh sách không cũ)', () => {
    for (const [rel, a] of Object.entries(ALLOW)) {
      const text = readFileSync(path.join(SRC, rel), 'utf8');
      for (const k of a.patterns) expect(PATTERNS[k].test(text), `${rel} ${k}`).toBe(true);
    }
  });
  // Đột biến: các cách viết hợp lệ mà một tính năng mới có thể dùng để gọi thẳng model, ở file không được phép
  it.each([
    ["import { chatRequest } from './http';", 'chatRequest'],
    ["import {\n  chatRequest as send,\n} from '../ai/http';", 'chatRequest'],
    ["import * as http from './http';\nawait http.chatRequest(base, true, body);", 'chatRequest'],
    ["const { chatRequest } = await import('./http');", 'chatRequest'],
    ["import { chatCloud } from './cloud';", 'chatCloud'],
    ["await bridge()!.ai!.chat(1, req, onText);", 'bridgeChat'],
    ["await bridge()?.ai?.chat?.(1, req, onText);", 'bridgeChat'],
    ["const ai = bridge().ai; ai['chat'](1, req, t);", 'bridgeChat'],
    ["await httpFetch(base + '/api/chat', { method: 'POST' });", 'ollamaEndpoint'],
    ['await httpFetch(`${base}/api/generate`, init);', 'ollamaEndpoint'],
    ["await httpFetch(base + '/chat/completions', init);", 'openaiEndpoint'],
    ["await httpFetch(base + '/completions', init);", 'openaiEndpoint'],
    ["ipcRenderer.invoke('tawny:ai-chat', id, req);", 'ipcChat'],
    ['// gọi chatRequest cho nhanh', 'chatRequest'],
  ])('bắt được: %s', (code, kind) => {
    expect(violations('ai/folder-suggest.ts', code).some(v => v.endsWith(kind))).toBe(true);
  });
  it('mã bình thường không bị bắt nhầm', () => {
    expect(violations('screens/editor.ts', "chatReal(n, q); const chat = n.chat || []; ui.chatOpen = true; sendChat(id, q);")).toEqual([]);
    // Key từ điển vùng "ai" (src/i18n/<locale>/ai.ts) không phải lời gọi tawny.ai.chat
    expect(violations('ai/chat.ts', "t('ai.chat.failed'); t(\"ai.chat.noReply\"); t(`ai.chat.ctx`, { max });")).toEqual([]);
  });
});
