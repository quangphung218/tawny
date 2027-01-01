/* Trả lời yêu cầu quyền của trang (setPermissionRequestHandler trong main.ts): micro, và quay màn hình cho Chụp, Quay màn hình,
   tự chụp slide, âm thanh của máy dự phòng. Mọi quyền khác (camera, thông báo, vị trí…) bị từ chối.
   Từ Electron 45, getDisplayMedia hỏi quyền 'display-capture'; trước đó nó là 'media' với mediaTypes rỗng. Cho qua ở đây chưa chọn
   nguồn nào: setDisplayMediaRequestHandler chạy sau mới trả nguồn người dùng đã chọn, và macOS vẫn kiểm quyền Ghi màn hình. */
export interface PermissionDeps { isAppUrl(url: string): boolean; askMic(): Promise<boolean> }
export async function allowRequest(permission: string, details: { requestingUrl: string; mediaTypes?: string[] }, d: PermissionDeps): Promise<boolean> {
  if (!d.isAppUrl(details.requestingUrl)) return false;
  if (permission === 'display-capture') return true;
  if (permission !== 'media' || (details.mediaTypes || []).includes('video')) return false;
  return d.askMic();
}
