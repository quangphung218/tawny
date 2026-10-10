import type { Page } from '@playwright/test';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/** Ghi lại URL mọi request ra ngoài máy (host khác localhost/127.0.0.1, bỏ qua data: và blob:). Spec assert mảng trả về rỗng. */
export function watchExternal(page: Page) {
  const urls: string[] = [];
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.protocol === 'data:' || url.protocol === 'blob:') return;
    if (!LOCAL_HOSTS.has(url.hostname)) urls.push(req.url());
  });
  return urls;
}
