// npm run electron:dev: chạy Vite dev server rồi mở Electron trỏ vào đó (có DevTools và tải lại).
import { spawn } from 'node:child_process';
import electron from 'electron';
import { createServer } from 'vite';
import { devWhisperEnv } from '../scripts/whisper-dev-env.mjs';

// whisper.cpp chuẩn bị bằng npm run whisper:dev (nếu có), báo rõ đang dùng bản nào
const whisper = devWhisperEnv();
console.log(whisper.line);

const server = await createServer();
await server.listen();
const url = server.resolvedUrls.local[0];

const child = spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, ...whisper.env, VITE_DEV_SERVER_URL: url } });
child.on('close', async code => {
  await server.close();
  process.exit(code ?? 0);
});
