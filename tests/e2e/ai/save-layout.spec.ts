import { test } from '@playwright/test';
import { connectPickSave, expectFrameIntact, fakeCloudDesktop, fakeModelEndpoints, isCloud, PROVIDERS } from './frame';
import { openApp } from './helpers';

/* T101: Lưu cấu hình ở màn Model AI không được làm vỡ khung app desktop (thanh bên và vùng nội dung cao bằng cửa sổ, trang không cuộn).
   Select ẩn của ô Model (core/select.ts) từng lấy khung là cả trang, làm trang cao hơn cửa sổ; focus vào nó (bấm nhãn "Model")
   cuộn cả khung app lên, đúng như ảnh lỗi ở bản đóng gói sau khi Lưu Gemini. Bản sửa ở src/styles/states.css. */

test.use({ viewport: { width: 1280, height: 800 } });

for (const p of PROVIDERS) {
  test(`T101 ${p.name}: kết nối, chọn model rồi Lưu, khung app vẫn phủ đủ cửa sổ`, async ({ page }) => {
    if (isCloud(p.id)) await fakeCloudDesktop(page);
    await openApp(page, { settings: { privacy: { localOnly: false } } });
    await fakeModelEndpoints(page, p);
    await connectPickSave(page, p);
    await expectFrameIntact(page);
  });
}
