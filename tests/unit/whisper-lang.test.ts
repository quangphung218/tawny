import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { isHallucination } from '../../src/transcript/hallucination';
import { inferenceFields, langCode, lockedLang, pickLang, planLang, firstSpeech } from '../../src/transcript/whisper-lang';
import { whisperBusy, whisperLines, whisperTranscribe } from '../../src/transcript/whisper';
import { onClick } from '../../src/events/click';
import { transcriptPaneHtml } from '../../src/screens/editor';

/* #63: lọc câu bịa của whisper, Tự nhận diện nghiêng tiếng Việt và khoá ngôn ngữ theo cuộc họp */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); } },
}));

describe('isHallucination: câu kết video, nhãn âm thanh, chỉ dấu câu', () => {
  it.each([
    ['rỗng', ''], ['chỉ dấu câu', '...'], ['chỉ ký hiệu', '♪ ♪'], ['gạch', ' - '],
    ['nhãn []', '[Music]'], ['nhãn [] tiếng Việt', '[Âm nhạc]'], ['nhãn ()', '(cười)'], ['nhãn **', '**Applause**'],
    ['mở đầu ♪', '♪ la la la'],
    ['đăng ký kênh', 'Hãy đăng ký kênh để ủng hộ mình nhé!'], ['nhớ like', 'Nhớ like và share video.'], ['bấm chuông', 'Bấm chuông để nhận thông báo.'],
    ['ghiền mì gõ', 'Hãy subscribe cho kênh Ghiền Mì Gõ để không bỏ lỡ những video hấp dẫn'],
    ['subtitles by', 'Subtitles by the Amara.org community'], ['thanks for watching', 'Thanks for watching!'], ['thank you for watching', 'Thank you for watching.'],
    ['cảm ơn đã theo dõi', 'Cảm ơn các bạn đã theo dõi.'],
    ['cảm ơn đã theo dõi + chữ đệm', 'Cảm ơn các bạn đã theo dõi nhé!'], ['hẹn gặp lại trong video tiếp theo', 'Hẹn gặp lại các bạn trong những video tiếp theo.'],
    ['subscribe lặp trong đoạn', 'Subscribe! Subscribe!'],
    ['không bỏ lỡ video hấp dẫn (#286)', 'Để không bỏ lỡ những video hấp dẫn'], ['không bỏ lỡ video mới nhất (#286)', 'Để không bỏ lỡ các video mới nhất nhé!'],
    ['hoa thường, NFD', 'ĐĂNG KÝ KÊNH'.normalize('NFD')],
  ])('bỏ: %s', (_name, text) => { expect(isHallucination(text)).toBe(true); });

  it.each([
    ['đăng ký tài khoản', 'Mọi người nhớ đăng ký tài khoản trước thứ Sáu.'],
    ['subscribe trong câu họp', 'Bên mình subscribe gói Pro từ tháng sau.'],
    ['phụ đề trong câu họp', 'Nhớ thêm phụ đề cho video giới thiệu sản phẩm.'],
    ['cảm ơn đã theo dõi buổi demo', 'Cảm ơn các bạn đã theo dõi buổi demo hôm nay của nhóm.'],
    ['bấm chuông cửa', 'Ai vừa bấm chuông cửa vậy?'],
    ['ngoặc trong câu', 'Doanh thu (quý ba) tăng mười phần trăm.'],
    ['số', '2024'], ['câu thường', 'Xin chào mọi người.'], ['tiếng Anh thường', 'We will ship on Friday.'],
    // Câu họp thật ngắn reviewer liệt kê (vòng sửa #124): có cụm nhưng còn chữ nội dung, hoặc chỉ có cụm mơ hồ mà whisper vẫn tin
    ['hẹn gặp lại tuần sau', 'Ok, hẹn gặp lại các bạn tuần sau.'], ['hẹn gặp lại các bạn', 'Hẹn gặp lại các bạn.'],
    ['mình subscribe rồi', 'Mình subscribe rồi.'], ['đã subscribe chưa', 'Đã subscribe chưa?'], ['subscribe đứng riêng', 'Subscribe!'],
    ['phụ đề tiếng Việt', 'Phụ đề tiếng Việt.'], ['phụ đề bởi', 'Phụ đề bởi'], ['bấm chuông đi em', 'Bấm chuông đi em.'], ['nhớ bấm chuông', 'Nhớ bấm chuông nhé!'],
    ['nhớ like bài công ty', 'Nhớ like bài của công ty nhé'], ['đăng ký kênh phân phối', 'Bên mình đăng ký kênh phân phối mới'],
    ['đăng ký tài khoản ngắn', 'Đăng ký tài khoản đi.'],
    ['đừng bỏ lỡ hạn (#286)', 'Đừng bỏ lỡ hạn nộp báo cáo'], ['video hấp dẫn khách hàng (#286)', 'Video hấp dẫn khách hàng hơn ảnh'],
    ['không bỏ lỡ thông báo (#286)', 'Để không bỏ lỡ thông báo nhé.'], ['không bỏ lỡ video của khách (#286)', 'Để không bỏ lỡ video của khách hàng, mình ghi lịch lại.'],
  ])('giữ: %s', (_name, text) => { expect(isHallucination(text)).toBe(false); });

  // Cụm mơ hồ chỉ bỏ khi có thêm tín hiệu: whisper kém tin (một trong hai số) hoặc đoạn lặp lại đoạn trước
  it.each([
    ['Subscribe!', { noSpeechProb: 0.8 }, true], ['Phụ đề bởi', { avgLogprob: -1.4 }, true], ['Nhớ bấm chuông nhé!', { repeated: true }, true],
    ['Hẹn gặp lại các bạn.', { noSpeechProb: 0.7, avgLogprob: -0.2 }, true],
    ['Subscribe!', { noSpeechProb: 0.1, avgLogprob: -0.3 }, false], ['Hẹn gặp lại các bạn.', { noSpeechProb: null, avgLogprob: undefined }, false],
    // Câu có chữ nội dung thì tín hiệu nào cũng không bỏ
    ['Ok, hẹn gặp lại các bạn tuần sau.', { noSpeechProb: 0.9, avgLogprob: -2, repeated: true }, false],
    ['Mình subscribe rồi.', { noSpeechProb: 0.9 }, false],
    // #286: phần còn lại của câu bịa bị cắt giữa chừng
    ['lỡ những video hấp dẫn', { noSpeechProb: 0.9 }, true], ['lỡ những video hấp dẫn', { repeated: true }, true], ['lỡ những video hấp dẫn', {}, false],
    ['Đừng bỏ lỡ hạn nộp báo cáo', { noSpeechProb: 0.9, avgLogprob: -2, repeated: true }, false],
    ['Video hấp dẫn khách hàng hơn ảnh', { noSpeechProb: 0.9, avgLogprob: -2, repeated: true }, false],
  ])('cụm mơ hồ "%s" với %o → bỏ %s', (text, sig, want) => { expect(isHallucination(text, sig)).toBe(want); });

  it('whisperLines: cụm mơ hồ bỏ theo no_speech_prob/avg_logprob hay khi lặp; câu họp thật giữ', () => {
    const seg = (start: number, text: string, extra = {}) => ({ start, text, words: text.split(/(?= )/).map(word => ({ word })), ...extra });
    expect(whisperLines({ segments: [seg(0, ' Chốt vậy nhé.'), seg(2, ' Ok, hẹn gặp lại các bạn tuần sau.', { no_speech_prob: 0.1, avg_logprob: -0.3 })] }).map(l => l[1]))
      .toEqual(['Chốt vậy nhé.', 'Ok, hẹn gặp lại các bạn tuần sau.']);
    expect(whisperLines({ segments: [seg(0, ' Mình subscribe rồi.'), seg(2, ' Subscribe!', { no_speech_prob: 0.9, avg_logprob: -0.4 })] }).map(l => l[1]))
      .toEqual(['Mình subscribe rồi.']);
    expect(whisperLines({ segments: [seg(0, ' Subscribe!'), seg(2, ' Subscribe!'), seg(4, ' Hết.')] }).map(l => l[1])).toEqual(['Subscribe!', 'Hết.']);
  });

  it('whisperLines bỏ câu bịa và phần chữ nối tiếp của nó; nhánh text (server không trả segments) cũng lọc', () => {
    const seg = (start: number, text: string) => ({ start, text, words: text.split(/(?= )/).map(word => ({ word })) });
    const data = { segments: [seg(0, ' Xin chào mọi người.'), seg(2, ' Hãy đăng ký kênh'), { start: 3, text: 'để ủng hộ.', words: [{ word: 'để' }] }, seg(4, ' [Music]'), seg(5, ' Hết.')] };
    expect(whisperLines(data).map(l => l[1])).toEqual(['Xin chào mọi người.', 'Hết.']);
    expect(whisperLines({ segments: [], text: ' Thanks for watching! ' })).toEqual([]);
    expect(whisperLines({ segments: [], text: ' Mình đăng ký tài khoản rồi. ' })).toEqual([['me', 'Mình đăng ký tài khoản rồi.', 0]]);
  });
});

describe('chọn ngôn ngữ (#63)', () => {
  it('langCode đọc mã và tên đầy đủ whisper trả', () => {
    expect([langCode('vi'), langCode('Vietnamese'), langCode('en'), langCode('english'), langCode('ja'), langCode('Japanese'), langCode('chinese'), langCode('auto'), langCode(undefined)]).toEqual(['vi', 'vi', 'en', 'en', 'ja', 'ja', '', '', '']);
  });

  it('pickLang: en chỉ thắng khi gấp đôi vi; khoá thiếu là 0; không có xác suất thì theo tên; lạ thì vi', () => {
    expect(pickLang({ language_probabilities: { vi: 0.3, en: 0.6 } })).toBe('en');
    expect(pickLang({ language_probabilities: { vi: 0.31, en: 0.6 } })).toBe('vi');
    expect(pickLang({ language_probabilities: { en: 0.9 } })).toBe('en');
    expect(pickLang({ language_probabilities: { vi: 0.2 } })).toBe('vi');
    // Tiếng Nhật (#287) cùng luật với tiếng Anh; vi, en, ja không có trong bảng xác suất thì xét tên, tên lạ thì vi
    expect(pickLang({ language_probabilities: { ja: 0.9, en: 0.04, vi: 0.005 } })).toBe('ja');
    expect(pickLang({ language_probabilities: { ja: 0.3, en: 0.35, vi: 0.1 } })).toBe('en');
    expect(pickLang({ language_probabilities: { ja: 0.59, vi: 0.3 } })).toBe('vi');
    expect(pickLang({ detected_language: 'japanese' })).toBe('ja');
    expect(pickLang({ language_probabilities: { zh: 0.9 }, detected_language: 'chinese' })).toBe('vi');
    expect(pickLang({ language_probabilities: { zh: 0.9 }, detected_language: 'english' })).toBe('en');
    expect(pickLang({ detected_language: 'english' })).toBe('en');
    expect(pickLang({ language: 'vietnamese' })).toBe('vi');
    expect(pickLang({ language_probabilities: { vi: 'x', en: NaN } })).toBe('vi');
    expect(pickLang(null)).toBe('vi');
  });

  // Cài đặt × ghi chú đã có (n.whisper) × ép ngôn ngữ (nút Chép lại bằng …)
  const NOTE = { none: undefined, lockVi: { lang: 'vi', auto: true }, lockEn: { lang: 'en', auto: true }, lockJa: { lang: 'ja', auto: true }, oldName: { lang: 'english' }, oldAuto: { lang: 'auto' }, fixedEn: { lang: 'en' } };
  it.each([
    ['vi', 'none', undefined, 'vi'], ['en', 'none', undefined, 'en'], ['vi', 'lockEn', undefined, 'vi'], ['en', 'lockVi', undefined, 'en'],
    ['auto', 'none', undefined, 'detect'], ['auto', 'lockVi', undefined, 'vi'], ['auto', 'lockEn', undefined, 'en'],
    // Ghi chú cũ: lang là tên đầy đủ hay 'auto', không có cờ auto → dò lại, không khoá theo dữ liệu cũ
    ['auto', 'oldName', undefined, 'detect'], ['auto', 'oldAuto', undefined, 'detect'], ['auto', 'fixedEn', undefined, 'detect'],
    ['ja', 'none', undefined, 'ja'], ['ja', 'lockVi', undefined, 'ja'], ['auto', 'lockJa', undefined, 'ja'], ['auto', 'lockVi', 'ja', 'ja'],
    ['auto', 'lockVi', 'en', 'en'], ['vi', 'none', 'en', 'en'], ['en', 'lockEn', 'vi', 'vi'], ['auto', 'none', 'xx', 'detect'],
  ])('cài đặt %s, ghi chú %s, ép %s → %s', (setting, note, force, want) => {
    expect(planLang(setting, NOTE[note as keyof typeof NOTE], force)).toBe(want);
  });

  it('lockedLang chỉ nhận khi có cờ auto', () => {
    expect([lockedLang({ lang: 'vi', auto: true }), lockedLang({ lang: 'vietnamese', auto: true }), lockedLang({ lang: 'en' }), lockedLang(null)]).toEqual(['vi', 'vi', '', '']);
  });

  it('firstSpeech: bỏ qua khoảng im đầu file; không có tiếng thì 0', () => {
    const quiet = 16000 * 5; const at = (i: number) => (i < quiet ? 0.0005 * Math.sin(i) : 0.2 * Math.sin(i / 3));
    const s = firstSpeech(16000 * 8, at);
    expect(s).toBeGreaterThanOrEqual(quiet - 480); expect(s).toBeLessThanOrEqual(quiet);
    expect(firstSpeech(16000, () => 0)).toBe(0);
  });

  it('inferenceFields: request dò có detect_language, không có prompt; request chép có prompt', () => {
    expect(Object.fromEntries(inferenceFields('auto', 'Tawny', true))).toEqual({ response_format: 'verbose_json', temperature: '0', no_context: 'true', suppress_nst: 'true', language: 'auto', detect_language: 'true' });
    expect(Object.fromEntries(inferenceFields('vi', 'Tawny'))).toMatchObject({ language: 'vi', prompt: 'Tawny' });
  });
});

describe('whisperTranscribe: dò rồi chép bằng một ngôn ngữ cố định', () => {
  const RATE = 16000; const LEN = RATE * 6;
  // 2 giây im rồi tiếng: đoạn dò phải bắt đầu ở giây 2
  const pcm = Float32Array.from({ length: LEN }, (_, i) => (i < 2 * RATE ? 0 : 0.3 * Math.sin(i / 5)));
  let calls: Record<string, string>[] = []; let leadBytes = 0; let detectReply: () => Response; let busyDuring: boolean[] = [];

  beforeEach(() => {
    freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; db.clear(); calls = []; busyDuring = [];
    aiCfg().stt.provider = 'local-stt';
    class AC { decodeAudioData() { return Promise.resolve({ sampleRate: RATE, numberOfChannels: 1, length: LEN, duration: 6, getChannelData: () => pcm }); } close() { return Promise.resolve(); } }
    vi.stubGlobal('AudioContext', AC);
    if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (x: string) => x });
    detectReply = () => new Response(JSON.stringify({ language: 'english', detected_language: 'english', language_probabilities: { en: 0.55, vi: 0.4 } }), { status: 200 });
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const f = init.body as FormData; const o: Record<string, string> = {}; f.forEach((v, k) => { o[k] = typeof v === 'string' ? v : `<file ${(v as File).size}>`; });
      calls.push(o); busyDuring.push(whisperBusy());
      if (o.detect_language) { leadBytes = (f.get('file') as Blob).size; return detectReply(); }
      return new Response(JSON.stringify({ language: o.language === 'en' ? 'english' : 'vietnamese', segments: [{ start: 2, end: 4, text: 'Xin chào mọi người.' }] }), { status: 200 });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  function recorded(whisper?: any) {
    const n: any = blankNote('Họp'); n.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: 6, createdAt: 0 }; n.tsource = 'whisper-pending';
    if (whisper) n.whisper = whisper; state.notes.unshift(n); db.set('a-1', new Blob(['x'])); return n;
  }

  it('auto: một request dò (đoạn từ chỗ có tiếng), en không gấp đôi vi nên chép bằng vi và khoá', async () => {
    state.settings.language = 'auto'; const n = recorded();
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls.map(c => [c.language, c.detect_language || ''])).toEqual([['auto', 'true'], ['vi', '']]);
    // Đoạn dò bắt đầu ở khung 30 ms (480 mẫu) chứa tiếng đầu tiên, tức trong vòng một khung trước giây 2
    expect(leadBytes).toBeGreaterThan(44 + (LEN - 2 * RATE) * 2); expect(leadBytes).toBeLessThanOrEqual(44 + (LEN - 2 * RATE + 480) * 2);
    expect(busyDuring).toEqual([true, true]);
    expect(n.whisper).toMatchObject({ lang: 'vi', auto: true });
  });

  it('#236 không nghe thấy lời nào: nhớ id file ghi âm và lưu; khung lời thoại báo không có lời nói, mời chép lại; có lời thì bỏ', async () => {
    // afterEach gỡ mọi stub global, kể cả localStorage giả của helpers/env: gắn lại để đọc được lần lưu
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear() });
    state.settings.language = 'vi'; const n = recorded();
    let segments: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ language: 'vietnamese', segments }), { status: 200 })));
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(n.transcript).toEqual([]); expect(n.noSpeech).toBe('a-1');
    expect(JSON.parse(mem.get('tawny-v1')!).notes.find((x: any) => x.id === n.id).noSpeech).toBe('a-1');
    const pane = transcriptPaneHtml(n);
    expect(pane).toContain('No speech found in this recording');
    expect(pane).toMatch(/<div class="listen-state" data-no-speech>[\s\S]*data-action="whisper-run"/);
    expect(pane).not.toContain('No transcript yet'); expect(pane).not.toContain('data-action="rec-start"');
    // File ghi âm đổi (ghi lại, nhập file khác): trạng thái tự hết
    n.audio.id = 'a-2'; expect(transcriptPaneHtml(n)).toContain('No transcript yet'); n.audio.id = 'a-1';
    segments = [{ start: 0, end: 2, text: 'Xin chào mọi người.' }];
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(n.transcript).toHaveLength(1); expect(n.noSpeech).toBeUndefined();
  });

  it('auto, ghi chú đã khoá: không dò lại, chép bằng ngôn ngữ đã khoá', async () => {
    state.settings.language = 'auto'; const n = recorded({ lang: 'en', auto: true });
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls.map(c => c.language)).toEqual(['en']);
    expect(n.whisper).toMatchObject({ lang: 'en', auto: true });
  });

  it('auto, nút Chép lại bằng tiếng Anh: không dò, chép bằng en và khoá en', async () => {
    state.settings.language = 'auto'; const n = recorded({ lang: 'vi', auto: true });
    await whisperTranscribe(n.id, { confirmed: true, bg: true, lang: 'en' });
    expect(calls.map(c => c.language)).toEqual(['en']);
    expect(n.whisper).toMatchObject({ lang: 'en', auto: true, chosen: true });
  });

  it('auto, request dò lỗi HTTP hay lỗi mạng: chép bằng auto như trước, không khoá', async () => {
    state.settings.language = 'auto'; const n = recorded();
    detectReply = () => new Response('bad', { status: 500 });
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls.map(c => c.language)).toEqual(['auto', 'auto']);
    expect(n.whisper.auto).toBeUndefined();
    expect(n.whisper.lang).toBe('vi');
    calls = []; detectReply = () => { throw new TypeError('Failed to fetch'); };
    const m = recorded(); await whisperTranscribe(m.id, { confirmed: true, bg: true });
    expect(calls.map(c => c.language)).toEqual(['auto', 'auto']);
  });

  it('huỷ trong lúc dò: dừng hẳn, không gửi request chép', async () => {
    state.settings.language = 'auto'; const n = recorded();
    const { proc } = await import('../../src/processing');
    detectReply = () => { proc.ctrl!.abort(); throw new DOMException('aborted', 'AbortError'); };
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls.length).toBe(1);
    expect(n.tsource).toBe('whisper-pending');
    expect(whisperBusy()).toBe(false);
  });

  describe('đổi giao diện khi ghi chú còn chờ chép (#318)', () => {
    // afterEach ở trên bỏ cả localStorage giả của env; không lưu được thì app giữ file ghi âm
    beforeEach(() => { vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear() }); });
    /** Ghi lúc cuộc họp đặt là en, rồi đổi app sang tiếng Việt */
    function waiting() {
      state.settings.language = 'en'; state.settings.languageFollowsUi = true;
      const n = recorded(); n.recLang = 'en'; state.settings.language = 'vi'; return n;
    }
    it('Chỉ giữ lời thoại: chép bằng en thì giữ file ghi âm và nói rõ; chép lại bằng vi được', async () => {
      const n = waiting();
      await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
      expect(calls.at(-1)!.language).toBe('en'); expect(n.transcript.length).toBe(1);
      expect(n.audio).toBeTruthy(); expect(db.has('a-1')).toBe(true);
      expect(toasts().some(x => x.includes('Tawny kept the recording'))).toBe(true);
      await whisperTranscribe(n.id, { confirmed: true, bg: true, lang: 'vi' });
      expect(calls.at(-1)!.language).toBe('vi');
    });
    it('ghi chú đang chờ nói sẽ chép bằng tiếng nào; bấm đổi thì gửi vi và xoá file như đã chọn', async () => {
      const n = waiting(); const box = document.createElement('div'); box.innerHTML = transcriptPaneHtml(n);
      expect(box.querySelector('[data-lang-wait]')!.textContent).toContain('Will be transcribed in English');
      onClick({ target: box.querySelector('[data-action="note-lang"]'), preventDefault() {} } as any);
      expect(n.recLang).toBe('vi'); expect(transcriptPaneHtml(n)).not.toContain('data-lang-wait');
      await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
      expect(calls.at(-1)!.language).toBe('vi'); expect(n.audio).toBeUndefined();
    });
    it('ngôn ngữ không đổi hay người dùng đã tự chọn: không có dòng này, xoá file như đã chọn', async () => {
      const n = waiting(); state.settings.languageFollowsUi = false;
      expect(transcriptPaneHtml(n)).not.toContain('data-lang-wait');
      await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
      expect(calls.at(-1)!.language).toBe('vi'); expect(n.audio).toBeUndefined();
    });
  });

  it('cài đặt vi: không dò, không có cờ auto', async () => {
    state.settings.language = 'vi'; const n = recorded();
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls.map(c => c.language)).toEqual(['vi']);
    expect(n.whisper).toMatchObject({ lang: 'vi' }); expect(n.whisper.auto).toBeUndefined();
  });
});
