// Phiên bản macOS thấp nhất của các binary đi kèm app, dùng chung cho build-native.mjs, whisper-bundle.mjs và whisper-dev.mjs.
// macOS không chạy binary có minos lớn hơn phiên bản của máy.
// Đích thấp nhất mà Electron 45 chạy được (https://www.electronjs.org/docs/latest/breaking-changes, từ 44.0: bỏ macOS 12).
/** Khớp CMAKE_OSX_DEPLOYMENT_TARGET trong fetch-whisper.sh */
export const MIN_MACOS = '13.0';

/** minos của Mach-O từ `otool -l`: LC_BUILD_VERSION (dòng minos) hoặc LC_VERSION_MIN_MACOSX (dòng version). Không có thì ''. */
export function parseMinos(otoolOut) {
  const m = String(otoolOut || '').match(/cmd LC_BUILD_VERSION[\s\S]*?\n\s*minos (\d+(?:\.\d+)*)/)
    || String(otoolOut || '').match(/cmd LC_VERSION_MIN_MACOSX[\s\S]*?\n\s*version (\d+(?:\.\d+)*)/);
  return m ? m[1] : '';
}

/** So hai số phiên bản dạng 13.0, 14.2.1: âm khi a < b, 0 khi bằng, dương khi a > b. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}
