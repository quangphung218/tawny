import type { Page } from '@playwright/test';
import type { OpenOpts } from './helpers';
import { loud, startLive } from './live-helpers';

/* Bản ghi hai bên được chép trực tiếp như bản desktop (#328, #329), trên bản web: bridge giả bật lời thoại trực tiếp, whisper-server giả bằng page.route.
   Âm thanh, bộ chia đoạn và hàng đợi là thật. Server nhận ra người nói theo cao độ (live-helpers.ts: micro 220 Hz, tab 330 Hz) và trả câu kế tiếp
   mà test đã đặt cho người đó. held: chưa trả lời request nào cho tới release(). */
const SERVER = 'http://127.0.0.1:17821/' + 'a'.repeat(32);
export interface Voices { me: string[]; them: string[]; held: boolean; /** Trả lời count đoạn đã chờ lâu nhất */ release(count?: number): void }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
/** Số lần sóng qua 0 trong một giây có tiếng của file WAV 16 kHz trong form */
function pitch(body: Buffer) {
  const at = body.indexOf('RIFF'); const pcm = body.subarray(at + 44, at + 44 + body.readUInt32LE(at + 40)); let n = 0; let loudAt = 0; let was = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) { const v = pcm.readInt16LE(i); if (Math.abs(v) < 1000) continue; loudAt++; const s = Math.sign(v); if (was && s !== was) n++; was = s; }
  return n / 2 / (loudAt / 16000 || 1);
}
export async function startTwo(page: Page, opts: OpenOpts = {}): Promise<Voices> {
  await page.addInitScript(endpoint => { (window as any).tawny = { platform: 'darwin', whisper: { endpoint, log: '' } }; }, SERVER);
  const free = new Set<string>(); const waiting = new Map<string, () => void>(); const voices: Voices = { me: [], them: [], held: false, release(count = Infinity) { for (const [wav, go] of [...waiting].slice(0, count)) { free.add(wav); waiting.delete(wav); go(); } } };
  const said = new Map<string, string>();
  await page.route(SERVER + '/**', async route => {
    if (route.request().method() !== 'POST') { await route.fulfill({ headers: CORS, body: 'ok' }); return; }
    const body = route.request().postDataBuffer()!; const at = body.indexOf('RIFF'); const wav = body.subarray(at, at + 44 + body.readUInt32LE(at + 40)).toString('base64'); const hz = pitch(body);
    // App có thể gửi lại cùng một đoạn với ngôn ngữ khác (LangVote): trả đúng câu cũ
    if (!said.has(wav)) said.set(wav, (hz && voices[hz > 290 ? 'them' : 'me'].shift()) || ''); const text = said.get(wav);
    if (voices.held && !free.has(wav)) await new Promise<void>(r => waiting.set(wav, r));
    await route.fulfill({ headers: CORS, json: { segments: text ? [{ start: .3, end: 1, text }] : [] } }).catch(() => {});
  });
  await startLive(page, { ...opts, both: true, settings: { language: 'vi', ...opts.settings } }); return voices;
}
/** Một người nói ms mili giây rồi nghỉ đủ lâu để đoạn đóng lại */
export async function talk(page: Page, ch: 'mic' | 'sys', ms = 900) { await loud(page, ch, true); await page.waitForTimeout(ms); await loud(page, ch, false); await page.waitForTimeout(1200); }
