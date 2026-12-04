# Tawny

App ghi chú cuộc họp cá nhân chạy trên máy, giao diện tiếng Việt: ghi âm, chép lời bằng whisper.cpp, tách người nói, tóm tắt bằng LLM (Ollama hoặc nhà cung cấp trên mạng).
Vite + TypeScript cho renderer, đã đóng gói Electron cho macOS arm64 (`dist:mac`). Prototype đã tách xong, `src/legacy/` đã xoá (xem `docs/NOTES-refactor.md`).

## Nguồn sự thật

- Giao diện và hành vi: `docs/spec/index.html` (prototype) và các file trong `docs/spec/`. Không sửa `docs/spec/` (ngoại lệ 04/12/2026: đổi tên app sang Tawny và khoá localStorage `tawny-v1` trong prototype, anh duyệt). Không thêm tính năng ngoài spec.
- Chỗ bản desktop đã khác spec (spec viết cho Chrome): xem `docs/desktop.md`. Mục lục tài liệu: `docs/README.md`.
- Năm file CSS gốc `src/styles/{layout,tokens,components,screens,overrides}.css` giữ nguyên văn prototype; `tests/unit/prototype-source.test.ts` so chúng với `docs/spec/index.html`. Sửa giao diện thì thêm vào `src/styles/states.css` (hoặc file CSS mới).
- Chỗ app cố ý khác prototype: thêm selector vào danh sách bỏ qua trong `tests/e2e/parity.spec.ts` (`AI_P5_CHANGED`, `NOTES_390_FIXED`, `FOLDERS_*`) kèm lý do. Không sửa app cho giống prototype.

## Lệnh

Cần Node 20+. Cài lần đầu: `npm install` và `npx playwright install chromium`.

Phát triển:

- `npm run dev`: bản web (Vite, cổng 5173), không có whisper và nhà cung cấp trên mạng
- `npm run whisper:dev`: chuẩn bị whisper.cpp + model cho desktop lúc dev (chạy một lần trước `electron:dev`)
- `npm run electron:dev`: biên dịch `electron/`, chạy Vite rồi mở Electron
- `npm run build`: bản web ra `dist/`; `npm run electron:build`: `vite build` + `tsc -p electron` ra `dist-electron/`
- `npm run dist:mac`: đóng gói `release/mac-arm64/Tawny.app` + `.dmg` (bundle whisper, build `tawny-helper`, tải model tách người nói, ký ad-hoc, tự kiểm app). Chạy lâu, chỉ chạy khi việc cần.
- `npm run diarize:fetch`, `npm run diarize:measure`: tải và đo model tách người nói

Kiểm tra:

- `npm run typecheck`, `npm test` (Vitest, jsdom, `tests/unit/`)
- `npm run test:e2e`: toàn bộ Playwright trong `tests/e2e/` (cả spec Electron), trừ `tests/e2e/review/`. Tự `npm run build` rồi `vite preview` cổng 4173.
- `npm run test:e2e -- <đường/dẫn/spec>`: chạy một spec
- `npm run test:parity`: so ảnh prototype với bản build (10 màn × 3 độ rộng × sáng/tối)
- `npm run test:e2e:offline`: Playwright như khi mất mạng, request ra ngoài localhost đi qua proxy chết (`playwright.offline.config.ts`)
- `npm run test:e2e:review`: bộ review P28 (`playwright.review.config.ts`); `p28-shots`, `p28-electron` ghi ảnh và số đo vào `docs/reports/p28/evidence/`, `p28-gate` là cổng nghiệm thu

Spec trong `tests/e2e/evidence/` và `whisper-dev.spec.ts` tự bỏ qua nếu thiếu điều kiện; bảng điều kiện ở `docs/phat-trien.md` mục "Kiểm thử".

## Cấu trúc

```text
src/          renderer: screens/, recording/, transcript/, ai/, data/, events/, overlays/, shell/, popup/, desktop/, styles/
electron/     tiến trình chính: cửa sổ, quyền, whisper-server, key (Keychain), API nhà cung cấp, tray, popup họp, tách người nói
native/       tawny-helper (Swift): âm thanh của máy, lịch macOS, app đang dùng micro
scripts/      whisper, build helper, tải model, kiểm bản đóng gói, icon
tests/unit/   Vitest        tests/e2e/   Playwright (electron/, evidence/, review/, recording/, ai/…)
docs/         spec/ (gốc), desktop.md, báo cáo và evidence theo pha (p*/t*-evidence/, reports/)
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

## Chạy qua claude-bridge

Phiên claude-bridge chặn một số lệnh (ghi nhận 2026-10, T115/T177/T185). Đừng thử lại, dùng lệnh thay:

| Bị chặn | Dùng thay |
| --- | --- |
| `npx playwright test <spec>` | `npm run test:e2e -- <spec>` |
| `ENV=x npm run …` | flag npm: `npm run test:e2e --t115_shot=before -- <spec>` (spec đọc `npm_config_*`) |
| `npm run electron:build` | `npx tsc -p electron` rồi `npm run build` |
| `git fetch/merge/cherry-pick`, `git checkout <rev> -- path`, `git restore --source` | lấy file từ branch khác bằng `git show <rev>:path` rồi ghi lại (file nhị phân không chép được) |
| `rm`, `git rm` | đề xuất `{"type":"run","command":"git rm …"}` cho chủ máy duyệt |
| `npm install`, thêm dependency | đề xuất `{"type":"run"}`; `node_modules` của worktree là symlink sang checkout chính |
| `git grep 'A\|B'` | `git grep -e A -e B` |
| `ls`, `cat`, pipe qua `head`/`grep` sau lệnh test, `python3 -` heredoc | dùng tool Read/Grep/Glob |

- Đường dẫn inbox `~/Library/Application Support/claude-bridge/inbox/...` không đọc được qua Bash, và Read không liệt kê thư mục: xin chủ máy tên file ảnh/frame chính xác.
- GA-17 (`tests/e2e/recording/during.spec.ts`, meter > 0.3) chập chờn với 4 worker: chạy lại với `--workers=1`. GA-08 (`precheck.spec.ts`) đôi khi xuống ~0.29: chạy riêng spec đó.
- Spec Electron headed thấy con trỏ thật: kiểm frame thì bỏ qua transition `background-color` do hover.
