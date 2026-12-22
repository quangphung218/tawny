import type { Page } from '@playwright/test';

/* Bridge giả của bản desktop cho bản web: có whisper-server đóng gói mà chưa có model, model nên dùng ở trạng thái `row` (#321).
   Đủ để vẽ màn chào và ghi chú chờ lời thoại; không tải, không chép lời. window.__modelRow(row) gửi sự kiện tiến độ. */
export const WAIT_NOTE = 'n-wait';
export async function fakeModels(page: Page, row: Record<string, unknown> = {}) {
  await page.addInitScript(r => {
    const full = { id: 'small-q5_1', file: 'ggml-small-q5_1.bin', sizeMB: 190, quality: 3, speed: 4, recommended: true, state: 'downloading', have: 79_800_000, total: 190_000_000, active: false, ...r };
    const list = async () => ({ models: [full], bundled: null, free: 5e10, dir: '', ready: false });
    let cb: (x: unknown) => void = () => {};
    const w = window as any;
    w.__modelRow = (x: object) => { Object.assign(full, x); cb({ ...full }); };
    w.tawny = { platform: 'darwin', whisper: { endpoint: 'http://127.0.0.1:17821/' + 'a'.repeat(32), log: '' },
      whisperModels: { list, download: list, pause: list, cancel: list, onProgress: (f: typeof cb) => { cb = f; } } };
  }, row);
}
/** Ghi chú vừa ghi xong, đang chờ lời thoại (chạy trên state `s`, xem openScreen) */
export const waitPrep = (lang?: 'vi' | 'en') => `${lang ? `s.settings.language = '${lang}';` : ''}
  s.notes.unshift({ id: '${WAIT_NOTE}', title: 'Ghi âm 14:01 22/12', date: '2026-10-02', start: '13:40', end: '13:41', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general',
    enhanced: null, duration: 1, raw: '', transcript: [], tsource: 'whisper-pending', whisperQueue: { then: 'enhance', at: 1 },
    audio: { id: 'a-wait', mime: 'audio/webm', size: 357000, duration: 45, createdAt: Date.now(), channels: 'mic' } });`;
