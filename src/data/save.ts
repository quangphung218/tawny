import { state } from '../core/state';
import { toast } from '../core/toast';
import { STORE_KEY } from './store';

// Báo một lần cho tới khi lưu lại được: save() chạy theo từng phím gõ, báo mỗi lần sẽ phủ kín màn bằng thông báo.
let warned = false;

// Tách khỏi store.ts để core/state.ts gọi load() lúc khởi tạo mà không tạo import vòng.
export function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); warned = false; } catch (e) {
    if (warned) return;
    warned = true;
    toast('Chưa lưu được thay đổi vì bộ nhớ ghi chú đã đầy. Xuất Markdown ở Cài đặt › Dữ liệu rồi xoá bớt ghi chú hoặc lời thoại cũ.', 'error', 8000);
  }
}
