# Cú Nốt (hootnote)

App ghi chú cuộc họp cá nhân chạy trên máy, giao diện tiếng Việt. Vite + TypeScript, sau này đóng gói Electron.

## Quy ước

- Nguồn sự thật cho UI và hành vi: `docs/spec/index.html` (prototype) và các tài liệu trong `docs/spec/`. Bám sát prototype, không thêm tính năng ngoài spec.
- Giai đoạn 1: `src/styles/*.css`, `src/legacy/app.js` và markup trong `index.html` tách nguyên văn từ prototype (`npm run extract:prototype`, chỉ chạy một lần). Không sửa quy tắc CSS, chữ hay logic khi tách module.
- Commit theo quy ước Angular (`feat:`, `fix:`, `build:`, `test:`…), viết bằng tiếng Anh.

## Lệnh kiểm tra

Cần Node 20+. Cài lần đầu: `npm install` và `npx playwright install chromium`.

- `npm run dev`: chạy app
- `npm run build`, `npm run typecheck`
- `npm test`: test đơn vị (vitest, jsdom)
- `npm run test:parity`: so ảnh prototype với bản build (10 màn × 3 độ rộng × sáng/tối), phải xanh sau mỗi bước tách
- `npm run test:e2e`: toàn bộ test Playwright, trừ bộ review `tests/e2e/review/`
- `npm run test:e2e:review`: bộ review P28 (`playwright.review.config.ts`); `p28-shots` và `p28-electron` ghi ảnh và số đo vào `docs/reports/p28/evidence/`, `p28-gate` là cổng nghiệm thu
- `npm run test:e2e:offline`: chạy toàn bộ Playwright như khi mất mạng, request ra ngoài localhost đi qua proxy chết (`playwright.offline.config.ts`)
