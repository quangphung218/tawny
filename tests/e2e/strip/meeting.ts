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
export function transcript(scale = 1): Line[] {
  const out: Line[] = [['me', 'Anh Dũng nghe rõ không ạ?', 1, 3], ['spk2', 'Rõ em nhé.', 4, 6], ['me', 'Hôm nay mình chốt phạm vi bản 2.0 và lịch dùng thử nhé.', 7, 13],
    ['spk2', 'Bên anh quan tâm nhất là xuất biên bản để gửi cho ban giám đốc.', 14, 20], ['me', 'Em có ghi âm để làm biên bản, mọi người đồng ý nhé?', 21, 25], ['spk2', 'Ừ, đồng ý.', 26, 28], ['spk3', 'Vâng, em chia sẻ màn hình luôn ạ.', 29, 34]];
  for (const [a, b, who] of SPANS) {
    const one = who.length === 1; const step = one ? 11 : 9;
    for (let t = a, k = 0; t < b; t += step, k++) {
      if (t <= 1450 && t + step > 1450 && !one) out.push(['spk2', 'Bản này cần PDF trước, Slack để tháng 1 cũng được.', 1450, 1457]);
      else out.push([who[k % who.length]!, words(one ? 26 + (k * 7) % 9 : 4 + (k * 5) % 7, k), t, t + step - 1]);
    }
  }
  return scale === 1 ? out : out.map(([w, x, f, e]) => [w, x, Math.round(f! * scale), Math.round(e! * scale)]);
}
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
  await page.goto('/' + (o.hash || HASH)); await page.reload();
  await page.locator('#view .screen').first().waitFor(); await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
/** File ghi âm đã nạp, bấm phát là chạy */
export const soundReady = (page: Page) => page.waitForFunction(() => (document.querySelector('#note-audio') as HTMLAudioElement | null)?.readyState! >= 1);
/** Con trỏ về cuối ô đang có focus (phím End không dời con trỏ trên macOS) */
export const caretEnd = (page: Page) => page.evaluate(() => { const s = getSelection()!; s.selectAllChildren(document.activeElement!); s.collapseToEnd(); });
export const stored = (page: Page, id = ID) => page.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k!)!).notes.find((n: any) => n.id === id), [STORE_KEY, id]);
