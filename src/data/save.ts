import { state } from '../core/state';
import { toast } from '../core/toast';
import { STORE_KEY, storeIssue } from './store';

// Báo một lần cho tới khi lưu lại được: save() chạy theo từng phím gõ, báo mỗi lần sẽ phủ kín màn bằng thông báo.
let warned = false;

// Tách khỏi store.ts để core/state.ts gọi load() lúc khởi tạo mà không tạo import vòng.
export function save() {
  // Dữ liệu hỏng chưa sao lưu được: không ghi đè bản cũ cho tới khi người dùng Đặt lại hay Xoá toàn bộ dữ liệu
  if (storeIssue.kind === 'blocked') return;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); warned = false; } catch (e) {
    if (warned) return;
    warned = true;
    toast('Chưa lưu được thay đổi vì bộ nhớ ghi chú đã đầy. Xuất Markdown ở Cài đặt › Dữ liệu rồi xoá bớt ghi chú hoặc lời thoại cũ.', 'error', 8000);
  }
}

/** Báo một dòng lúc mở app khi load() đã sửa hay sao lưu dữ liệu (store.ts storeIssue) */
export function announceStoreIssue() {
  const { kind, key } = storeIssue;
  if (kind === 'backup') toast(`Dữ liệu ghi chú bị hỏng nên chưa mở được. Mình đã giữ bản cũ ở khoá ${key} và mở dữ liệu mới.`, 'error', 10000);
  else if (kind === 'templates') toast('Đã thêm lại các mẫu ghi chú bị thiếu. Ghi chú của bạn vẫn giữ nguyên.', 'info', 6000);
  else if (kind === 'blocked') toast('Dữ liệu ghi chú bị hỏng và bộ nhớ đầy nên chưa sao lưu được. Mình tạm không lưu thay đổi để giữ bản cũ.', 'error', 12000);
}
