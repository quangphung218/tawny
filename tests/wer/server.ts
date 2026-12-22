import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { writeWav } from './wer-lib';

/* whisper-server thật cho các phép đo trong tests/wer: chạy với đúng tham số của app (electron/whisper.ts serverArgs, nơi gọi truyền vào). */
const procs: ChildProcess[] = [];
export function killServers() { for (const p of procs) p.kill('SIGKILL'); }

function freePort(): Promise<number> {
  return new Promise((res, rej) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => res(p)); }); s.on('error', rej); });
}
export async function startServer(bin: string, args: (port: number, reqPath: string) => string[]) {
  const port = await freePort(); const reqPath = '/' + 'a'.repeat(32);
  const p = spawn(bin, args(port, reqPath), { stdio: 'ignore' });
  procs.push(p);
  const base = `http://127.0.0.1:${port}${reqPath}`;
  for (let i = 0; i < 600 && p.exitCode === null; i++) {
    // Có --request-path thì / trả 404: có phản hồi HTTP là server đã nạp model xong
    try { await fetch(`http://127.0.0.1:${port}/`); return { base, stop: () => p.kill('SIGTERM') }; } catch { /* chưa sẵn sàng */ }
    await new Promise(r => setTimeout(r, 200));
  }
  p.kill('SIGKILL'); throw new Error(`whisper-server không chạy được: ${args(port, reqPath).join(' ')}`);
}
export async function infer(base: string, pcm: Float32Array, fields: [string, string][]) {
  const fd = new FormData(); fd.append('file', new Blob([new Uint8Array(writeWav(pcm))], { type: 'audio/wav' }), 'tawny.wav');
  for (const [k, v] of fields) fd.append(k, v);
  const r = await fetch(base + '/inference', { method: 'POST', body: fd });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
