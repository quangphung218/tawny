import { createServer } from 'node:net';

/* Chọn cổng cho whisper-server (whisper.ts). Module thuần, không import 'electron': isFree truyền vào để test. */

/** Cổng ưu tiên: ít app khác dùng (cổng quen của server web hay bị trùng), cùng cổng với WEB_WHISPER_ENDPOINT */
export const PREFERRED_PORT = 17821;
export const HOST = '127.0.0.1';

/** Thử mở cổng trên 127.0.0.1: trả số cổng thật (port 0 → cổng hệ điều hành cấp) hoặc 0 nếu bận. */
export function portFree(port: number) {
  return new Promise<number>(resolve => {
    const srv = createServer();
    srv.once('error', () => resolve(0));
    srv.listen(port, HOST, () => { const p = (srv.address() as { port: number }).port; srv.close(() => resolve(p)); });
  });
}

export interface ChoosePortOpts {
  /** Cổng lần trước (0 nếu chưa có) */
  last: number;
  preferred?: number;
  isFree?: (port: number) => Promise<number>;
  log?: (line: string) => void;
}

/** Cổng ưu tiên trước (17821 trống lại thì quay về), rồi cổng lần trước, cuối cùng là cổng trống bất kỳ. Trả 0 nếu mọi cổng đều bận. */
export async function choosePort({ last, preferred = PREFERRED_PORT, isFree = portFree, log = () => {} }: ChoosePortOpts) {
  let port = await isFree(preferred);
  if (!port) log(`preferred port ${preferred} is busy`);
  if (!port && last && last !== preferred) {
    port = await isFree(last);
    if (!port) log(`saved port ${last} is busy`);
  }
  if (!port) {
    log('using any free port');
    port = await isFree(0);
  }
  const tried = last && last !== preferred ? `${preferred}, ${last}` : `${preferred}`;
  if (!port) log(`all ports busy on ${HOST} (tried ${tried} and any free port), not starting whisper-server`);
  else log(`using port ${port}`);
  return port;
}
