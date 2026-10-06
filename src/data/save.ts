import { state } from '../core/state';
import { STORE_KEY } from './store';

// Tách khỏi store.ts để core/state.ts gọi load() lúc khởi tạo mà không tạo import vòng.
export function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* bộ nhớ đầy */ } }
