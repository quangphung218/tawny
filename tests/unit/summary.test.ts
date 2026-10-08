import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpError, netError, ollamaStream, openaiStream, stubChat, sumJSON } from './helpers/llm';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { llmChat } from '../../src/ai/llm';
import { useFor } from '../../src/ai/providers';
import { CHUNK_CHARS, enhancePair, enhanceReal, meetingContext, runSummary, SUM_SCHEMA, transcriptChunks } from '../../src/ai/summary';
import { MAX_VERSIONS, pushVersion, versionsOf } from '../../src/ai/versions';

/** Ghi chú có `lines` dòng lời thoại, mỗi dòng `len` ký tự (dòng đã định dạng dài hơn khoảng 20 ký tự). */
function noteWith(lines: number, len = 400) {
  const n: any = state.notes.find(x => x.id === 'n-retro');
  n.transcript = Array.from({ length: lines }, (_, i) => [i % 2 ? 'minh' : 'me', `Câu ${i} `.padEnd(len, 'x'), i * 10]);
  n.enhanced = null; delete n.versions; delete n.vActive; delete n.chunkCache;
  return n;
}
const llm = () => aiCfg().llm;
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
    expect(progress.length).toBeGreaterThan(0);
    progress.forEach(p => expect(p).toMatch(/^đã nhận \d+ ký tự…$/));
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
    expect(modalTitle()).toBe('Đang tóm tắt cuộc họp');
    expect(document.querySelector('.modal-foot')!.textContent).toContain('Huỷ');
    expect(document.querySelector('.chunk-steps')).toBeNull();
    await p;
    expect(modalTitle()).toBeNull();
    expect(n.enhanced.by).toMatchObject({ provider: 'ollama', model: 'qwen2.5:7b' });
    expect(ui.noteTab).toBe('enhanced');
    expect(document.querySelector('#view')!.textContent).toContain('Ollama · qwen2.5:7b');
    expect(toasts().some(t => t.includes('Ollama · qwen2.5:7b đã tóm tắt xong') && !t.includes('phần)'))).toBe(true);
  });
});

describe('llmChat: đọc stream', () => {
  const noNewline = (body: string) => () => new Response(body, { status: 200 });
  it('Ollama: dòng cuối không có xuống dòng vẫn được đọc', async () => {
    stubChat(noNewline(['Xin ', 'chào'].map(p => JSON.stringify({ message: { content: p }, done: false })).join('\n')));
    const tokens: string[] = [];
    expect(await llmChat({ messages: [], use: useFor('ollama', 'm'), onToken: p => tokens.push(p) })).toBe('Xin chào');
    expect(tokens).toEqual(['Xin ', 'chào']);
  });
  it('API tương thích OpenAI: dòng data cuối không có xuống dòng vẫn được đọc', async () => {
    stubChat(noNewline(['Xin ', 'chào'].map(p => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}`).join('\n\n')));
    expect(await llmChat({ messages: [], use: useFor('oai-local', 'm') })).toBe('Xin chào');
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
      expect(userMsg(c)).toContain(`Lời thoại phần ${i + 1}/3:\n${chunks[i]}`);
    });
    expect(calls[3].body.format).toBe('json');
    expect(userMsg(calls[3])).toContain('Tóm tắt từng phần của lời thoại:\n--- Phần 1 ---\n- [00:10] Ý của phần, lượt 1');
    expect(userMsg(calls[3])).toContain('--- Phần 3 ---');
    expect(onChunk.mock.calls).toEqual([[0, 'active'], [0, 'done'], [1, 'active'], [1, 'done'], [2, 'active'], [2, 'done'], [3, 'active']]);
    expect(r).toMatchObject({ multi: true, chunks: 3, meta: { chunks: 3 } });
    expect(r.e.summary).toBe('Tổng quan gộp.');
  });

  it('TT-05 hộp có dãy Phần 1/N … Gộp các phần, kết quả là một bản gộp', async () => {
    const n = noteWith(30);
    stubChat(okReply);
    const p = enhanceReal(n, null);
    expect([...document.querySelectorAll('.chunk-steps li')].map(li => li.textContent)).toEqual(['Phần 1/3', 'Phần 2/3', 'Phần 3/3', 'Gộp các phần']);
    await p;
    expect(versionsOf(n)).toHaveLength(1);
    expect(n.enhanced.summary).toBe('Tổng quan gộp.');
    expect(toasts().some(t => t.includes('(3 phần)'))).toBe(true);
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
    expect(userMsg(calls[0])).toContain('Lời thoại phần 2/3');
    expect(userMsg(calls[1])).toContain('Lời thoại phần 3/3');
    expect(userMsg(calls[2])).toContain('--- Phần 1 ---\n- [00:10] Ý của phần, lượt 1');
    expect(r.e.summary).toBe('Tổng quan gộp.');
    expect(n.chunkCache[key]).toBeUndefined();
  });

  it('TT-06 hộp lỗi "Đã xong 1/N phần", nút Chạy tiếp; Chạy tiếp thì Phần 1 có ✓ ngay', async () => {
    const n = noteWith(30);
    stubChat((c, i) => i === 1 ? netError() : okReply(c, i));
    await enhanceReal(n, null);
    expect(modalTitle()).toBe('Chưa tóm tắt được');
    expect(document.querySelector('#modal-root')!.textContent).toContain('Đã xong 1/3 phần.');
    const btn = document.querySelector('[data-action="ver-redo-run"]') as HTMLElement;
    expect(btn.textContent).toBe('Chạy tiếp');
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

describe('runSummary: JSON sai định dạng', () => {
  const NOT_JSON = 'Dưới đây là bản tóm tắt cuộc họp: nhóm đã thống nhất phương án hai.';

  it('TT-07 JSON sai lần đầu: nhờ model viết lại một lần, rồi lưu phiên bản bình thường', async () => {
    const n = noteWith(4);
    const { calls } = stubChat((_, i) => ollamaStream(i === 0 ? NOT_JSON : sumJSON('viết lại')));
    const progress: string[] = [];
    const r = await runSummary(n, llm(), { onProgress: t => progress.push(t) });
    expect(calls).toHaveLength(2);
    expect(progress).toContain('Kết quả chưa đúng định dạng, đang nhờ model viết lại…');
    const m = calls[1].body.messages;
    expect(m).toHaveLength(4);
    expect(m[2]).toEqual({ role: 'assistant', content: NOT_JSON });
    expect(m[3]).toEqual({ role: 'user', content: `Viết lại CHỈ bằng JSON hợp lệ theo cấu trúc ${SUM_SCHEMA}` });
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
    expect(modalTitle()).toBe('Chưa tóm tắt được');
    expect(document.querySelector('#modal-root')!.textContent).toContain('Model trả về nội dung không đúng định dạng');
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
    pushVersion(n, e([['  gửi KẾ HOẠCH chi tiết ', false], ['Việc mới', false]], '2'), { provider: 'ollama', model: 'qwen2.5:7b', seconds: 4, sample: false });
    expect(n.versions).toHaveLength(2);
    expect(n.vActive).toBe(n.versions[1].id);
    expect(n.enhanced.actions.map(a => a.done)).toEqual([true, false]);
    expect(n.versions[0].data).toBe(old);
    expect(n.versions[1]).toMatchObject({ provider: 'ollama', model: 'qwen2.5:7b', at: Date.now(), data: null });
  });

  it('TT-10 thanh phiên bản hiện "Phiên bản 2/2" sau khi tóm tắt lại', async () => {
    const n = noteWith(4);
    stubChat(() => ollamaStream(sumJSON('1')));
    await enhanceReal(n, null);
    n.enhanced.actions[0].done = true;
    stubChat(() => ollamaStream(sumJSON('2')));
    await enhanceReal(n, null);
    expect(document.querySelector('.ver-info')!.textContent).toContain('Phiên bản 2/2');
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
    expect(modalTitle()).toBe('Đang chạy 2 model');
    expect(document.querySelector('#process-title')!.textContent).toBe('Xong 1 trong 2 model');
    expect(document.querySelector('#pair-0')!.textContent).toContain('Xong · 1 việc · đã lưu thành phiên bản');
    const bad = document.querySelector('#pair-1')!;
    expect(bad.textContent).toContain('Lỗi 404 từ server.');
    const redo = bad.querySelector('[data-action="ver-redo-run"]') as HTMLElement;
    expect(redo.textContent).toBe('Chạy lại');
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
