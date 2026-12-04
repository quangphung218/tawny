import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ollamaStream, openaiStream, stubChat, sumJSON, type ChatCall } from './helpers/llm';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { NUM_CTX_MAX, NUM_CTX_MIN, numCtxFor } from '../../src/ai/llm';
import { useFor } from '../../src/ai/providers';
import { CHUNK_CHARS, runSummary, sumSchema, transcriptChunks } from '../../src/ai/summary';

/* Cuộc họp 60 phút: 900 đoạn lời thoại tiếng Việt, mốc 0–3600 giây, tổng trên 60.000 ký tự.
   Tóm tắt bằng Ollama phải chia phần, mỗi request giữ num_ctx trong {4096, 8192, 16384} và không chạm lỗi ctx. */
const LINES = 900;
const SENTENCES = [
  'Mình rà lại tiến độ sprint này, phần đồng bộ ghi chú đã xong khoảng tám mươi phần trăm.',
  'Bên thiết kế cần thêm hai ngày để chốt màn hình tóm tắt và trạng thái lỗi khi mất mạng.',
  'Khách hàng hỏi lại về hạn bàn giao, mình đề xuất dời sang thứ sáu tuần sau cho chắc.',
  'Phần lời thoại whisper chạy ổn trên máy mười sáu gigabyte, nhưng cần đo thêm khi họp dài.',
  'Ai nhận việc viết tài liệu hướng dẫn cài đặt Ollama cho người dùng mới thì báo nhé.',
  'Chốt là tuần này ưu tiên sửa lỗi bộ nhớ, tính năng mới để sang đợt phát hành kế tiếp.',
];
function note60() {
  const n: any = state.notes.find(x => x.id === 'n-retro');
  n.transcript = Array.from({ length: LINES }, (_, i) => [i % 2 ? 'minh' : 'me', `${SENTENCES[i % SENTENCES.length]} (đoạn ${i + 1})`, Math.round(i * 3600 / (LINES - 1))]);
  n.enhanced = null; delete n.versions; delete n.vActive; delete n.chunkCache;
  return n;
}
// Lời thoại tiếng Việt: meetingLang = 'vi', prompt gửi model là bản tiếng Việt (src/ai/prompts.ts)
const SUM_SCHEMA = sumSchema('vi');
const isPart = (c: ChatCall) => String(c.body.messages[c.body.messages.length - 1].content).includes('Lời thoại phần ');
const isFinal = (c: ChatCall) => String(c.body.messages[0].content).includes(SUM_SCHEMA);
const CTX = new Set([4096, 8192, 16384]);

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  aiCfg().llm.model = 'qwen2.5:7b';
  Object.assign(rec, { active: false, noteId: null });
  ui.noteTab = 'mine'; ui.viewVer = {};
  history.replaceState(null, '', '#/note/n-retro');
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('runSummary: cuộc họp 60 phút', () => {
  it('dữ liệu đúng cỡ: 900 đoạn, mốc 0–3600 giây, trên 60.000 ký tự, nhiều phần ≤ 6.000 ký tự', () => {
    const n = note60();
    expect(n.transcript).toHaveLength(LINES);
    expect(n.transcript[0][2]).toBe(0);
    expect(n.transcript[LINES - 1][2]).toBe(3600);
    expect(n.transcript.reduce((s, l) => s + l[1].length, 0)).toBeGreaterThan(60000);
    const chunks = transcriptChunks(n);
    expect(chunks.length).toBeGreaterThan(1);
    chunks.forEach(c => expect(c.length).toBeLessThanOrEqual(CHUNK_CHARS));
    expect(chunks[chunks.length - 1]).toContain('[1:00:00]');
  });

  it('Ollama: mọi request có num_ctx trong {4096, 8192, 16384}, số request phần bằng số phần, kết quả có việc cần làm', async () => {
    const n = note60();
    const chunks = transcriptChunks(n);
    const { calls } = stubChat((c, i) => isFinal(c) ? ollamaStream(sumJSON('60 phút', ['Viết tài liệu cài Ollama', 'Đo bộ nhớ khi họp dài'])) : ollamaStream(`- [${String(i).padStart(2, '0')}:00] Ý chính của phần ${i + 1}\n- Việc: rà lỗi bộ nhớ`));
    const r = await runSummary(n, aiCfg().llm);

    expect(calls.length).toBeGreaterThan(chunks.length);
    calls.forEach(c => {
      expect(c.url).toBe('http://localhost:11434/api/chat');
      expect(CTX.has(c.body.options.num_ctx)).toBe(true);
      expect(c.body.options.num_ctx).toBe(numCtxFor(c.body.messages));
      expect(c.body.options.num_ctx).toBeGreaterThanOrEqual(NUM_CTX_MIN);
      expect(c.body.options.num_ctx).toBeLessThanOrEqual(NUM_CTX_MAX);
    });
    const parts = calls.filter(isPart);
    expect(parts).toHaveLength(chunks.length);
    parts.forEach((c, i) => expect(String(c.body.messages[1].content)).toContain(`Lời thoại phần ${i + 1}/${chunks.length}:\n${chunks[i]}`));
    const finals = calls.filter(isFinal);
    expect(finals).toHaveLength(1);
    expect(finals[0].body.format).toBe('json');
    expect(calls[calls.length - 1]).toBe(finals[0]);

    expect(r).toMatchObject({ multi: true, chunks: chunks.length, meta: { provider: 'ollama', chunks: chunks.length } });
    expect(r.e.actions.map(a => a.text)).toEqual(['Viết tài liệu cài Ollama', 'Đo bộ nhớ khi họp dài']);
  });

  it('Ollama: không có lỗi kind ctx khi tóm tắt 60 phút', async () => {
    const n = note60();
    stubChat(c => isFinal(c) ? ollamaStream(sumJSON('60 phút')) : ollamaStream('- [00:10] Ý của phần'));
    let err: any = null;
    await runSummary(n, aiCfg().llm).catch(e => { err = e; });
    expect(err?.kind).toBeUndefined();
    expect(err).toBeNull();
  });

  it('LM Studio (API tương thích OpenAI): không gửi num_ctx, vẫn chia phần và gộp ra việc cần làm', async () => {
    const n = note60();
    const chunks = transcriptChunks(n);
    const { calls } = stubChat(c => isFinal(c) ? openaiStream(sumJSON('lm', ['Chốt hạn bàn giao'])) : openaiStream('- [00:10] Ý của phần'));
    const r = await runSummary(n, useFor('oai-local', 'qwen2.5-7b-instruct'));

    calls.forEach(c => {
      expect(c.url).toBe('http://localhost:1234/v1/chat/completions');
      expect(c.body.options).toBeUndefined();
      expect(c.body.num_ctx).toBeUndefined();
      expect(JSON.stringify(c.body)).not.toContain('num_ctx');
    });
    expect(calls.filter(isPart)).toHaveLength(chunks.length);
    expect(calls.filter(isFinal)).toHaveLength(1);
    expect(r.e.actions.map(a => a.text)).toEqual(['Chốt hạn bàn giao']);
  });
});
