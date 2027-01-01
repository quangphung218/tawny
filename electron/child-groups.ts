import type { ChildProcess } from 'node:child_process';

/* Nhóm tiến trình riêng (spawn detached) mà app phải dừng khi thoát: agent (agent-runner.ts), tách người nói (diarize-worker.ts).
   Script buộc thoát (quit-guard.ts) chỉ dừng tiến trình cùng nhóm với app và các nhóm ghi ở đây. Nhóm không ghi ở đây thì chạy tiếp sau khi app
   thoát: script cài bản mới (mac-update.ts), bản AppImage mới mà electron-updater vừa mở.
   File này không import electron: agent-runner.ts và diarize-worker.ts chạy được bằng node. */
const groups = new Set<number>();

/** Gọi ngay sau spawn có detached: true. Tiến trình con thoát thì bỏ khỏi danh sách. */
export function ownGroup<T extends Pick<ChildProcess, 'pid' | 'once'>>(child: T): T {
  const { pid } = child;
  if (pid) { groups.add(pid); child.once('exit', () => { groups.delete(pid); }); }
  return child;
}
export const ownGroups = (): number[] => [...groups];
