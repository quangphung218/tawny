import { mountApp } from './helpers/env';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { hideWhisperSecret, scrubWhisperSecret, shownWhisperURL, whisperOnDevice } from '../../src/config/platform';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { makeBackup } from '../../src/data/backup';
import { renderAI } from '../../src/screens/ai';
import { testProvider } from '../../src/ai/providers';
import { STT_PROVIDERS } from '../../src/config/defaults';
import { whisperHelpHtml, whisperWhereText } from '../../src/transcript/whisper';
import { setLocale } from '../../src/i18n';

/* #178: đường dẫn bí mật của whisper-server đóng gói (#77) không hiện trên màn hình, trong câu lỗi đã lưu hay file sao lưu. */
const REQ_PATH = '0123456789abcdef'.repeat(2);
const ORIGIN = 'http://127.0.0.1:51234';
const BUNDLED = `${ORIGIN}/${REQ_PATH}`;
function desktop() { (window as any).tawny = { platform: 'darwin', askMicrophone: async () => true, whisper: { endpoint: BUNDLED, log: '/tmp/whisper-server.log' } }; }

beforeEach(() => { replaceState(fresh()); mountApp(); setLocale('en'); });
afterEach(() => { delete (window as any).tawny; });

describe('che đường dẫn bí mật', () => {
  it('hideWhisperSecret bỏ mọi đoạn /<32 hex>, giữ phần còn lại', () => {
    expect(hideWhisperSecret(BUNDLED)).toBe(ORIGIN);
    expect(hideWhisperSecret(`${BUNDLED}/inference`)).toBe(`${ORIGIN}/inference`);
    expect(hideWhisperSecret(`Couldn't reach <code>${BUNDLED}</code>. and ${BUNDLED}/`)).toBe(`Couldn't reach <code>${ORIGIN}</code>. and ${ORIGIN}/`);
    // Không phải 32 hex thường: giữ nguyên
    expect(hideWhisperSecret(`${ORIGIN}/whisper`)).toBe(`${ORIGIN}/whisper`);
    expect(hideWhisperSecret(`${ORIGIN}/${'A'.repeat(32)}`)).toBe(`${ORIGIN}/${'A'.repeat(32)}`);
    expect(shownWhisperURL(BUNDLED + '/')).toBe(ORIGIN);
  });
  it('whisperOnDevice: 127.0.0.1, localhost, ::1 là trên máy; máy khác thì không', () => {
    for (const u of [BUNDLED, 'http://localhost:8080', 'http://[::1]:9000']) expect(whisperOnDevice(u)).toBe(true);
    for (const u of ['http://192.168.1.5:8080', 'http://whisper.lan', 'không phải URL']) expect(whisperOnDevice(u)).toBe(false);
  });
});

describe('desktop, server đóng gói: không chữ nào có đường dẫn bí mật', () => {
  beforeEach(desktop);

  it('hộp đang chép: chỉ nói thời gian đã chạy, không có địa chỉ hay đường dẫn (#222)', () => {
    const html = whisperWhereText('00:05');
    expect(html).not.toContain(REQ_PATH);
    expect(html).toBe('Running for 00:05. Time depends on the model and computer.');
    setLocale('vi');
    expect(whisperWhereText('00:05')).toBe('Đã chạy 00:05. Thời gian tuỳ model và máy.');
  });

  it('hộp lỗi whisper: dòng địa chỉ chỉ có máy và cổng', () => {
    const html = whisperHelpHtml('x');
    expect(html).not.toContain(REQ_PATH);
    expect(html).toContain(`<code>${ORIGIN}</code>`);
  });

  it('server người dùng tự chạy trên máy khác: câu hộp đang chép nêu địa chỉ đó (không có đường dẫn bí mật)', () => {
    aiCfg().stt.endpoint = 'http://192.168.1.5:8080';
    const html = whisperWhereText('00:05');
    expect(html).toContain('Audio only goes to <code>http://192.168.1.5:8080</code>');
    // Địa chỉ tự đặt có đoạn dạng bí mật: vẫn che
    aiCfg().stt.endpoint = `http://192.168.1.5:8080/${REQ_PATH}`;
    expect(whisperWhereText('00:05')).not.toContain(REQ_PATH);
  });

  it('màn Model AI: ô địa chỉ whisper.cpp trống, gợi ý máy và cổng; cả màn không có đường dẫn', () => {
    document.querySelector('#view')!.innerHTML = renderAI();
    const input = document.querySelector('#ai-stt-endpoint') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.placeholder).toBe(ORIGIN);
    expect(document.body.innerHTML).not.toContain(REQ_PATH);
  });

  it('#228: Kết nối lỗi với server đóng gói thì gợi ý thoát và mở lại; server tự chạy thì không', async () => {
    const p = STT_PROVIDERS.find(x => x.id === 'local-stt')!;
    const own = await testProvider('stt', p, { endpoint: '' });
    expect(own.ok).toBe(false); expect(own.error).toMatch(/Quit Tawny/);
    const other = await testProvider('stt', p, { endpoint: 'http://127.0.0.1:9000' });
    expect(other.ok).toBe(false); expect(other.error).not.toMatch(/Quit Tawny/);
  });

  it('Kết nối lỗi: câu lỗi (lưu vào pstatus) không có đường dẫn, vẫn kiểm server đóng gói khi ô trống', async () => {
    const p = STT_PROVIDERS.find(x => x.id === 'local-stt')!;
    const r = await testProvider('stt', p, { endpoint: '' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain(ORIGIN);
    expect(r.error).not.toContain(REQ_PATH);
  });

  it('dữ liệu cũ đã lưu địa chỉ hay câu lỗi có đường dẫn: aiCfg() xoá đi; file sao lưu không có đường dẫn', () => {
    const ai = aiCfg();
    ai.profiles['local-stt'] = { ...(ai.profiles['local-stt'] || {}), endpoint: BUNDLED };
    ai.pstatus['local-stt'] = { ok: false, error: `Couldn't reach ${BUNDLED}.` };
    // Sao lưu trước khi aiCfg() kịp dọn: makeBackup tự che
    expect(makeBackup(state)).not.toContain(REQ_PATH);
    aiCfg();
    expect(state.settings.ai!.profiles['local-stt'].endpoint).toBe('');
    expect(state.settings.ai!.pstatus['local-stt'].error).toBe(`Couldn't reach ${ORIGIN}.`);
  });

  it('scrubWhisperSecret giữ địa chỉ người dùng tự đặt', () => {
    const ai = aiCfg(); ai.profiles['local-stt'] = { endpoint: 'http://localhost:9000' }; ai.stt.endpoint = 'http://localhost:9000';
    expect(scrubWhisperSecret(ai)).toBe(false);
    expect(ai.profiles['local-stt'].endpoint).toBe('http://localhost:9000');
  });
});

/* Guard cả lớp: mọi chỗ trong src/ đưa địa chỉ whisper vào chữ hiển thị (esc(...) hay ${...} trong template) phải đi qua
   shownWhisperURL/hideWhisperSecret. Gọi mạng (whisperInference, whisperRoot, whisperPing) thì không phải chữ hiển thị. */
const ADDRESS = /\b(whisperURL|bundledWhisper|whisperEndpoint)\(/;
function files(dir: string): string[] {
  return readdirSync(dir).flatMap(f => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []; });
}
/** Các đoạn esc(...) và ${...} của một dòng, cân ngoặc */
export function displayed(line: string): string[] {
  const out: string[] = [];
  const re = /esc\(|\$\{/g; let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const open = m[0] === '${' ? '{' : '('; const close = open === '{' ? '}' : ')';
    let depth = 1; let i = m.index + m[0].length;
    for (; i < line.length && depth; i++) { if (line[i] === open) depth++; else if (line[i] === close) depth--; }
    out.push(line.slice(m.index + m[0].length, i - 1));
  }
  return out;
}
/** Bỏ các lời gọi shownWhisperURL(...) / hideWhisperSecret(...) (cân ngoặc) */
function stripShown(part: string) {
  let out = part; const re = /(shownWhisperURL|hideWhisperSecret)\(/; let m: RegExpExecArray | null;
  while ((m = re.exec(out))) {
    let depth = 1; let i = m.index + m[0].length;
    for (; i < out.length && depth; i++) { if (out[i] === '(') depth++; else if (out[i] === ')') depth--; }
    out = out.slice(0, m.index) + out.slice(i);
  }
  return out;
}
export function leaks(src: string): string[] {
  const bad: string[] = [];
  src.split('\n').forEach((line, i) => {
    const hit = displayed(line).some(part => {
      // Gọi mạng trong template (await whisperInference(whisperURL(), …)) không hiện ra màn hình
      if (/whisper(Inference|Root|Ping)\(/.test(part)) return false;
      return ADDRESS.test(stripShown(part));
    });
    if (hit) bad.push(`${i + 1}: ${line.trim().slice(0, 160)}`);
  });
  return bad;
}

describe('guard: địa chỉ whisper trong chữ hiển thị luôn qua shownWhisperURL (#178)', () => {
  it('src/ không còn chỗ nào', () => {
    const bad = files('src').flatMap(f => leaks(readFileSync(f, 'utf8')).map(l => `${f}:${l}`));
    expect(bad).toEqual([]);
  });
  it('bắt mọi cách viết', () => {
    for (const s of [
      "t('x', { url: esc(whisperURL()) })",
      "t('x', { url: esc( whisperURL() ) })",
      "`<code>${whisperURL()}</code>`",
      "`${esc(bundledWhisper())}`",
      "t('x', { url: esc(whisperEndpoint(e, bundledWhisper())) })",
      "t('x', { url: esc(whisperURL() + '/inference') })",
      "placeholder=\"${esc(cond ? bundledWhisper() : p.endpoint)}\"",
    ]) expect(leaks(s), s).toHaveLength(1);
    for (const s of [
      "t('x', { url: esc(shownWhisperURL(whisperURL())) })",
      "placeholder=\"${esc(cond ? shownWhisperURL(bundledWhisper()) : p.endpoint)}\"",
      "await whisperInference(whisperURL(), fd, signal)",
      "${await whisperInference(whisperURL(), fd)}",
    ]) expect(leaks(s), s).toHaveLength(0);
  });
});
