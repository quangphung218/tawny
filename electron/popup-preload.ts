/* Preload của popup họp (electron/meeting-popup.ts). Chạy trong sandbox nên lấy module electron bằng require.
   Chỉ lộ đúng những gì trang popup cần: nhận nội dung, báo nút bấm, rê chuột, khung tờ giấy và lúc kéo.
   Bọc trong khối: file là script (không import/export) nên tên ở cấp ngoài cùng sẽ trùng với preload.ts khi tsc kiểm. */
{
  const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

  // Kiểu dữ liệu khớp với src/platform/bridge.ts (PopupView, PopupLive, PopupLine, PopupAction)
  type PopupAction = 'rec' | 'dismiss' | 'always' | 'stop' | 'switch' | 'keep' | 'mark' | 'hide' | 'warn-close' | 'open' | 'later' | 'retry';
  let showListener: ((card: unknown) => void) | null = null;
  let leaveListener: (() => void) | null = null;
  let liveListener: ((v: unknown) => void) | null = null;
  let linesListener: ((v: unknown) => void) | null = null;
  let placeListener: ((v: unknown) => void) | null = null;
  ipcRenderer.on('tawny:popup-show', (_e, card: unknown) => { showListener?.(card); });
  ipcRenderer.on('tawny:popup-leave', () => { leaveListener?.(); });
  ipcRenderer.on('tawny:popup-live', (_e, v: unknown) => { liveListener?.(v); });
  ipcRenderer.on('tawny:popup-lines', (_e, v: unknown) => { linesListener?.(v); });
  ipcRenderer.on('tawny:popup-place', (_e, v: unknown) => { placeListener?.(v); });

  contextBridge.exposeInMainWorld('tawnyPopup', {
    // Nội dung mới cần vẽ; gọi lại thì thay hàm nghe cũ
    onShow(cb: (card: unknown) => void) { showListener = cb; },
    // Cửa sổ sắp ẩn: chạy hiệu ứng mờ ra
    onLeave(cb: () => void) { leaveListener = cb; },
    // Đồng hồ, mức âm, người đang nói
    onLive(cb: (v: unknown) => void) { liveListener = cb; },
    // Lời thoại đã chép
    onLines(cb: (v: unknown) => void) { linesListener = cb; },
    // Góc neo tờ giấy và chiều cao tối đa của tấm cao
    onPlace(cb: (v: unknown) => void) { placeListener = cb; },
    act(action: PopupAction) { ipcRenderer.send('tawny:popup-act', action); },
    hover(on: boolean) { ipcRenderer.send('tawny:popup-hover', on === true); },
    // Khung tờ giấy trong cửa sổ (px CSS)
    resize(sheet: { x: number; y: number; width: number; height: number }) { ipcRenderer.send('tawny:popup-size', sheet); },
    // Kéo tờ giấy: toạ độ con trỏ trên màn hình
    drag(phase: 'start' | 'move' | 'end', x: number, y: number) { ipcRenderer.send('tawny:popup-drag', { phase, x, y }); },
  });
}
