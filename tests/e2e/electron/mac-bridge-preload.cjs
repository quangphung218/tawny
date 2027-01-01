/* Xem mac-bridge-hook.cjs. Mọi preload của một trang dùng chung một đối tượng process */
Object.defineProperty(process, 'platform', { value: 'darwin' });
