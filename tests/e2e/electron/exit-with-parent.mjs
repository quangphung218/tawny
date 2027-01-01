/* Tiến trình giả tự thoát khi tiến trình cha không còn (#400). Lượt e2e bị ngắt ngang thì app không kịp dừng server giả; trước đây chúng chạy tiếp nhiều ngày.
   $FAKE_SERVER_STAY=1: ở lại như whisper-server và llama-server thật, cho test kiểm lần mở app sau có dừng chúng không. */
const parent = process.ppid;
if (process.env.FAKE_SERVER_STAY !== '1') setInterval(() => { if (process.ppid !== parent) process.exit(0); }, 500).unref();
