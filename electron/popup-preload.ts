/* Preload của popup họp (electron/meeting-popup.ts). Chạy trong sandbox nên lấy module electron bằng require.
   Chỉ lộ đúng những gì trang popup cần: nhận thẻ, báo nút bấm, rê chuột và chiều cao thật.
   Bọc trong khối: file là script (không import/export) nên tên ở cấp ngoài cùng sẽ trùng với preload.ts khi tsc kiểm. */
{
  const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

  // Kiểu dữ liệu khớp với src/platform/bridge.ts (PopupCard, PopupAction)
  type PopupAction = 'rec' | 'dismiss' | 'mute';
  let showListener: ((card: unknown) => void) | null = null;
  let leaveListener: (() => void) | null = null;
  ipcRenderer.on('cu-not:popup-show', (_e, card: unknown) => { showListener?.(card); });
  ipcRenderer.on('cu-not:popup-leave', () => { leaveListener?.(); });

  contextBridge.exposeInMainWorld('cuNotPopup', {
    // Thẻ mới cần vẽ; gọi lại thì thay hàm nghe cũ
    onShow(cb: (card: unknown) => void) { showListener = cb; },
    // Cửa sổ sắp ẩn: chạy hiệu ứng mờ ra
    onLeave(cb: () => void) { leaveListener = cb; },
    act(action: PopupAction) { ipcRenderer.send('cu-not:popup-act', action); },
    hover(on: boolean) { ipcRenderer.send('cu-not:popup-hover', on === true); },
    // Chiều cao thật của thẻ (px CSS) để tiến trình chính đặt lại khung cửa sổ
    resize(height: number) { ipcRenderer.send('cu-not:popup-size', height); },
  });
}
