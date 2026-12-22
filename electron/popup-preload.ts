/* Preload của popup họp (electron/meeting-popup.ts). Chạy trong sandbox nên lấy module electron bằng require.
   Chỉ lộ đúng những gì trang popup cần: nhận thẻ, báo nút bấm, rê chuột và chiều cao thật.
   Bọc trong khối: file là script (không import/export) nên tên ở cấp ngoài cùng sẽ trùng với preload.ts khi tsc kiểm. */
{
  const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

  // Kiểu dữ liệu khớp với src/platform/bridge.ts (PopupView, PopupLive, PopupAction)
  type PopupAction = 'rec' | 'dismiss' | 'always' | 'ask' | 'stop' | 'keep';
  let showListener: ((card: unknown) => void) | null = null;
  let leaveListener: (() => void) | null = null;
  let liveListener: ((v: unknown) => void) | null = null;
  ipcRenderer.on('tawny:popup-show', (_e, card: unknown) => { showListener?.(card); });
  ipcRenderer.on('tawny:popup-leave', () => { leaveListener?.(); });
  ipcRenderer.on('tawny:popup-live', (_e, v: unknown) => { liveListener?.(v); });

  contextBridge.exposeInMainWorld('tawnyPopup', {
    // Thẻ mới cần vẽ; gọi lại thì thay hàm nghe cũ
    onShow(cb: (card: unknown) => void) { showListener = cb; },
    // Cửa sổ sắp ẩn: chạy hiệu ứng mờ ra
    onLeave(cb: () => void) { leaveListener = cb; },
    // Đồng hồ và mức âm của thanh ghi gọn
    onLive(cb: (v: unknown) => void) { liveListener = cb; },
    act(action: PopupAction) { ipcRenderer.send('tawny:popup-act', action); },
    hover(on: boolean) { ipcRenderer.send('tawny:popup-hover', on === true); },
    // Chiều cao và chiều rộng thật (px CSS) để tiến trình chính đặt lại khung cửa sổ
    resize(height: number, width: number) { ipcRenderer.send('tawny:popup-size', height, width); },
  });
}
