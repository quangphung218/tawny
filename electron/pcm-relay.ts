import { servePcm } from './pcm-chunks.js';

/* Tiến trình riêng (utilityProcess, electron/system-audio.ts openRelay) chuyển âm thanh của máy từ helper sang AudioWorklet.
   PCM không đi qua luồng JS của tiến trình chính hay của trang, nên hai bên đó đứng vài giây cũng không mất tiếng. Tiến trình này chỉ làm đúng việc này. */
process.parentPort.once('message', e => {
  const [port] = e.ports; const tell = (s: 'ready' | 'data' | 'end') => process.parentPort.postMessage(s);
  servePcm(String(e.data), m => port.postMessage(m), () => tell('data'), () => tell('end')).then(() => tell('ready'), () => process.exit(1));
});
