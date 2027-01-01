import { defineConfig } from 'vitest/config';

// Test đơn vị (npm test). Các lựa chọn khác đã đo trên runner CI: xem "Cấu hình Vitest" trong docs/phat-trien.md.
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
    // Test vẽ cả app mất 0,5–1 giây khi máy rảnh; máy chạy nhiều việc cùng lúc thì vượt mức mặc định 5 giây dù kết quả đúng.
    // Tiêu chí tốc độ nằm ở assert của từng test, không ở mức này.
    testTimeout: 20_000,
  },
});
