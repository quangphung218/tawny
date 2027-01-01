import { finishWelcome } from '../onboard-steps';
import { expect, type BrowserContext, type Page, type Route } from '@playwright/test';

/* Môi trường dùng chung cho E2E ghi âm và tự phát hiện (docs/spec/ban-giao-dev.md mục 10.1–10.5). */
export const STORE_KEY = 'tawny-v1';
export const NOW = new Date('2026-10-02T13:45:00');
export const FAKE_MEDIA_ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
export const INTERVIEW_ID = 'n-interview-lananh';
export const INTERVIEW_TITLE = 'Frontend interview – Lena Novak';

export type Mic = { id: string; label: string };
export type OpenOpts = {
  /** 'fixed': đứng yên ở NOW (thẻ phát hiện); 'flow': bắt đầu ở NOW rồi chạy tiếp (đo micro dùng Date.now trong vòng lặp). */
  clock?: 'fixed' | 'flow';
  /** Micro cắm sẵn thêm vào danh sách của enumerateDevices */
  mics?: Mic[];
  /** Gộp sâu vào state.settings sau khi qua onboarding */
  settings?: Record<string, any>;
};

/* Micro giả lập: thêm/bớt thiết bị trong enumerateDevices, phát devicechange; rút micro thì phát ended trên track đang thu.
   getUserMedia với deviceId của micro giả lập thì dùng micro giả của Chromium. */
async function installFakes(ctx: BrowserContext, mics: Mic[]) {
  await ctx.addInitScript((initial: Mic[]) => {
    const w = window as any;
    // SpeechRecognition.available({ processLocally }) làm renderer Chromium headless crash (xem parity.spec.ts).
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) {
      if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
    }
    const md = navigator.mediaDevices; if (!md) return;
    const enumOrig = md.enumerateDevices.bind(md); const gumOrig = md.getUserMedia.bind(md);
    w.__mics = [...initial]; w.__streams = []; w.__gum = { calls: 0, deny: false };
    md.enumerateDevices = async () => [...(await enumOrig()), ...w.__mics.map((m: Mic) => ({ deviceId: m.id, groupId: 'g-' + m.id, kind: 'audioinput', label: m.label, toJSON() { return this; } }))];
    md.getUserMedia = async (c: MediaStreamConstraints) => {
      w.__gum.calls++;
      if (w.__gum.deny) throw new DOMException('Permission denied', 'NotAllowedError');
      const a: any = c && typeof c.audio === 'object' ? { ...c.audio } : null;
      const want = a && a.deviceId && (a.deviceId.exact || a.deviceId);
      if (want && w.__mics.some((m: Mic) => m.id === want)) delete a.deviceId;
      const s = await gumOrig(a ? { ...c, audio: a } : c); w.__streams.push(s); return s;
    };
    w.__plug = (m: Mic) => { w.__mics.push(m); md.dispatchEvent(new Event('devicechange')); };
    w.__unplug = (id: string) => {
      w.__mics = w.__mics.filter((m: Mic) => m.id !== id);
      w.__streams.flatMap((s: MediaStream) => s.getAudioTracks()).filter((t: MediaStreamTrack) => t.readyState === 'live').forEach((t: MediaStreamTrack) => t.dispatchEvent(new Event('ended')));
      md.dispatchEvent(new Event('devicechange'));
    };
  }, mics);
}

/** Đóng băng giờ, đặt lại dữ liệu, qua onboarding bằng giao diện, rồi áp cài đặt riêng của ca kiểm thử. */
export async function openApp(page: Page, opts: OpenOpts = {}) {
  const ctx = page.context();
  if (opts.clock === 'flow') await ctx.clock.install({ time: NOW }); else await ctx.clock.setFixedTime(NOW);
  await installFakes(ctx, opts.mics || []);
  await page.goto('/#/home');
  await page.evaluate(() => new Promise<void>(res => { localStorage.clear(); const r = indexedDB.deleteDatabase('tawny-audio'); r.onsuccess = r.onerror = r.onblocked = () => res(); }));
  await page.reload();

  // Onboarding (#190): màn chào, gõ tên rồi Bắt đầu dùng Tawny
  await finishWelcome(page, 'Alex Morgan');
  await expect(page.locator('#view h1').first()).toBeVisible();

  await page.evaluate(({ k, patch }) => {
    const merge = (dst: Record<string, any>, src: Record<string, any>) => {
      for (const key of Object.keys(src)) {
        const v = src[key];
        if (v && typeof v === 'object' && !Array.isArray(v)) { if (!dst[key] || typeof dst[key] !== 'object') dst[key] = {}; merge(dst[key], v); } else dst[key] = v;
      }
    };
    const s = JSON.parse(localStorage.getItem(k) as string);
    merge(s.settings, patch);
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, patch: opts.settings || {} });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
}

/* Meetings in your calendar của chính người dùng (id không thuộc makeNotes). Sau onboarding, lịch mô phỏng tắt và
   ghi chú mẫu không bật thẻ Sắp họp (OB-07), nên ca thẻ phát hiện bật Google Calendar và nạp ghi chú này lúc 14:00. */
export const CAL_ID = 'n-cal-review-thiet-ke';
export const CAL_TITLE = 'Review thiết kế màn chia sẻ';
export const CAL_ON = { calendars: { google: true } };
export async function seedCalendarMeeting(page: Page) {
  const note = { id: CAL_ID, title: CAL_TITLE, date: '2026-10-02', start: '14:00', end: '14:30', calendar: true, attendees: ['me', 'thu'], folder: 'san-pham', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null };
  await page.addInitScript(({ k, note }) => {
    const raw = localStorage.getItem(k); if (!raw) return;
    // Bản desktop giữ ghi chú trong userData/notes/ (#160): thêm qua cầu nối
    const nb = (window as any).tawny?.notes;
    if (nb) {
      const cur = nb.load(); if (cur.kind !== 'ok' || cur.notes.some((x: any) => x.id === note.id)) return;
      const { transcript, ...meta } = note;
      nb.writeSync({ put: [{ id: note.id, meta, transcript }], del: [], order: [note.id, ...cur.notes.map((x: any) => x.id)] });
      return;
    }
    const s = JSON.parse(raw);
    if (!s.notes.some((x: any) => x.id === note.id)) { s.notes.unshift(note); localStorage.setItem(k, JSON.stringify(s)); }
  }, { k: STORE_KEY, note });
  await page.reload();
  await expect(page.locator('#view h1').first()).toBeVisible();
}

/** Mặc định cho các ca ghi âm: không hỏi gửi âm thanh lên Google, lời thoại mẫu chạy trong lúc ghi. */
export const BASE_SETTINGS = { privacy: { cloudSpeech: 'never' } };

/* Từ P5 app không có model tóm tắt mặc định: chưa Kết nối và chọn model thì Tóm tắt, Hỏi đáp chỉ mở hộp
   "No summary model selected". Ca cần tóm tắt hoặc hỏi đáp gộp LLM_READY vào settings: trạng thái sau khi người dùng
   Kết nối Ollama (server giả bằng page.route: mockOllama ở đây, fakeServers ở ai/helpers.ts) rồi Lưu model đầu.
   Không gọi mạng hay model thật. */
export const OLLAMA_URL = 'http://localhost:11434';
export const OLLAMA_MODELS = ['qwen2.5:7b', 'llama3.1:8b', 'gemma2:9b'];
const OLLAMA_CONNECTED = { ok: true, models: OLLAMA_MODELS, at: 0 };
export const LLM_READY = {
  ai: {
    llm: { provider: 'ollama', model: OLLAMA_MODELS[0], endpoint: OLLAMA_URL },
    profiles: { ollama: { model: OLLAMA_MODELS[0] } },
    pstatus: { ollama: OLLAMA_CONNECTED },
    status: { llm: OLLAMA_CONNECTED },
  },
};
/** Gộp LLM_READY vào dữ liệu đã lưu, cho spec tự dựng dữ liệu bằng localStorage thay vì openApp. Tải lại trang sau đó. */
export async function pickFakeModel(page: Page) {
  await page.evaluate(({ k, ready }) => {
    const s = JSON.parse(localStorage.getItem(k) as string);
    const a = s.settings.ai || (s.settings.ai = {});
    for (const key of Object.keys(ready)) a[key] = { ...(a[key] || {}), ...ready[key] };
    localStorage.setItem(k, JSON.stringify(s));
  }, { k: STORE_KEY, ready: LLM_READY.ai as Record<string, any> });
}

export function settingsOf(page: Page) {
  return page.evaluate(k => JSON.parse(localStorage.getItem(k) as string).settings, STORE_KEY);
}
/** Ghi chú đã lưu. Bản desktop giữ ghi chú trong userData/notes/ (#160): đọc qua cầu nối, lời thoại
    là chữ JSON của file nên phải parse (#290); bản web: trong tawny-v1 */
export function noteOf(page: Page, id: string) {
  return page.evaluate(({ k, id }) => {
    const nb = (window as any).tawny?.notes;
    const notes = nb ? nb.load().notes : JSON.parse(localStorage.getItem(k) as string).notes;
    const n = notes.find((x: any) => x.id === id);
    return nb && n ? { ...n, transcript: JSON.parse(n.transcript) } : n;
  }, { k: STORE_KEY, id });
}
export function currentNoteId(page: Page) {
  return page.evaluate(() => location.hash.replace(/^#\/note\//, '').split('?')[0]);
}

/** Bản ghi dở trong IndexedDB (recording/capture.ts guardsOn): số mẩu pending-<i>, tổng số byte, và secs của pending-meta */
const PENDING_AUDIO_JS = `new Promise((res, rej) => {
  const r = indexedDB.open('tawny-audio', 1); r.onerror = () => rej(r.error);
  r.onupgradeneeded = () => r.result.createObjectStore('clips');
  r.onsuccess = () => { const st = r.result.transaction('clips').objectStore('clips'); const range = IDBKeyRange.bound('pending-0', 'pending-9\\uffff'); const parts = st.getAll(range); const meta = st.get('pending-meta');
    st.transaction.oncomplete = () => { r.result.close(); res({ parts: parts.result.length, bytes: parts.result.reduce((k, b) => k + b.size, 0), secs: meta.result ? meta.result.secs : [] }); }; };
})`;
export function pendingAudio(page: Page): Promise<{ parts: number; bytes: number; secs: number[] }> { return page.evaluate(PENDING_AUDIO_JS); }

/** Đang ở hộp Check before recording: tích ô đã báo, bấm Bắt đầu ghi */
export async function passPrecheck(page: Page) {
  await expect(page.locator('.modal #modal-title')).toHaveText('Check before recording');
  // Bấm vào nhãn như người dùng: ô tích thật là input ẩn, check({ force }) hụt khi hộp đang chạy hiệu ứng mở
  await page.locator('#pc-consent-field label.check').click();
  await expect(page.locator('#pc-consent')).toBeChecked();
  await page.locator('[data-action="pc-start"]').click();
}
/** Chờ hết đếm ngược, đang ghi trong trình soạn */
export async function waitRecording(page: Page) {
  await expect(page.locator('[data-action="rec-stop"]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.countdown')).toHaveCount(0);
}
/** Trang chủ › Ghi âm ngay, qua hộp kiểm tra (lần đầu), chờ bắt đầu ghi. Trả về id ghi chú mới. */
export async function recordFromHome(page: Page, { precheck = true, started = waitRecording } = {}) {
  if (started === skipToRecording) await watchFile(page);
  await page.locator('[data-action="new-rec"]').first().click();
  await expect(page).toHaveURL(/#\/note\/n-/);
  if (precheck) await passPrecheck(page);
  await started(page);
  return currentNoteId(page);
}
/** Gọi trước khi bắt đầu ghi, nếu sau đó tua đồng hồ của trang: file ghi là âm thanh thật, tua không làm nó dài ra. Một MediaRecorder thứ hai nghe cùng luồng;
    nó có dữ liệu thì bản ghi của app cũng có, dừng lúc này không ra file rỗng. skipToRecording chờ tới lúc đó. */
export const watchFile = (page: Page) => page.evaluate(() => {
  const w = window as any; if (w.__file) return; w.__file = { ready: true }; const start = MediaRecorder.prototype.start;
  MediaRecorder.prototype.start = function (ms?: number) {
    start.call(this, ms); w.__file.ready = false; const probe = new MediaRecorder(this.stream, { mimeType: this.mimeType });
    probe.ondataavailable = e => { if (e.data.size && !w.__file.ready) { w.__file.ready = true; probe.stop(); } }; start.call(probe, 50);
  };
});
/** Ca dùng clock 'flow': tua đồng hồ của trang qua lúc app đo mức micro và đếm ngược, tới khi đang ghi */
export async function skipToRecording(page: Page) {
  const stop = page.locator('[data-action="rec-stop"]').first();
  await expect(async () => { if (!(await stop.isVisible())) await page.clock.runFor(300); expect(await stop.isVisible()).toBe(true); }).toPass({ intervals: [20], timeout: 15_000 });
  await expect(page.locator('.countdown')).toHaveCount(0); await page.waitForFunction(() => (window as any).__file?.ready ?? true);
}
/** Chờ đồng hồ ghi tới ít nhất `sec` giây */
export async function recordFor(page: Page, sec: number) {
  await expect.poll(async () => {
    const t = (await page.locator('[data-rec-timer]').first().textContent()) || '00:00';
    const [m, s] = t.split(':').map(Number); return m * 60 + s;
  }, { timeout: (sec + 10) * 1000 }).toBeGreaterThanOrEqual(sec);
}

/** Theo dõi độ cao các vạch của thanh mức âm `sel` cho tới khi thấy đỉnh của tiếng bíp (micro giả của Chromium).
    Không lấy mẫu trong một cửa sổ cố định (#103): runner tải cao làm rAF chậm, 2 giây có khi không trúng tiếng bíp nào.
    Observer gắn ở document.body (subtree + attributes) nên vẫn đọc khi render() thay node của thanh mức âm. */
export async function meterPeak(page: Page, sel: string, timeout = 15_000) {
  await page.evaluate(s => {
    const w = window as any; w.__meter = { max: 0, seen: new Set<string>() };
    const read = () => document.querySelectorAll(`${s} i`).forEach(i => { const m = /scaleY\(([\d.]+)\)/.exec((i as HTMLElement).style.transform); if (m) { w.__meter.max = Math.max(w.__meter.max, +m[1]); w.__meter.seen.add((+m[1]).toFixed(2)); } });
    read(); new MutationObserver(read).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  }, sel);
  const peak = () => page.evaluate(() => { const m = (window as any).__meter; return { max: m.max as number, distinct: m.seen.size as number }; });
  await expect.poll(async () => (await peak()).max, { timeout }).toBeGreaterThan(0.3);
  await expect.poll(async () => (await peak()).distinct, { timeout }).toBeGreaterThan(2);
}

/** Trong trang: ghi lúc banner "im lặng tuyệt đối" vào DOM (__warnAt) và lúc cuối cùng micro còn gửi mẫu khác 0 (__lastSound),
    đo bằng analyser riêng 10 ms một lần trên luồng micro đang ghi */
export async function watchSilence(page: Page) {
  await page.evaluate(() => {
    const w = window as any; w.__warnAt = 0; w.__lastSound = 0;
    new MutationObserver(() => { if (!w.__warnAt && document.querySelector('[data-mic-warn="zero"]')) w.__warnAt = performance.now(); }).observe(document.body, { subtree: true, childList: true });
    const s = w.__streams[w.__streams.length - 1] as MediaStream; const ctx = new AudioContext(); void ctx.resume(); const an = ctx.createAnalyser(); an.fftSize = 1024;
    ctx.createMediaStreamSource(s).connect(an); const buf = new Float32Array(an.fftSize);
    setInterval(() => { an.getFloatTimeDomainData(buf); if (buf.some(v => v !== 0)) w.__lastSound = performance.now(); }, 10);
  });
  // Analyser đo đã nghe thấy tiếng bíp: từ đây mới tắt track
  await expect.poll(() => page.evaluate(() => (window as any).__lastSound)).toBeGreaterThan(0);
}

/** Ghi lại mọi hộp thoại mở ra từ giờ (window.__modals) */
export async function watchModals(page: Page) {
  await page.evaluate(() => {
    const w = window as any; w.__modals = [];
    new MutationObserver(() => { const t = document.querySelector('#modal-root #modal-title'); if (t && w.__modals[w.__modals.length - 1] !== t.textContent) w.__modals.push(t.textContent); })
      .observe(document.getElementById('modal-root') as HTMLElement, { childList: true, subtree: true });
  });
}
/** Ghi lại các giai đoạn hiện trên thanh dưới khi xử lý sau ghi (window.__stages) */
/** Mục trong menu ⋯ của ghi chú đang mở: các nút của trình phát cũ nằm ở đây (#351) */
export async function moreItem(page: Page, sel: string) { await page.locator('.toolbar [data-action="open-note-menu"]').click(); return page.locator(`.menu:not(.is-leaving) ${sel}`); }
/** Ghi các bước hiện ra: thanh dưới, rồi trạng thái viết biên bản trong tờ của ghi chú đang mở (#351) */
export async function watchProcBar(page: Page) {
  await page.evaluate(() => {
    const w = window as any; w.__stages = [];
    new MutationObserver(() => { const t = document.querySelector('#recbar-root .recbar.is-proc .rb-title strong, #sum-state[data-state="busy"] h2'); const st = t && (t.textContent || '').split(' · ')[0]; if (st && w.__stages[w.__stages.length - 1] !== st) w.__stages.push(st); })
      .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-state'] });
  });
}

/* ---------- Server chạy trên máy giả lập ---------- */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
/** Server giả trả lời sau chừng này ms, hoặc khi test bảo (gate) */
export type Wait = number | Promise<void>;
export const pause = (wait: Wait) => (typeof wait === 'number' ? new Promise<void>(r => setTimeout(r, wait)) : wait);
/** Cửa của server giả: request chờ ở `shut` tới khi test gọi open() */
export function gate() { let open!: () => void; const shut = new Promise<void>(r => { open = r; }); return { shut, open }; }
async function preflight(route: Route) { if (route.request().method() !== 'OPTIONS') return false; await route.fulfill({ status: 204, headers: CORS }); return true; }

export const WHISPER_SEGMENTS = [
  { start: 0, end: 2, text: 'Xin chào mọi người, mình bắt đầu nhé.' },
  { start: 2, end: 4, text: 'Hôm nay mình chốt phương án hai.' },
];
/** whisper.cpp: POST /inference trả verbose_json sau `delay` ms, có language_probabilities như server thật (#363). Trả mảng để đếm số lần gọi. replies: câu trả lời riêng của từng lần gọi */
export async function mockWhisper(page: Page, delay: Wait = 1500, replies: (typeof WHISPER_SEGMENTS)[] = []) {
  const calls: string[] = [];
  await page.route('http://127.0.0.1:17821/**', async route => {
    if (await preflight(route)) return;
    const segments = replies[calls.push(new URL(route.request().url()).pathname) - 1] || WHISPER_SEGMENTS;
    await pause(delay);
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ language: 'vi', language_probabilities: { vi: 0.95 }, text: segments.map(s => s.text).join(' '), segments }) });
  });
  return calls;
}
export const SUMMARY = { tong_quan: 'Nhóm chốt phương án hai.', diem_chinh: ['[00:02] Chốt phương án hai'], quyet_dinh: ['Dùng phương án hai'], viec_can_lam: [{ viec: 'Gửi kế hoạch chi tiết', nguoi: '', han: 'thứ Tư' }], cau_hoi: [] };
/** Ollama: POST /api/chat trả stream NDJSON chứa JSON tóm tắt sau `delay` ms */
export async function mockOllama(page: Page, delay: Wait = 1500) {
  const calls: string[] = [];
  await page.route(OLLAMA_URL + '/**', async route => {
    if (await preflight(route)) return;
    const path = new URL(route.request().url()).pathname;
    // Bước AI của onboarding (#65) tự dò danh sách model: trả ngay, không tính là lần gọi tóm tắt
    if (path === '/api/tags') return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ models: OLLAMA_MODELS.map(name => ({ name })) }) });
    calls.push(path);
    await pause(delay);
    const body = JSON.stringify({ model: 'qwen2.5:7b', message: { role: 'assistant', content: JSON.stringify(SUMMARY) }, done: false }) + '\n' + JSON.stringify({ model: 'qwen2.5:7b', message: { role: 'assistant', content: '' }, done: true }) + '\n';
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/x-ndjson', body });
  });
  return calls;
}
/** Thanh ghi âm (#187): Chụp và Quay màn hình nằm trong menu "+"; mở menu rồi bấm mục */
export async function captureFromMenu(page: Page, action: 'media-shot' | 'media-clip' | 'media-auto') {
  await page.locator('#view [data-action="rec-capture-menu"]').click();
  await page.locator(`.menu[role="menu"] [data-action="${action}"]`).click();
}
