import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpError, netError, ollamaStream, openaiStream, stubChat, sumJSON } from './helpers/llm';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { pickTab } from '../../src/core/pane';
import { render } from '../../src/router';
import { openFindBar, startEdit } from '../../src/transcript/edit';
import { fresh } from '../../src/data/store';
import { chatReal } from '../../src/ai/chat';
import { llmChat, NUM_CTX_MAX, NUM_CTX_MIN, numCtxFor, PROMPT_CHARS_MAX, promptTokens, REPLY_TOKENS } from '../../src/ai/llm';
import { useFor } from '../../src/ai/providers';
import { CHUNK_CHARS, enhancePair, enhanceReal, groupParts, meetingContext, runSummary, sumSchema, transcriptChunks } from '../../src/ai/summary';
import { MAX_VERSIONS, pushVersion, verMeta, versionsOf } from '../../src/ai/versions';
import { closeMenu } from '../../src/overlays/menu';
import { noteMenu } from '../../src/screens/editor';

/** Ghi chú có `lines` dòng lời thoại, mỗi dòng `len` ký tự (dòng đã định dạng dài hơn khoảng 20 ký tự). */
function noteWith(lines: number, len = 400) {
  const n: any = state.notes.find(x => x.id === 'n-retro');
  n.transcript = Array.from({ length: lines }, (_, i) => [i % 2 ? 'minh' : 'me', `Câu ${i} `.padEnd(len, 'x'), i * 10]);
  n.enhanced = null; delete n.versions; delete n.vActive; delete n.chunkCache;
  return n;
}
const llm = () => aiCfg().llm;
/* Lời thoại của noteWith gần như toàn chữ x, ghi chú tay mẫu tiếng Anh: meetingLang = 'en', prompt gửi model là bản English */
const SUM_SCHEMA = sumSchema('en');
const isMerge = (body: any) => body.format === 'json' || body.messages[0].content.includes(SUM_SCHEMA);
/** Phần tóm tắt từng đoạn trả gạch đầu dòng, lần gộp trả JSON hợp lệ. */
const okReply = (call: { body: any }, i: number) => isMerge(call.body) ? ollamaStream(sumJSON('gộp')) : ollamaStream(`- [00:10] Ý của phần, lượt ${i + 1}`);
const userMsg = (call: { body: any }) => call.body.messages[call.body.messages.length - 1].content as string;

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true;
  // Không còn model mặc định: đặt model như người dùng đã chọn sau khi kết nối Ollama
  aiCfg().llm.model = 'qwen2.5:7b';
  Object.assign(rec, { active: false, noteId: null });
  ui.noteTab = 'mine'; ui.viewVer = {};
  history.replaceState(null, '', '#/note/n-retro');
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('runSummary: lời thoại ngắn gọi model một lần', () => {
  it('TT-03 Ollama: một lần POST /api/chat, stream, format json, trả bản tóm tắt ghi model đã dùng', async () => {
    const n = noteWith(20); // khoảng 8.500 ký tự, 2 phần nhưng chưa tới 9.000
    expect(transcriptChunks(n).length).toBe(2);
    const { calls } = stubChat(() => ollamaStream(sumJSON('ngắn')));
    const progress: string[] = []; const onChunk = vi.fn();
    const r = await runSummary(n, llm(), { onProgress: t => progress.push(t), onChunk });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://localhost:11434/api/chat');
    expect(calls[0].body).toMatchObject({ model: 'qwen2.5:7b', stream: true, format: 'json', options: { temperature: 0.3 } });
    expect(calls[0].body.messages[0]).toMatchObject({ role: 'system' });
    expect(calls[0].body.messages[0].content).toContain(SUM_SCHEMA);
    expect(calls[0].body.messages[1]).toEqual({ role: 'user', content: meetingContext(n).ctx });
    // #281: lời thoại ngắn không có dòng tiến độ (không đếm ký tự đã nhận)
    expect(progress).toEqual([]);
    expect(onChunk).not.toHaveBeenCalled();
    expect(r).toMatchObject({ multi: false, meta: { provider: 'ollama', model: 'qwen2.5:7b', sample: false, chunks: 0 } });
    expect(r.e).toMatchObject({ summary: 'Tổng quan ngắn.', generated: true, by: { provider: 'ollama', model: 'qwen2.5:7b' } });
    expect(r.e.actions).toEqual([expect.objectContaining({ text: 'Gửi kế hoạch chi tiết', owner: 'me', done: false })]);
  });

  it('TT-03 API tương thích OpenAI (LM Studio): POST /v1/chat/completions, đọc stream SSE', async () => {
    const n = noteWith(3);
    const { calls } = stubChat(() => openaiStream(sumJSON('lm')));
    const r = await runSummary(n, useFor('oai-local', 'qwen2.5-7b-instruct'));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://localhost:1234/v1/chat/completions');
    expect(calls[0].body).toMatchObject({ model: 'qwen2.5-7b-instruct', stream: true, temperature: 0.3 });
    expect(calls[0].body.format).toBeUndefined();
    expect(r.e.summary).toBe('Tổng quan lm.');
  });

  it('TT-03 hộp tóm tắt có nút Huỷ, không có dãy Phần; xong thì ghi "Ollama · tên model"', async () => {
    const n = noteWith(5);
    stubChat(() => ollamaStream(sumJSON('ngắn')));
    const p = enhanceReal(n, null);
    expect(modalTitle()).toBe('Summarizing the meeting');
    expect(document.querySelector('.modal-foot')!.textContent).toContain('Cancel');
    expect(document.querySelector('.chunk-steps')).toBeNull();
    await p;
    expect(modalTitle()).toBeNull();
    expect(n.enhanced.by).toMatchObject({ provider: 'ollama', model: 'qwen2.5:7b' });
    expect(ui.noteTab).toBe('enhanced');
    expect(verMeta(versionsOf(n)[0]).who).toBe('Ollama · qwen2.5:7b');
    expect(toasts().some(t => t.includes('Ollama · qwen2.5:7b finished the summary') && !t.includes('parts)'))).toBe(true);
  });

  it.each([[true, 'mine'], [false, 'enhanced']] as const)('model AI tóm tắt nền xong, đang gõ ghi chú: %s thì ở tab %s (#358)', async (typing, tab) => {
    const n = noteWith(3); stubChat(() => ollamaStream(sumJSON('nền'))); history.replaceState(null, '', '#/note/' + n.id); render();
    if (typing) document.querySelector<HTMLElement>('#notes-area')!.focus();
    await enhanceReal(n, null, { bg: true }); expect(n.enhanced).toBeTruthy(); expect(ui.noteTab).toBe(tab); expect(!!document.querySelector('#notes-area')).toBe(typing);
  });
  // #394: có biên bản thì Lời thoại là một tab; mở Biên bản sẽ ẩn ô đang gõ, phím sau thành phím tắt (R là Ghi âm)
  const typingAt = { 'sửa một dòng': ['.t-text.is-editing', (id: string) => startEdit(id, 1)], 'ô tìm': ['#t-find-q', (id: string) => openFindBar(id)], 'ô Hỏi đáp': ['#chat-input', () => { ui.chatOpen = true; render(); }] } as const;
  for (const fails of [false, true]) it.each(Object.entries(typingAt))(`đang gõ ở %s, biên bản chạy nền ${fails ? 'viết lỗi' : 'xong'}: ở nguyên tab Lời thoại, ô giữ con trỏ`, async (_name, [at, open]) => {
    const n = noteWith(3); pickTab('side'); history.replaceState(null, '', '#/note/' + n.id); render(); open(n.id); const box = () => document.querySelector<HTMLElement>(at)!; if (at.includes('editing')) Object.defineProperty(box(), 'isContentEditable', { value: true }); /* jsdom không có thuộc tính này */ box().focus(); expect(document.activeElement).toBe(box());
    stubChat(() => (fails ? httpError(500, 'boom') : ollamaStream(sumJSON('nền')))); await enhanceReal(n, null, { bg: true }); expect(!!n.enhanced).toBe(!fails);
    expect(ui.editorPane).toBe('side'); expect(document.activeElement).toBe(box()); expect(document.querySelector('#modal-root')!.childElementCount).toBe(0); ui.chatOpen = false; ui.tFind = null; ui.tEdit = null; ui.editorPane = 'notes';
  });
  it('dừng ghi ở khung Lời thoại, biên bản xong: hiện Biên bản, không nằm sau tab Lời thoại', async () => {
    const n = noteWith(3); pickTab('side'); history.replaceState(null, '', '#/note/' + n.id); stubChat(() => ollamaStream(sumJSON('nền'))); render();
    await enhanceReal(n, null, { bg: true }); expect(document.querySelector('.editor-grid')!.getAttribute('data-pane')).toBe('notes'); expect(document.querySelector('.mt-tabs [aria-selected="true"]')!.getAttribute('data-value')).toBe('enhanced');
  });
});

describe('llmChat: đọc stream', () => {
  const noNewline = (body: string) => () => new Response(body, { status: 200 });
  it('Ollama: dòng cuối không có xuống dòng vẫn được đọc', async () => {
    stubChat(noNewline(['Xin ', 'chào'].map(p => JSON.stringify({ message: { content: p }, done: false })).concat(JSON.stringify({ message: { content: '' }, done: true })).join('\n')));
    const tokens: string[] = [];
    expect(await llmChat({ messages: [], use: useFor('ollama', 'm'), onToken: p => tokens.push(p) })).toBe('Xin chào');
    expect(tokens).toEqual(['Xin ', 'chào']);
  });
  it('API tương thích OpenAI: dòng data cuối không có xuống dòng vẫn được đọc', async () => {
    stubChat(noNewline(['Xin ', 'chào'].map((p, i) => `data: ${JSON.stringify({ choices: [{ delta: { content: p }, finish_reason: i ? 'stop' : null }] })}`).join('\n\n')));
    expect(await llmChat({ messages: [], use: useFor('oai-local', 'm') })).toBe('Xin chào');
  });
});

/* #85: server trên máy báo lỗi giữa stream (đã trả 200), hoặc stream đóng mà thiếu dấu kết thúc. */
const ndjson = (...lines: unknown[]) => () => new Response(lines.map(l => JSON.stringify(l)).join('\n') + '\n', { status: 200 });
const sseBody = (...events: unknown[]) => () => new Response(events.map(e => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join(''), { status: 200 });
const oPiece = (content: string) => ({ model: 'm', message: { role: 'assistant', content }, done: false });
const cPiece = (content: string, finish_reason: string | null = null) => ({ choices: [{ index: 0, delta: { content }, finish_reason }] });

describe('llmChat: lỗi giữa stream và câu trả lời chưa xong (#85)', () => {
  it('Ollama: dòng {"error":"model crashed"} giữa chừng → reject kind stream kèm lời server, không trả phần đã nhận', async () => {
    stubChat(ndjson(oPiece('{"tong_quan":"Cuộc'), { error: 'model crashed' }, oPiece('không tới đây')));
    const tokens: string[] = [];
    await expect(llmChat({ messages: [], use: useFor('ollama', 'm'), onToken: p => tokens.push(p) })).rejects.toMatchObject({ kind: 'stream', body: 'model crashed', received: '{"tong_quan":"Cuộc'.length });
    expect(tokens).toEqual(['{"tong_quan":"Cuộc']);
  });
  it('API tương thích OpenAI: data: {"error":{"message":"Model unloaded"}} → reject kind stream', async () => {
    stubChat(sseBody(cPiece('Một phần'), { error: { message: 'Model unloaded' } }));
    await expect(llmChat({ messages: [], use: useFor('oai-local', 'm') })).rejects.toMatchObject({ kind: 'stream', body: 'Model unloaded' });
  });
  it('lời server dài: giữ tối đa 240 ký tự', async () => {
    stubChat(ndjson({ error: 'x'.repeat(500) }));
    const err: any = await llmChat({ messages: [], use: useFor('ollama', 'm') }).catch(e => e);
    expect(err.body).toHaveLength(240);
  });
  it('API tương thích OpenAI: kết thúc bằng [DONE] mà không có finish_reason → reject incomplete', async () => {
    stubChat(sseBody(cPiece('Một '), cPiece('phần'), '[DONE]'));
    await expect(llmChat({ messages: [], use: useFor('oai-local', 'm') })).rejects.toMatchObject({ kind: 'incomplete', received: 8 });
  });
  it('Ollama: stream đóng mà không có dòng done:true → reject incomplete', async () => {
    stubChat(ndjson(oPiece('Một '), oPiece('phần')));
    await expect(llmChat({ messages: [], use: useFor('ollama', 'm') })).rejects.toMatchObject({ kind: 'incomplete', received: 8 });
  });
  it('dừng vì chạm trần độ dài (done_reason / finish_reason length) → reject length; content_filter → filtered', async () => {
    stubChat(ndjson(oPiece('Một phần'), { model: 'm', message: { role: 'assistant', content: '' }, done: true, done_reason: 'length' }));
    await expect(llmChat({ messages: [], use: useFor('ollama', 'm') })).rejects.toMatchObject({ kind: 'length' });
    stubChat(sseBody(cPiece('Một phần', 'length'), '[DONE]'));
    await expect(llmChat({ messages: [], use: useFor('oai-local', 'm') })).rejects.toMatchObject({ kind: 'length' });
    stubChat(sseBody(cPiece('Một phần', 'content_filter'), '[DONE]'));
    await expect(llmChat({ messages: [], use: useFor('oai-local', 'm') })).rejects.toMatchObject({ kind: 'filtered' });
  });
  it('dấu kết thúc bình thường: Ollama done:true (done_reason stop), OpenAI finish_reason stop → trả đủ chữ', async () => {
    stubChat(ndjson(oPiece('Xin '), oPiece('chào'), { model: 'm', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' }));
    expect(await llmChat({ messages: [], use: useFor('ollama', 'm') })).toBe('Xin chào');
    stubChat(sseBody(cPiece('Xin '), cPiece('chào', 'stop'), '[DONE]'));
    expect(await llmChat({ messages: [], use: useFor('oai-local', 'm') })).toBe('Xin chào');
  });

  it('Tóm tắt: lỗi giữa stream → một request (không nhờ viết lại JSON), hộp lỗi ghi lời server, không thêm phiên bản', async () => {
    const n = noteWith(5);
    const { calls } = stubChat(ndjson(oPiece('{"tong_quan":"Cuộc'), { error: 'llama runner process has terminated: signal: killed' }));
    await enhanceReal(n, null);
    expect(calls).toHaveLength(1);
    expect(modalTitle()).toBe('Couldn\'t summarize');
    const text = document.querySelector('#modal-root')!.textContent!;
    expect(text).toContain('Ollama reported an error partway, so the answer is incomplete and wasn\'t saved: llama runner process has terminated: signal: killed.');
    expect(text).not.toContain('wrong format');
    expect(n.enhanced).toBeNull();
    expect(n.versions || []).toHaveLength(0);
    expect(aiCfg().pstatus.ollama).toMatchObject({ ok: false, error: expect.stringContaining('Summary failed: Ollama reported an error partway') });
  });
  it('Tóm tắt: stream thiếu done:true → một request, báo chưa xong, không thêm phiên bản', async () => {
    const n = noteWith(5);
    const { calls } = stubChat(ndjson(oPiece(sumJSON('cụt'))));
    await enhanceReal(n, null);
    expect(calls).toHaveLength(1);
    expect(document.querySelector('#modal-root')!.textContent).toContain('Ollama stopped partway, so the incomplete answer wasn\'t saved. Try again.');
    expect(n.enhanced).toBeNull();
  });
  it('Tóm tắt nhiều phần: phần 2 lỗi giữa stream → không lưu bản cụt của phần 2 vào chunkCache', async () => {
    const n = noteWith(30);
    stubChat((c, i) => i === 1 ? ndjson(oPiece('- [00:10] Ý cụt'), { error: 'model crashed' })() : okReply(c, i));
    const err: any = await runSummary(n, llm()).catch(e => e);
    expect(err).toMatchObject({ kind: 'stream', kept: 1, chunks: 3 });
    const key = Object.keys(n.chunkCache)[0];
    expect(n.chunkCache[key][0]).toBe('- [00:10] Ý của phần, lượt 1');
    expect(n.chunkCache[key][1]).toBeFalsy();
  });
  it('Chạy 2 model, một bên lỗi giữa stream: cột ghi lời server', async () => {
    const n = noteWith(5);
    stubChat(c => c.body.model === 'bad:1' ? ndjson(oPiece('{"a'), { error: 'model crashed' })() : ollamaStream(sumJSON('tốt')));
    await enhancePair(n, [useFor('ollama', 'qwen2.5:7b'), useFor('ollama', 'bad:1')]);
    expect(document.querySelector('#pair-1 .pair-err')!.textContent).toContain('Ollama · bad:1 reported an error partway, so the answer is incomplete and wasn\'t saved: model crashed.');
  });

  it('Hỏi đáp: lỗi giữa stream → giữ chữ đã hiện trong bong bóng, ghi "Câu trả lời chưa xong" kèm lời server, không lưu vào n.chat', async () => {
    const n: any = state.notes.find(x => x.id === 'n-retro'); n.chat = [{ role: 'me', text: 'Hỏi?' }];
    stubChat(ndjson(oPiece('Nhóm chốt '), { error: 'model crashed' }));
    const bubble = document.createElement('div');
    await chatReal(n, 'Hỏi?', bubble);
    expect(n.chat).toHaveLength(1);
    expect(bubble.textContent).toContain('Nhóm chốt');
    expect(bubble.textContent).toContain('The answer is incomplete. Ollama reported an error partway, so the answer is incomplete and wasn\'t saved: model crashed.');
    expect(bubble.querySelector('a[href="#/settings/ai"]')).not.toBeNull();
  });
  it('Hỏi đáp: SSE thiếu finish_reason → không lưu vào n.chat, báo chưa xong', async () => {
    const n: any = state.notes.find(x => x.id === 'n-retro'); n.chat = [{ role: 'me', text: 'Hỏi?' }];
    aiCfg().llm.provider = 'oai-local';
    stubChat(sseBody(cPiece('Một phần'), '[DONE]'));
    const bubble = document.createElement('div');
    await chatReal(n, 'Hỏi?', bubble);
    expect(n.chat).toHaveLength(1);
    expect(bubble.textContent).toContain('The answer is incomplete.');
    expect(bubble.textContent).toContain('stopped partway, so the incomplete answer wasn\'t saved. Try again.');
  });
});

describe('runSummary: lời thoại dài chia phần', () => {
  it('TT-05 trên 9.000 ký tự: chia phần tối đa 6.000 ký tự, tóm tắt từng phần rồi gộp một lần', async () => {
    const n = noteWith(30); // khoảng 12.700 ký tự
    const chunks = transcriptChunks(n);
    expect(chunks.join('\n').length).toBeGreaterThan(9000);
    expect(chunks).toHaveLength(3);
    chunks.forEach(c => expect(c.length).toBeLessThanOrEqual(CHUNK_CHARS));
    const { calls } = stubChat(okReply);
    const onChunk = vi.fn();
    const r = await runSummary(n, llm(), { onChunk });
    expect(calls).toHaveLength(4);
    calls.slice(0, 3).forEach((c, i) => {
      expect(c.body.format).toBeUndefined();
      expect(userMsg(c)).toContain(`Transcript part ${i + 1}/3:\n${chunks[i]}`);
    });
    expect(calls[3].body.format).toBe('json');
    expect(userMsg(calls[3])).toContain('Summary of each transcript part:\n--- Part 1 ---\n- [00:10] Ý của phần, lượt 1');
    expect(userMsg(calls[3])).toContain('--- Part 3 ---');
    expect(onChunk.mock.calls).toEqual([[0, 'active'], [0, 'done'], [1, 'active'], [1, 'done'], [2, 'active'], [2, 'done'], [3, 'active']]);
    expect(r).toMatchObject({ multi: true, chunks: 3, meta: { chunks: 3 } });
    expect(r.e.summary).toBe('Tổng quan gộp.');
  });

  it('TT-05 hộp có dãy Phần 1/N … Gộp các phần, kết quả là một bản gộp', async () => {
    const n = noteWith(30);
    stubChat(okReply);
    const p = enhanceReal(n, null);
    expect([...document.querySelectorAll('.chunk-steps li')].map(li => li.textContent)).toEqual(['Part 1/3', 'Part 2/3', 'Part 3/3', 'Merge parts']);
    await p;
    expect(versionsOf(n)).toHaveLength(1);
    expect(n.enhanced.summary).toBe('Tổng quan gộp.');
    expect(toasts().some(t => t.includes('(3 parts)'))).toBe(true);
  });

  it('TT-06 lỗi ở phần 2: giữ phần 1 trong chunkCache; chạy lại chỉ gọi phần thiếu rồi gộp', async () => {
    const n = noteWith(30);
    stubChat((c, i) => i === 1 ? netError() : okReply(c, i));
    const err: any = await runSummary(n, llm()).catch(e => e);
    expect(err).toMatchObject({ kind: 'net', kept: 1, chunks: 3 });
    const key = Object.keys(n.chunkCache)[0];
    expect(n.chunkCache[key]).toEqual(['- [00:10] Ý của phần, lượt 1']);

    const { calls } = stubChat(okReply);
    const seen: [number, string, number][] = [];
    const r = await runSummary(n, llm(), { onChunk: (i, st) => seen.push([i, st, calls.length]) });
    // Phần 1 có ✓ trước khi gọi model lần nào
    expect(seen[0]).toEqual([0, 'done', 0]);
    expect(seen.filter(s => s[0] === 0)).toHaveLength(1);
    expect(calls).toHaveLength(3);
    expect(userMsg(calls[0])).toContain('Transcript part 2/3');
    expect(userMsg(calls[1])).toContain('Transcript part 3/3');
    expect(userMsg(calls[2])).toContain('--- Part 1 ---\n- [00:10] Ý của phần, lượt 1');
    expect(r.e.summary).toBe('Tổng quan gộp.');
    expect(n.chunkCache[key]).toBeUndefined();
  });

  it('TT-06 hộp lỗi "Đã xong 1/N phần", nút Chạy tiếp; Chạy tiếp thì Phần 1 có ✓ ngay', async () => {
    const n = noteWith(30);
    stubChat((c, i) => i === 1 ? netError() : okReply(c, i));
    await enhanceReal(n, null);
    expect(modalTitle()).toBe('Couldn\'t summarize');
    expect(document.querySelector('#modal-root')!.textContent).toContain('1/3 parts done.');
    const btn = document.querySelector('[data-action="ver-redo-run"]') as HTMLElement;
    expect(btn.textContent).toBe('Continue');
    expect(btn.dataset).toMatchObject({ note: n.id, provider: 'ollama', model: 'qwen2.5:7b' });
    expect(n.enhanced).toBeNull();

    // Như bộ xử lý nút ver-redo-run: chạy lại với cùng model
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    const { calls } = stubChat(async (c, i) => { await gate; return okReply(c, i); });
    const p = enhanceReal(n, useFor(btn.dataset.provider!, btn.dataset.model!));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(document.querySelector('#cs-0')!.classList.contains('is-done')).toBe(true);
    expect(document.querySelector('#cs-1')!.classList.contains('is-active')).toBe(true);
    release(); await p;
    expect(calls).toHaveLength(3);
    expect(n.enhanced.summary).toBe('Tổng quan gộp.');
  });
});

describe('Ollama: options.num_ctx theo độ dài prompt', () => {
  /** Request vừa ngữ cảnh đã đặt: prompt ước lượng cộng phần trả lời không quá num_ctx. */
  const fits = (c: { body: any }) => { expect(c.body.options.num_ctx).toBeGreaterThanOrEqual(promptTokens(c.body.messages) + REPLY_TOKENS); expect(c.body.options.num_ctx).toBeLessThanOrEqual(NUM_CTX_MAX); };

  it('numCtxFor: làm tròn lên 4096/8192/16384, vượt trần thì 0', () => {
    const msg = (chars: number) => [{ role: 'user', content: 'x'.repeat(chars) }];
    expect(numCtxFor(msg(10))).toBe(NUM_CTX_MIN);
    expect(numCtxFor(msg(8000))).toBe(8192);
    expect(numCtxFor(msg(20000))).toBe(16384);
    expect(numCtxFor(msg(PROMPT_CHARS_MAX + 100))).toBe(0);
  });

  it('lời thoại ngắn: request tóm tắt có num_ctx đủ cho prompt', async () => {
    const n = noteWith(20);
    const { calls } = stubChat(() => ollamaStream(sumJSON('ngắn')));
    await runSummary(n, llm());
    expect(calls[0].body.options).toMatchObject({ temperature: 0.3, num_ctx: 8192 });
    fits(calls[0]);
  });

  it('lời thoại dài: mọi request phần và gộp đều có num_ctx', async () => {
    const n = noteWith(30);
    const { calls } = stubChat(okReply);
    await runSummary(n, llm());
    expect(calls).toHaveLength(4);
    calls.forEach(fits);
  });

  it('API tương thích OpenAI không gửi num_ctx (không có tham số ngữ cảnh theo request)', async () => {
    const { calls } = stubChat(() => openaiStream(sumJSON('lm')));
    await runSummary(noteWith(3), useFor('oai-local', 'qwen2.5-7b-instruct'));
    expect(calls[0].body.options).toBeUndefined();
    expect(calls[0].body.num_ctx).toBeUndefined();
  });

  it('cuộc họp rất dài: tóm tắt các phần vượt ngữ cảnh thì gộp theo nhóm trước, lần gộp cuối vẫn vừa trần', async () => {
    const n = noteWith(300); // khoảng 126.000 ký tự, 22 phần
    const chunks = transcriptChunks(n);
    expect(chunks.length).toBe(22);
    // Mỗi phần trả về khoảng 2.000 ký tự: ghép 22 phần quá ngữ cảnh tối đa
    const long = (i: number) => `- [00:10] Ý của phần ${i + 1} `.padEnd(2000, 'y');
    const { calls } = stubChat((c, i) => isMerge(c.body) ? ollamaStream(sumJSON('gộp')) : ollamaStream(long(i)));
    const progress: string[] = [];
    const r = await runSummary(n, llm(), { onProgress: t => progress.push(t) });
    calls.forEach(fits);
    const groupCalls = calls.slice(chunks.length, -1);
    expect(groupCalls.length).toBeGreaterThanOrEqual(2);
    groupCalls.forEach(c => expect(c.body.messages[0].content).toContain('Merge the summaries of the meeting transcript parts'));
    // Không bỏ phần nào: phần đầu và phần cuối đều nằm trong một nhóm
    const grouped = groupCalls.map(userMsg).join('\n');
    expect(grouped).toContain('Ý của phần 1 ');
    expect(grouped).toContain(`Ý của phần ${chunks.length} `);
    const last = calls[calls.length - 1];
    expect(last.body.format).toBe('json');
    expect(userMsg(last)).toContain(`Ý của phần ${chunks.length + 1} `);
    expect(progress.some(p => p.startsWith('Very long transcript: merging group 1/'))).toBe(true);
    // #281: lần gộp cuối ghi lại câu gộp (trước kia số ký tự đã nhận đè lên câu "nhóm n/m"), không đếm ký tự
    expect(progress.at(-1)).toBe('Merging the parts into one summary…');
    expect(progress.filter(p => /characters?/.test(p))).toEqual([]);
    expect(r.e.summary).toBe('Tổng quan gộp.');
  });

  it('groupParts: nhóm liền nhau theo thứ tự, phần dài hơn chỗ trống đứng riêng', () => {
    expect(groupParts(['a'.repeat(50), 'b'.repeat(50), 'c'.repeat(50)], 140)).toEqual([['a'.repeat(50), 'b'.repeat(50)], ['c'.repeat(50)]]);
    expect(groupParts(['a'.repeat(300), 'b'], 100)).toEqual([['a'.repeat(300)], ['b']]);
  });

  it('prompt vượt trần (Ghi chú tay rất dài): không gửi request, báo lỗi rõ, không đánh dấu Ollama lỗi', async () => {
    const n = noteWith(4);
    n.raw = 'Ghi chú '.repeat(5000); // 40.000 ký tự
    const { calls } = stubChat(() => ollamaStream(sumJSON('x')));
    const err: any = await runSummary(n, llm()).catch(e => e);
    expect(err).toMatchObject({ kind: 'ctx', max: NUM_CTX_MAX });
    expect(err.tokens).toBeGreaterThan(NUM_CTX_MAX);
    expect(calls).toHaveLength(0);

    await enhanceReal(n, null);
    expect(modalTitle()).toBe('Couldn\'t summarize');
    expect(document.querySelector('#modal-root')!.textContent).toContain('The meeting is too long for this model.');
    expect(aiCfg().pstatus.ollama?.ok).not.toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('Hỏi đáp: request có num_ctx', async () => {
    const n: any = noteWith(30); n.chat = [{ role: 'me', text: 'Ai gửi báo cáo?' }];
    const { calls } = stubChat(() => ollamaStream('Chị Lan.'));
    const bubble = document.createElement('div');
    await chatReal(n, 'Ai gửi báo cáo?', bubble);
    expect(calls).toHaveLength(1);
    fits(calls[0]);
    expect(bubble.textContent).toContain('Chị Lan.');
  });
});

describe('runSummary: JSON sai định dạng', () => {
  const NOT_JSON = 'Dưới đây là bản tóm tắt cuộc họp: nhóm đã thống nhất phương án hai.';

  it('TT-07 JSON sai lần đầu: nhờ model viết lại một lần, rồi lưu phiên bản bình thường', async () => {
    const n = noteWith(4);
    const { calls } = stubChat((_, i) => ollamaStream(i === 0 ? NOT_JSON : sumJSON('viết lại')));
    const progress: string[] = [];
    const r = await runSummary(n, llm(), { onProgress: t => progress.push(t) });
    expect(calls).toHaveLength(2);
    expect(progress).toContain('Finishing the summary…');
    const m = calls[1].body.messages;
    expect(m).toHaveLength(4);
    expect(m[2]).toEqual({ role: 'assistant', content: NOT_JSON });
    expect(m[3]).toEqual({ role: 'user', content: `Rewrite using ONLY valid JSON in the structure ${SUM_SCHEMA}` });
    expect(calls[1].body.format).toBe('json');
    expect(r.e.summary).toBe('Tổng quan viết lại.');

    stubChat((_, i) => ollamaStream(i === 0 ? NOT_JSON : sumJSON('viết lại')));
    await enhanceReal(n, null);
    expect(versionsOf(n)).toHaveLength(1);
    expect(n.enhanced.summary).toBe('Tổng quan viết lại.');
  });

  it('TT-07 JSON bọc trong chữ thừa vẫn đọc được, không cần viết lại', async () => {
    const n = noteWith(4);
    const { calls } = stubChat(() => ollamaStream('Kết quả:\n```json\n' + sumJSON('bọc') + '\n```'));
    const r = await runSummary(n, llm());
    expect(calls).toHaveLength(1);
    expect(r.e.summary).toBe('Tổng quan bọc.');
  });

  it('TT-08 JSON sai cả hai lần: báo lỗi kèm khoảng 300 ký tự đầu, giữ nguyên bản tóm tắt cũ, không thêm phiên bản', async () => {
    const n: any = state.notes.find(x => x.id === 'n-standup-0210');
    expect(n.enhanced).not.toBeNull();
    versionsOf(n);
    const before = JSON.stringify({ e: n.enhanced, v: n.versions, a: n.vActive });
    const bad = 'Xin lỗi, mình không viết được JSON. '.repeat(15);
    const { calls } = stubChat(() => ollamaStream(bad));
    const err: any = await runSummary(n, llm()).catch(e => e);
    expect(calls).toHaveLength(2);
    expect(err).toMatchObject({ kind: 'json', text: bad });

    stubChat(() => ollamaStream(bad));
    history.replaceState(null, '', '#/note/' + n.id);
    await enhanceReal(n, null);
    expect(modalTitle()).toBe('Couldn\'t summarize');
    expect(document.querySelector('#modal-root')!.textContent).toContain('The model returned content in the wrong format');
    expect(document.querySelector('#modal-root pre.w-err')!.textContent).toBe(bad.slice(0, 300));
    expect(JSON.stringify({ e: n.enhanced, v: n.versions, a: n.vActive })).toBe(before);
  });
});

describe('pushVersion: phiên bản tóm tắt', () => {
  const e = (actions: [string, boolean][], tag = '') => ({ summary: 'Bản ' + tag, points: [], decisions: [], questions: [], actions: actions.map(([text, done]) => ({ text, owner: 'me', done })) });

  it('TT-10 phiên bản thứ hai: giữ việc đã tick nếu bản mới có việc trùng nội dung', () => {
    const n = noteWith(2);
    n.enhanced = e([['Gửi kế hoạch chi tiết', true], ['Cập nhật mock', false]], '1');
    const old = n.enhanced;
    versionsOf(n);
    pushVersion(n, e([['  gửi KẾ HOẠCH chi tiết ', false], ['New task', false]], '2'), { provider: 'ollama', model: 'qwen2.5:7b', seconds: 4, sample: false });
    expect(n.versions).toHaveLength(2);
    expect(n.vActive).toBe(n.versions[1].id);
    expect(n.enhanced.actions.map(a => a.done)).toEqual([true, false]);
    expect(n.versions[0].data).toBe(old);
    expect(n.versions[1]).toMatchObject({ provider: 'ollama', model: 'qwen2.5:7b', at: Date.now(), data: null });
  });

  it('TT-10 nút chọn phiên bản hiện "Bản 2/2" sau khi tóm tắt lại (#186: thay thanh phiên bản)', async () => {
    const n = noteWith(4);
    stubChat(() => ollamaStream(sumJSON('1')));
    await enhanceReal(n, null);
    n.enhanced.actions[0].done = true;
    stubChat(() => ollamaStream(sumJSON('2')));
    await enhanceReal(n, null);
    const b = document.createElement('button'); document.body.append(b); noteMenu(n.id, b);
    expect(document.querySelector('.menu')!.textContent).toContain('Version 2/2'); closeMenu(false);
    expect(n.enhanced.actions[0]).toMatchObject({ text: 'Gửi kế hoạch chi tiết', done: true });
  });

  function tenVersions() {
    const n = noteWith(2);
    n.enhanced = e([], '1'); versionsOf(n);
    for (let i = 2; i <= MAX_VERSIONS; i++) pushVersion(n, e([], String(i)), { provider: 'ollama', model: 'm' + i });
    expect(n.versions).toHaveLength(10);
    // Người dùng chọn lại bản 1 làm bản đang dùng
    const first = n.versions[0];
    n.versions.find(v => v.id === n.vActive)!.data = n.enhanced;
    n.enhanced = first.data; first.data = null; n.vActive = first.id;
    return { n, first, second: n.versions[1] };
  }

  it('TT-11 quá 10 bản: vẫn 10 bản, bản mới thành bản đang dùng', () => {
    const { n } = tenVersions();
    pushVersion(n, e([], '11'), { provider: 'ollama', model: 'm11' });
    expect(n.versions).toHaveLength(MAX_VERSIONS);
    expect(n.vActive).toBe(n.versions[n.versions.length - 1].id);
    expect(n.enhanced.summary).toBe('Bản 11');
  });

  it('TT-11 quá 10 bản khi bản đang dùng là bản 1: xoá bản cũ nhất không phải bản đang dùng, bản 1 vẫn còn', () => {
    const { n, first, second } = tenVersions();
    pushVersion(n, e([], '11'), { provider: 'ollama', model: 'm11' });
    expect(n.versions).toHaveLength(MAX_VERSIONS);
    expect(n.versions.some(v => v.id === first.id)).toBe(true);
    expect(n.versions.some(v => v.id === second.id)).toBe(false);
  });
});

describe('enhancePair: chạy 2 model song song', () => {
  it('SS-09 một bên lỗi: "Xong 1 trong 2 model", bên xong lưu phiên bản, bên lỗi có lý do và Chạy lại, không mở So sánh', async () => {
    const n: any = state.notes.find(x => x.id === 'n-standup-0210');
    history.replaceState(null, '', '#/note/' + n.id);
    versionsOf(n);
    const active = n.vActive; const enhanced = JSON.stringify(n.enhanced); const count = n.versions.length;
    stubChat(c => c.body.model === 'llama3.1:8b' ? httpError(404, '{"error":"model \\"llama3.1:8b\\" not found, try pulling it first"}') : ollamaStream(sumJSON('qwen')));
    await enhancePair(n, [useFor('ollama', 'qwen2.5:7b'), useFor('ollama', 'llama3.1:8b')]);
    expect(modalTitle()).toBe('Running 2 models');
    expect(document.querySelector('#process-title')!.textContent).toBe('1 of 2 models finished');
    expect(document.querySelector('#pair-0')!.textContent).toContain('Done · 1 task · saved as a version');
    const bad = document.querySelector('#pair-1')!;
    expect(bad.textContent).toContain('Error 404 from the server.');
    const redo = bad.querySelector('[data-action="ver-redo-run"]') as HTMLElement;
    expect(redo.textContent).toBe('Run again');
    expect(redo.dataset).toMatchObject({ provider: 'ollama', model: 'llama3.1:8b' });
    expect(document.querySelector('#cmp-body')).toBeNull();
    // Bản đang dùng không đổi, tab Bản tóm tắt xem bản vừa xong
    expect(n.versions).toHaveLength(count + 1);
    const added = n.versions[n.versions.length - 1];
    expect(added).toMatchObject({ model: 'qwen2.5:7b', provider: 'ollama' });
    expect(added.data.summary).toBe('Tổng quan qwen.');
    expect(n.vActive).toBe(active);
    expect(JSON.stringify(n.enhanced)).toBe(enhanced);
    expect(ui.noteTab).toBe('enhanced');
    expect(ui.viewVer[n.id]).toBe(added.id);
  });
});
