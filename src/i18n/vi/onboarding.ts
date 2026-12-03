import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "onboarding". Đủ key như ../en/onboarding.ts (thiếu hay thừa key là lỗi TypeScript). */
const vi: AreaShape<'onboarding'> = {
  step: 'Bước {n} / 2',
  hello: 'Xin chào, mình là Tawny!',
  lead: 'Họp xong là có ghi chú, không phải ngồi chép lại.',
  valueLabel: 'Tawny giúp bạn thế nào',
  'value.record': 'Ghi âm',
  'value.recordDesc': 'Bạn chỉ cần nghe và gõ vài ý',
  'value.summary': 'Tóm tắt',
  'value.summaryDesc': 'Có quyết định và việc cần làm sau vài giây',
  'value.tasks': 'Theo dõi việc',
  'value.tasksDesc': 'Mọi việc gom về một chỗ',
  nameLabel: 'Mình nên gọi bạn là gì?',
  optional: '(không bắt buộc)',
  namePlaceholder: 'Ví dụ: Tuấn Anh',
  continue: 'Tiếp tục',
  dataTitle: 'Dữ liệu của bạn ở đâu',
  dataLead: 'Đọc nhanh 7 điều trước khi bắt đầu ghi âm.',
  policyLabel: 'Chính sách quyền riêng tư',
  agree: '<strong>Tôi đã đọc và đồng ý</strong> với chính sách quyền riêng tư của Tawny',
  agreeHint: 'Xem lại hoặc tải về lúc nào cũng được ở Cài đặt › Quyền riêng tư.',
  agreeError: 'Tích vào ô này để bắt đầu dùng Tawny.',
  finish: 'Đồng ý và bắt đầu',
  regionLabel: 'Thiết lập lần đầu',
};
export default vi;
