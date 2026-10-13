/* Vòng đời cửa sổ chính: bấm đóng (nút đỏ, ⌘W) trên macOS chỉ ẩn cửa sổ để renderer (ghi âm, phát hiện app họp) chạy tiếp.
   Thoát hẳn (⌘Q, Thoát trên menubar, app.quit()) thì quitting = true và cửa sổ đóng bình thường. */

export interface CloseContext { quitting: boolean; platform: NodeJS.Platform }

/** true: chặn sự kiện close và ẩn cửa sổ; false: cho đóng. Ngoài macOS đóng cửa sổ cuối là thoát app nên không ẩn. */
export function shouldHideOnClose({ quitting, platform }: CloseContext): boolean {
  return !quitting && platform === 'darwin';
}
