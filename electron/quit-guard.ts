import { spawn } from 'node:child_process';

/* Hạn chót thoát app nằm ngoài tiến trình chính (#137). Hẹn giờ của createQuitDeadline (window-life.ts) không chạy khi luồng chính đứng trong
   một lời gọi của Chromium. Hai chỗ đã đo bằng `sample` và symbol của Electron 45 trên macOS:
   - Đóng cửa sổ: ui::Compositor::~Compositor gọi đồng bộ sang GPU process (DestroyCompositorFrameSink), không có hạn chờ. GPU process không trả lời
     thì app đứng mãi.
   - Sau khi vòng lặp chính kết thúc: BrowserMainLoop::ShutdownThreadsAndCleanUp chờ thread pool làm xong việc. Lúc này JavaScript không còn chạy,
     nên worker thread cũng không thay được.
   Vì vậy một script bash chạy thành tiến trình riêng từ lúc hạn chót bắt đầu đếm. App thoát thì stdin của script đóng và script tự thoát. Quá hạn mà
   app còn thì script ghi quit.log, dừng app và các tiến trình của app. Windows không có bash: chỉ còn hạn chót trong tiến trình chính. */

/* Chạy bằng /bin/bash -p -c (bash 3.2 trên macOS; -p: không đọc BASH_ENV). Tham số:
   $1 pid của app  $2 số giây chờ  $3 file log  $4 bước lúc bắt đầu  $5 các nhóm tiến trình riêng của app, cách nhau dấu cách
   $6 số giây tối đa chờ lần lưu đang ghi
   stdin, mỗi dòng một lệnh: "at <bước>", "hold" (đang ghi ghi chú xuống đĩa: không đếm), "go" (ghi xong).
   Chỉ dừng app khi nó vẫn là tiến trình cha của script: pid được cấp lại cho tiến trình khác thì không nhầm.
   Đếm theo số lần `read` hết 1 giây, không theo giờ máy: máy ngủ giữa chừng thì không tính. */
export const QUIT_GUARD_SCRIPT = String.raw`
PATH=/usr/bin:/bin
APP=$1; LIMIT=$2; LOG=$3; STAGE=$4; GROUPS_OWNED=$5; HOLD_MAX=$6
running() { [ "$(ps -o ppid= -p $$ | tr -d ' ')" = "$APP" ]; }
# Descendants of the app in its own process group or in a group the app registered. Anything else was started to outlive it.
# Linux: Chromium opens links with xdg-open in the app's group, and the user's browser can be its child. Skip that branch.
family() {
  ps -A -ww -o pid= -o ppid= -o pgid= -o args= | awk -v app="$APP" -v own="$GROUPS_OWNED" '
    { parent[$1] = $2; group[$1] = $3; if (($4 " " $5) ~ /(^|\/| )xdg-(open|email)( |$)/) link[$1] = 1 }
    END {
      n = split(own, g, " "); for (i = 1; i <= n; i++) ok[g[i]] = 1
      ok[group[app]] = 1
      for (p in parent) {
        if (p == app || !(group[p] in ok)) continue
        for (q = p; q in parent && q != app && q > 1 && depth[p] < 64; q = parent[q]) { depth[p]++; if (q in link) break }
        if (q in link) continue
        if (q == app || (group[p] != group[app])) print p
      }
    }'
}
n=0; held=0; hold=
# kill -0 is a builtin, so a tick costs nothing. The parent check before the kill is the one that decides
while kill -0 "$APP" 2>/dev/null; do
  before=$SECONDS
  if IFS= read -r -t 1 line; then
    case "$line" in "at "*) STAGE=${"$"}{line#at };; hold) hold=1;; go) hold=;; esac
    continue
  fi
  # bash 3.2 returns the same code for a timeout and a closed stdin: do not spin when stdin is closed but the app still runs
  [ "$SECONDS" = "$before" ] && sleep 1
  if [ -n "$hold" ] && [ "$held" -lt "$HOLD_MAX" ]; then held=$((held + 1)); continue; fi
  n=$((n + 1))
  [ "$n" -lt "$LIMIT" ] && continue
  running || exit 0
  mkdir -p "$(dirname "$LOG")" 2>/dev/null
  printf '%s quit stalled %s ms at: %s; main thread blocked, killing the app\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(((n + held) * 1000))" "$STAGE" >> "$LOG" 2>/dev/null
  LIST=$(family)
  # SIGTERM first: tawny-helper removes its audio tap. Children cannot be reaped while the app is blocked, so their pids are not reused
  [ -n "$LIST" ] && kill -TERM $LIST 2>/dev/null
  sleep 0.5
  running && kill -KILL "$APP" 2>/dev/null
  [ -n "$LIST" ] && kill -KILL $LIST 2>/dev/null
  exit 0
done
`;

export interface QuitGuard {
  /** Bước thoát đang tới, ghi vào quit.log nếu phải buộc thoát */
  stage(stage: string): void;
  /** true: đang ghi ghi chú xuống đĩa, chưa buộc thoát */
  hold(on: boolean): void;
  /** Lần thoát bị huỷ hay đang chờ người dùng trả lời hộp hỏi */
  stop(): void;
}
export interface QuitGuardOpts { seconds: number; log: string; stage: string; groups: number[]; holdSeconds?: number; platform?: NodeJS.Platform }

/** Chạy script; null trên Windows hay khi không chạy được bash: app còn hạn chót trong tiến trình chính */
export function startQuitGuard(o: QuitGuardOpts): QuitGuard | null {
  if ((o.platform ?? process.platform) === 'win32') return null;
  try {
    // detached: nhóm tiến trình riêng, tín hiệu gửi cho nhóm của app không dừng script
    const child = spawn('/bin/bash', ['-p', '-c', QUIT_GUARD_SCRIPT, 'tawny-quit-guard', String(process.pid), String(o.seconds), o.log, o.stage, o.groups.join(' '), String(o.holdSeconds ?? 60)],
      { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', () => { /* không có bash */ });
    child.stdin.on('error', () => { /* script đã thoát */ });
    child.unref();
    const tell = (line: string) => { if (child.stdin.writable) child.stdin.write(line + '\n'); };
    return {
      stage: s => tell(`at ${s.replace(/\s+/g, ' ')}`),
      hold: on => tell(on ? 'hold' : 'go'),
      stop: () => { child.kill('SIGKILL'); },
    };
  } catch { return null; }
}
