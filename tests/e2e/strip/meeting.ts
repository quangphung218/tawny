import type { Page } from '@playwright/test';

/* Ghi chú mẫu của dải cuộc họp (#351), dùng chung cho các spec trong thư mục này: cuộc họp 45 phút, bốn người, ba quyết định, bốn việc.
   Lời thoại dựng từ bảng đoạn SPANS nên chương và cờ biết trước. Tên người và nội dung là dữ liệu giả của ảnh trong issue. */
const STORE_KEY = 'tawny-v1';
export const ID = 'n-strip';
export const HASH = `#/note/${ID}`;

type Line = [who: string, text: string, from?: number, to?: number];
const TALK = 'VinaTech đồng ý lịch phát hành bản này và sẽ nhận dùng thử với một phòng ban trong tháng tới nhé'.split(' ');
const words = (n: number, k: number) => Array.from({ length: n }, (_, i) => TALK[(i + k) % TALK.length]).join(' ') + '.';
/** [từ giây, tới giây, người nói]: nhiều người là trao đổi, xen nhau. Khoảng không có trong bảng là nghỉ */
const SPANS: [number, number, string[]][] = [
  [40, 160, ['me', 'spk2', 'spk3']], [160, 700, ['spk3']], [700, 810, ['me', 'spk2']], [810, 1330, ['spk2']], [1440, 1600, ['spk4', 'spk2', 'me']],
  [1600, 1830, ['spk4']], [1990, 2370, ['spk3', 'spk4', 'me', 'spk2']], [2370, 2500, ['spk2']], [2500, 2690, ['me']],
];
/** Câu gốc của ba quyết định (#394), đúng giờ của cờ */
const REAL: Line[] = [['me', 'Mình chốt phát hành bản 2.0 vào thứ Sáu 25 tháng 12 nhé.', 755, 762], ['spk2', 'Bản này cần PDF trước, Slack để tháng 1 cũng được.', 1450, 1457], ['spk4', 'VinaTech dùng thử với 20 người trước.', 2300, 2307]];
export function transcript(scale = 1): Line[] {
  const out: Line[] = [['me', 'Anh Dũng nghe rõ không ạ?', 1, 3], ['spk2', 'Rõ em nhé.', 4, 6], ['me', 'Hôm nay mình chốt phạm vi bản 2.0 và lịch dùng thử nhé.', 7, 13],
    ['spk2', 'Bên anh quan tâm nhất là xuất biên bản để gửi cho ban giám đốc.', 14, 20], ['me', 'Em có ghi âm để làm biên bản, mọi người đồng ý nhé?', 21, 25], ['spk2', 'Ừ, đồng ý.', 26, 28], ['spk3', 'Vâng, em chia sẻ màn hình luôn ạ.', 29, 34]];
  for (const [a, b, who] of SPANS) {
    const one = who.length === 1; const step = one ? 11 : 9;
    for (let t = a, k = 0; t < b; t += step, k++) {
      const real = REAL.find(r => t <= r[2]! && t + step > r[2]!);
      if (real) out.push([...real]); else out.push([who[k % who.length]!, words(one ? 26 + (k * 7) % 9 : 4 + (k * 5) % 7, k), t, t + step - 1]);
    }
  }
  return scale === 1 ? out : out.map(([w, x, f, e]) => [w, x, Math.round(f! * scale), Math.round(e! * scale)]);
}
/** Câu gốc đã lưu của từng quyết định: dòng đang nói ở giây đó; null là không có câu gốc */
export const sourcesAt = (times: (number | null)[], lines: Line[] = transcript()) => times.map(t => { if (t === null) return { q: null }; const l = lines.filter(x => x[2]! <= t).at(-1)!; return { q: { t: l[2]!, to: l[2]!, end: l[3]!, who: l[0], c: 0 } }; });
/** Chọn tab của ghi chú đã có biên bản, ở hàng tab đang hiện (cạnh tên, hay dưới dải khi cửa sổ hẹp) */
export const tab = (page: Page, v: 'enhanced' | 'side' | 'mine') => page.locator(`:is(.mt-tabs, .pane-switch) [data-value="${v}"]:visible`).click();
export const DECISIONS = ['Phát hành bản 2.0 vào thứ Sáu, 25/12', 'Bản này có xuất PDF, Slack để tháng 1', 'VinaTech dùng thử với 20 người trước'];
export const DURATION = 2702;

/** Ghi chú đầy đủ; sửa bằng `over` */
export function meeting(over: Record<string, any> = {}): Record<string, any> {
  return {
    id: ID, title: 'Sprint review với VinaTech', date: '2026-12-24', start: '15:00', end: '15:45', calendar: false, attendees: ['me', 'spk2', 'spk3', 'spk4'],
    folder: '', tags: ['vinatech'], template: 'general', raw: 'Chốt phạm vi bản 2.0\n- Xuất file: xong, chờ kiểm thử\n- Hỏi về ngày phát hành', duration: 45, tsource: 'whisper-local', whisper: { lang: 'vi', model: 'base' },
    transcript: transcript(), audio: { id: 'a-strip', duration: DURATION, size: 21_000_000, mime: 'audio/wav', at: 1 },
    speakers: { spk2: 'Trần Quốc Dũng', spk3: 'Minh Thu', spk4: 'Việt Hùng' }, marks: [{ t: 690 }, { t: 2070, label: 'Ngân sách' }],
    enhanced: {
      summary: 'VinaTech đồng ý lịch phát hành bản 2.0 và nhận dùng thử với một phòng ban. Xuất PDF là phần khách cần nhất, vì biên bản phải gửi cho ban giám đốc trong ngày.',
      points: ['Phần xuất file đã xong, còn hai ngày kiểm thử', 'VinaTech có khoảng 30 cuộc họp cần biên bản mỗi tuần', 'Bản in đen trắng phải rõ, vì có buổi phải ký giấy', 'Lỗi hai người trùng tên sẽ sửa trước khi phát hành'],
      decisions: [...DECISIONS],
      actions: [{ text: 'Gửi danh sách lỗi còn mở', owner: 'spk3', due: '2026-12-24', done: false }, { text: 'Chuẩn bị tài khoản dùng thử cho 20 người', owner: 'spk4', due: '2026-12-28', done: false },
        { text: 'Gửi báo giá gói nhóm', owner: 'me', due: '2026-12-29', done: false }, { text: 'Chọn người đầu mối phía VinaTech', owner: 'spk2', done: false }],
      questions: ['VinaTech có cần bản tiếng Nhật trong quý 1 không?'],
      times: { decisions: [755, 1450, 2300], points: [200, 850, null, null], actions: [2400, 2410, 2420, 2430], questions: [null] },
    },
    ...over,
  };
}

/* ---------- Câu gốc của quyết định (#394): cuộc họp 6 phút 45, ba người, mỗi quyết định có câu thật trong lời thoại ----------
   Tên người và nội dung là dữ liệu giả của ảnh trong issue. Câu ở 02:54 bắt đầu ở giây 174,7: dòng trước đó là của người khác. */
export const BOOKING: Line[] = [
  ['me', 'Chào mọi người, hôm nay mình xem ba phần: màn đặt bàn, ngày ra mắt và quảng cáo.', 2, 9], ['spk3', 'Em chia sẻ màn hình nhé.', 11, 14],
  ['spk3', 'Phương án một là lịch cả tháng, phương án hai chỉ có 7 ngày tới.', 24, 33], ['spk2', 'I like option two, it is simpler for the shop owners.', 35, 41],
  ['me', 'Khách lớn tuổi hay gọi điện, nên cần thêm số của cửa hàng.', 45, 52], ['spk3', 'Vâng, em thêm được.', 54, 57],
  ['me', 'Mình chốt phương án hai nhé, lịch 7 ngày tới, thêm dòng gọi điện cho cửa hàng.', 67.2, 74.5], ['spk2', 'Great.', 76, 77],
  ['spk2', 'The payment bug took two days, some customers were charged twice.', 88, 96], ['me', 'Lỗi đó phải thử lại với mạng chậm trước khi ra mắt.', 99, 106],
  ['spk3', 'Tết năm nay rơi vào giữa tháng, cửa hàng nào cũng bận.', 129, 137], ['spk2', 'So we should not launch before the holiday.', 160, 171.5],
  ['me', 'Vậy mình chốt ra mắt ngày 20-14 tháng 2, không ra mắt trước Tết nữa.', 174.7, 182.4], ['spk3', 'Vâng ạ.', 184, 185],
  ['spk3', 'Quảng cáo thì em có bốn ý tưởng.', 240, 246], ['me', 'Vậy lần này mình thử nhỏ trước, chạy hai mẫu quảng cáo trong một tuần, mỗi mẫu 5 triệu.', 298, 306.5],
  ['spk2', '10 million for the test, and we keep the rest until we see the result.', 309, 316], ['me', 'Mình chốt chạy thử hai mẫu quảng cáo, tổng cộng 10 triệu, phần còn lại giữ lại.', 331, 339.5],
  ['spk3', 'Em gửi hai mẫu vào thứ Tư.', 342, 346], ['me', 'Cảm ơn mọi người.', 398, 401],
];
export const BOOKED = ['Màn đặt bàn dùng phương án hai: lịch 7 ngày tới, thêm dòng gọi điện', 'Ra mắt ngày 24/02, sau Tết một tuần', 'Chạy thử hai mẫu quảng cáo, tổng cộng 10 triệu đồng'];
export function booking(over: Record<string, any> = {}): Record<string, any> {
  return {
    id: ID, title: 'Họp dự án app Đặt Bàn', date: '2026-12-30', start: '09:17', end: '09:24', calendar: false, attendees: ['me', 'spk2', 'spk3'], folder: '', tags: [], template: 'general', raw: '', duration: 7,
    tsource: 'whisper-local', whisper: { lang: 'vi', model: 'base' }, transcript: BOOKING.map(l => [...l]), audio: { id: 'a-booking', duration: 405, size: 3_200_000, mime: 'audio/wav', at: 1 }, speakers: { spk2: 'Daniel Reed', spk3: 'Sarah Lin' }, marks: [],
    enhanced: {
      summary: 'Cả nhóm chọn màn đặt bàn 7 ngày, dời ngày ra mắt qua Tết và chạy thử quảng cáo ở mức nhỏ.', points: [], decisions: [...BOOKED],
      actions: [{ text: 'Hoàn thành thiết kế màn đặt bàn', owner: 'spk3', due: '2027-01-06', done: false }, { text: 'Chuẩn bị hai mẫu quảng cáo', owner: 'spk3', due: '2027-01-10', done: false }, { text: 'Sửa lỗi trừ tiền hai lần, thử 300 lần khi mạng chậm', owner: 'spk2', due: '2027-01-08', done: false }, { text: 'Viết thư cho các chủ cửa hàng', owner: 'me', due: '2026-12-31', done: false }, { text: 'Hỏi chị Hương về hợp đồng', owner: 'me', due: '2026-12-31', done: false }],
      questions: ['Có cần tổng đài cho khách lớn tuổi không?'], times: { decisions: [67, 174, 331], points: [], actions: [null, null, null, null, null], questions: [null] }, by: { provider: 'ollama', model: 'qwen3:8b', at: 1 },
    },
    ...over,
  };
}
/** Cùng cuộc họp, tóm tắt nhanh khi chưa chọn AI (ai/local-summary.ts): các câu chép nguyên */
export const quickBooking = (over: Record<string, any> = {}) => booking({ enhanced: {
  summary: BOOKING[0]![1], points: [], decisions: [BOOKING[6]![1], BOOKING[12]![1], BOOKING[17]![1]], actions: [{ text: BOOKING[18]![1], owner: 'spk3', done: false }], questions: [],
  times: { decisions: [67.2, 174.7, 331], points: [], actions: [342], questions: [] }, by: { provider: 'local', model: '', at: 1 } }, ...over });

/** Cùng cuộc họp, tám quyết định; quyết định 6 không có câu gốc trong lời thoại */
const EIGHT: [string, number | null][] = [[BOOKED[0]!, 67], ['Thử lại lỗi trừ tiền với mạng chậm trước khi ra mắt', 99], ['Không ra mắt trước kỳ nghỉ, cửa hàng nào cũng bận dịp Tết', 129], [BOOKED[1]!, 174], ['Có bốn ý tưởng quảng cáo', 240], ['Giảm cỡ ảnh cho máy cũ', 200], ['Chạy hai mẫu quảng cáo trong một tuần, mỗi mẫu 5 triệu', 298], [BOOKED[2]!, 331]];
export const eightBooking = (over: Record<string, any> = {}) => booking({ enhanced: { ...booking().enhanced, decisions: EIGHT.map(d => d[0]), times: { decisions: EIGHT.map(d => d[1]) } }, ...over });
/** Cùng cuộc họp, chưa chốt điều gì */
export const openBooking = (over: Record<string, any> = {}) => booking({ enhanced: { ...booking().enhanced, summary: 'Nhóm trao đổi về màn đặt bàn, ngày ra mắt và cách chạy thử quảng cáo. Chưa chốt điều gì. Sarah gửi thêm số liệu trước buổi sau.', decisions: [], questions: [], times: null }, ...over });

export interface OpenOptions { lang?: 'vi' | 'en'; theme?: 'light' | 'dark'; motion?: 'reduce' | 'no-preference'; hash?: string; settings?: Record<string, any>;
  /** Kho IndexedDB có file ghi âm thật (im lặng) dài bằng audio.duration; false: ghi chú trỏ tới file không còn */ sound?: boolean; notes?: Record<string, any>[]; folders?: any[] }

/** Mở app thẳng vào ghi chú: kho đã qua onboarding, chỉ có các ghi chú được đưa vào */
export async function openNote(page: Page, note: Record<string, any> = meeting(), o: OpenOptions = {}) {
  await page.emulateMedia({ colorScheme: o.theme || 'light', reducedMotion: o.motion || 'reduce' });
  await page.addInitScript(() => {
    const w = window as any;
    for (const C of [w.SpeechRecognition, w.webkitSpeechRecognition]) if (C) Object.defineProperty(C, 'available', { value: undefined, configurable: true });
  });
  await page.goto('/#/home'); await page.waitForFunction(k => !!localStorage.getItem(k), STORE_KEY);
  await page.evaluate(async ([k, notes, lang, settings, sound, folders]) => {
    const s = JSON.parse(localStorage.getItem(k as string)!); Object.assign(s.settings, { onboarded: true, uiLang: lang, ...(settings as any), ai: { ...s.settings.ai, ...(settings as any).ai } }); s.notes = notes; if (folders) s.folders = folders;
    localStorage.setItem(k as string, JSON.stringify(s));
    const open = (name: string, store: string, opt?: IDBObjectStoreParameters) => new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore(store, opt); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const put = (db: IDBDatabase, store: string, v: any, key?: string) => new Promise<void>((res, rej) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(v, key); t.oncomplete = () => { db.close(); res(); }; t.onerror = () => rej(t.error); });
    for (const n of notes as any[]) {
      if (n.audio && sound) { // WAV im lặng: 8 bit, một kênh, 3 kHz (mức thấp nhất Chromium nhận)
        const len = Math.round(n.audio.duration * 3000); const b = new Uint8Array(44 + len).fill(128); const d = new DataView(b.buffer); const str = (at: number, x: string) => [...x].forEach((c, i) => d.setUint8(at + i, c.charCodeAt(0)));
        str(0, 'RIFF'); d.setUint32(4, 36 + len, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 3000, true); d.setUint32(28, 3000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); str(36, 'data'); d.setUint32(40, len, true);
        await put(await open('tawny-audio', 'clips'), 'clips', new Blob([b], { type: 'audio/wav' }), n.audio.id);
      }
      for (const [i, x] of ((n.shots || []) as any[]).entries()) {
        const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 320, 200); g.fillStyle = ['#2F62A3', '#B94F18', '#00795D'][i % 3]!; g.fillRect(40, 60, 120, 100); g.fillRect(190, 30, 60, 130);
        const blob: Blob = await new Promise(r => c.toBlob(v => r(v!), 'image/png')); await put(await open('tawny-media', 'items', { keyPath: 'id' }), 'items', { id: x.id, noteId: n.id, mime: 'image/png', size: blob.size, createdAt: 1, caption: '', t: x.t, blob });
      }
    }
  }, [STORE_KEY, o.notes || [note], o.lang || 'vi', o.settings || {}, o.sound !== false, o.folders || null] as const);
  await reopen(page, o.hash || HASH);
  // Khung hình đầu còn thanh bên đầy đủ; nó thu lại thành thanh biểu tượng thì dải rộng ra, được dựng lại và thay mọi nút. fonts.ready có thể xong
  // trước lúc đó: chờ tới khi dải đứng yên ba khung hình, rồi test mới đo và bấm
  await page.evaluate(async () => {
    await document.fonts.ready; let was = '';
    for (let same = 0; same < 3;) { await new Promise(r => requestAnimationFrame(r)); const b = document.querySelector('#strip')?.getBoundingClientRect(); const now = [b?.left, b?.width].join(); same = now === was ? same + 1 : 0; was = now; }
  });
}
/** Mở lại app ở màn `hash` với dữ liệu vừa ghi vào localStorage. Không đổi hash trong app đang mở: nó còn giữ dữ liệu cũ, không thấy ghi chú mới
    và tự chuyển sang màn khác trước khi kịp tải lại */
export async function reopen(page: Page, hash: string) {
  await page.evaluate(h => history.replaceState(null, '', '/' + h), hash); await page.reload(); await page.locator('#view .screen').first().waitFor();
}
/** File ghi âm đã nạp, bấm phát là chạy */
export const soundReady = (page: Page) => page.waitForFunction(() => (document.querySelector('#note-audio') as HTMLAudioElement | null)?.readyState! >= 1);
/** Con trỏ về cuối ô đang có focus (phím End không dời con trỏ trên macOS) */
export const caretEnd = (page: Page) => page.evaluate(() => { const s = getSelection()!; s.selectAllChildren(document.activeElement!); s.collapseToEnd(); });
export const stored = (page: Page, id = ID) => page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k!)!).notes.find((n: any) => n.id === id), [STORE_KEY, id]);
