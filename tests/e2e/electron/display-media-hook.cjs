/* Nạp trước tiến trình chính bằng `-r` (window-picker.spec.ts). Bọc hàm mà app đăng ký với
   session.defaultSession.setDisplayMediaRequestHandler: hàm của app vẫn chạy thật (answerDisplayMedia, nguồn đã chọn,
   desktopCapturer.getSources giả của spec), còn câu trả lời được ghi vào globalThis.__answers rồi đổi thành khung trang
   của chính app. Lý do: nguồn giả ('screen:1:0', 'window:42:0') không phải màn hình hay cửa sổ thật trên máy chạy test,
   chụp thật thì Chromium báo NotReadableError (máy CI macOS không có cửa sổ đó, cũng không có quyền Ghi màn hình).
   Chụp khung trang của app (tab capture) không cần quyền đó.
   Hai hàm quyền mà app đăng ký được giữ ở globalThis.__appPermissions: spec chỉ tự cho micro (không mở hộp hỏi của macOS),
   còn quyền quay màn hình do code của app trả lời (electron/permission.ts). */
const { app, session } = require('electron');

globalThis.__answers = [];
// 'ready' phát trước khi app.whenReady() của electron/main.ts chạy tiếp, nên hàm bọc đã có trước khi app đăng ký
app.once('ready', () => {
  const ses = session.defaultSession;
  const own = globalThis.__appPermissions = {};
  for (const [name, key] of [['setPermissionRequestHandler', 'request'], ['setPermissionCheckHandler', 'check']]) {
    const set = ses[name].bind(ses);
    ses[name] = handler => { own[key] ??= handler; set(handler); };
  }
  const register = ses.setDisplayMediaRequestHandler.bind(ses);
  ses.setDisplayMediaRequestHandler = (handler, opts) => register(handler && ((request, callback) => {
    handler(request, streams => {
      const v = streams && streams.video;
      globalThis.__answers.push(v ? { id: v.id, name: v.name, audio: streams.audio ?? null } : null);
      if (!v) { callback(streams); return; }
      callback(streams.audio ? { video: request.frame, audio: request.frame } : { video: request.frame });
    });
  }), opts);
});
