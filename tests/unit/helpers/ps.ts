import { execFileSync } from 'node:child_process';

/** Có nơi cấm chạy ps (ps là setuid, sandbox của macOS chặn): các ca so tiến trình thật bỏ qua ở đó. Trên GitHub Actions thì luôn chạy, không có ps là đỏ */
export const hasPs = !!process.env.GITHUB_ACTIONS || (() => { try { execFileSync('/bin/ps', ['-p', String(process.pid)], { stdio: 'ignore' }); return true; } catch { return false; } })();
