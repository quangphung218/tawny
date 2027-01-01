# Tawny

App ghi chú cuộc họp cá nhân chạy trên máy, giao diện tiếng Việt: ghi âm, chép lời bằng whisper.cpp, tách người nói, tóm tắt bằng LLM (Ollama hoặc nhà cung cấp trên mạng).
Vite + TypeScript cho renderer, đã đóng gói Electron cho macOS arm64 (`dist:mac`). Prototype đã tách xong, `src/legacy/` đã xoá.

## Nguồn sự thật

- Giao diện và hành vi: `docs/spec/index.html` (prototype) và các file trong `docs/spec/`. Không sửa `docs/spec/` (ngoại lệ 04/12/2026: đổi tên app sang Tawny và khoá localStorage `tawny-v1` trong prototype, anh duyệt). Không thêm tính năng ngoài spec.
- Chỗ bản desktop đã khác spec (spec viết cho Chrome): xem `docs/desktop.md`. Mục lục tài liệu: `docs/README.md`.
- Viết tài liệu theo `docs/writing-style.md` (STE + Google developer docs style). Kiểm câu dài: `python3 scripts/check-doc-sentences.py <file>`.
- Năm file CSS gốc `src/styles/{layout,tokens,components,screens,overrides}.css` giữ nguyên văn prototype; `tests/unit/prototype-source.test.ts` so chúng với `docs/spec/index.html`. Sửa giao diện thì thêm vào `src/styles/states.css` (hoặc file CSS mới).
- Chỗ app cố ý khác prototype: thêm selector vào danh sách bỏ qua trong `tests/e2e/parity.spec.ts` (`AI_P5_CHANGED`, `NOTES_390_FIXED`, `FOLDERS_*`) kèm lý do. Không sửa app cho giống prototype.

## Lệnh

Cần Node 22.12+ hoặc 24. Cài lần đầu: `npm install` và `npx playwright install chromium`.

Phát triển:

- `npm run dev`: bản web (Vite, cổng 5173), không có whisper và nhà cung cấp trên mạng
- `npm run whisper:dev`: chuẩn bị whisper.cpp + model cho desktop lúc dev (chạy một lần trước `electron:dev`)
- `npm run electron:dev`: biên dịch `electron/`, chạy Vite rồi mở Electron
- `npm run build`: bản web ra `dist/`; `npm run electron:build`: sinh lại `THIRD_PARTY_NOTICES.md`, `vite build` + `tsc -p electron` ra `dist-electron/`
- `npm run dist:mac`: đóng gói `release/mac-arm64/Tawny.app` + `.dmg` (bundle whisper, build `tawny-helper`, tải model tách người nói, ký ad-hoc, tự kiểm app). Chạy lâu, chỉ chạy khi việc cần.
- `npm run diarize:fetch`, `npm run diarize:measure`: tải và đo model tách người nói

Kiểm tra:

- `npm run typecheck`, `npm run typecheck:electron`, `npm test` (Vitest, jsdom, `tests/unit/`). Chạy tsc qua script npm hoặc `node node_modules/typescript/bin/tsc` (TS 7), không `npx tsc`: `.bin/tsc` có thể là TS 6 của `@typescript/typescript6`
- `npm run typecheck:strict`: số lỗi `tsc --strict` của renderer chỉ được giảm (mốc `scripts/ts-strict-baseline.json`, CI kiểm). Sửa bớt lỗi thì `-- --update`
- `npm run lint:sync-io`: số lời gọi fs/child_process đồng bộ trong mỗi file `electron/` chỉ được giảm (mốc `scripts/main-sync-io-baseline.json`, `npm test` kiểm qua `tests/unit/main-sync-io.test.ts`). Bớt lời gọi thì `-- --update`
- `npm run lint:e2e`: số lần chờ cố định (`waitForTimeout`, `setTimeout` trong `Promise`) trong mỗi file `tests/e2e/` chỉ được giảm (mốc `scripts/e2e-waits-baseline.json`). `tests/unit/e2e-timing.test.ts` còn cấm `getAllWindows()[0]` và ngưỡng mili giây, `{ timeout }` dưới 5 giây ngoài `@perf`; quy tắc ở `docs/phat-trien.md` mục "Test e2e trên CI"
- Chữ "local"/"trên máy" chỉ được có ở khoá trong `tests/unit/fixtures/copy-local-allowed.json` (#222). Thêm khoá có từ đó thì ghi khoá kèm lý do vào file này
- `npm run test:e2e`: toàn bộ Playwright trong `tests/e2e/` (cả spec Electron), trừ `tests/e2e/qa/`. Tự `npm run build` rồi `vite preview` cổng 4173.
- `npm run test:e2e -- <đường/dẫn/spec>`: chạy một spec
- Spec Electron chỉ chạy được trên macOS: thêm vào `MACOS` trong `tests/e2e/groups.ts` kèm lý do (PR chạy phần còn lại trên Linux). Test đo mili giây gắn tag `@perf` (`ci.yml` không chạy, `perf.yml` chạy hằng đêm và khi có tag `v*`)
- `npm run test:parity`: so ảnh prototype với bản build (10 màn × 3 độ rộng × sáng/tối)
- `npm run test:e2e:offline`: Playwright như khi mất mạng, request ra ngoài localhost đi qua một proxy không kết nối được (`playwright.offline.config.ts`)

`whisper-dev.spec.ts` tự bỏ qua nếu thiếu điều kiện; bảng điều kiện ở `docs/phat-trien.md` mục "Kiểm thử".

## Cấu trúc

```text
src/          renderer: screens/, recording/, transcript/, ai/, data/, events/, overlays/, shell/, popup/, desktop/, styles/
electron/     tiến trình chính: cửa sổ, quyền, whisper-server, key (Keychain), API nhà cung cấp, tray, popup họp, tách người nói
native/       tawny-helper (Swift): âm thanh của máy, lịch macOS, app đang dùng micro
scripts/      whisper, build helper, tải model, kiểm bản đóng gói, icon
tests/unit/   Vitest        tests/e2e/   Playwright (electron/, recording/, audit/, ai/, qa/…)
docs/         spec/ (gốc), desktop.md, architecture.md, phat-trien.md, qa/
resources/, release/, dist*/   do script sinh ra, không commit
```

## Branch và commit

- Branch: `<loại>/<pha-hoặc-task>-<mô-tả>`, ví dụ `docs/p28-fix2-1-fix-report-consistency`, `test/p28-fix1-3-rerun-review-evidence`. Branch do agent tạo có thêm tiền tố `claude/` (`claude/docs/p13-…`).
- Việc con merge vào branch của pha (ví dụ `chore/p28-product-review-fix-plan`), không merge thẳng vào `main`.
- Commit theo quy ước Angular (`feat:`, `fix:`, `docs(p28):`, `test(e2e):`, `build:`, `chore:`…), viết bằng tiếng Anh.

## Không được làm

- Không chạy `npm run extract:prototype`, nhất là với `--force`: nó ghi đè `index.html` và `src/styles/*.css` đã sửa nhiều commit.
- Không đổi cách ký trong `electron-builder.yml` (`identity: '-'`, `notarize: false`), không publish bản build. Repo không có bước deploy.
- Không commit `resources/`, `release/`, `dist/`, `dist-electron/`, model hay binary tải về.
- Không đọc hay ghi key API ra file, log, test: key nằm trong Keychain; spec Electron dùng Keychain giả và `TAWNY_USER_DATA` tạm.
- Không merge vào `main` khi chưa được duyệt.

## Test chập chờn

- GA-17 (`tests/e2e/recording/during.spec.ts`, meter > 0.3) chập chờn với 4 worker: chạy lại với `--workers=1`. GA-08 (`precheck.spec.ts`) đôi khi xuống ~0.29: chạy riêng spec đó.
- Spec Electron headed thấy con trỏ thật: kiểm frame thì bỏ qua transition `background-color` do hover.
