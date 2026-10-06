/* Preload chạy trong sandbox: không dùng được import ESM, nên lấy module electron bằng require. */
const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

contextBridge.exposeInMainWorld('cuNot', {
  platform: process.platform,
  // macOS: hiện hộp xin quyền micro của hệ điều hành (systemPreferences.askForMediaAccess). Trả về true nếu được phép.
  askMicrophone: (): Promise<boolean> => ipcRenderer.invoke('cu-not:ask-microphone'),
});
