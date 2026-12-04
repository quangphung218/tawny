import type { AreaShape } from '../types';

/* Chữ tiếng Việt, vùng "media": ảnh, ảnh chụp màn hình và sơ đồ trong ghi chú (#58, src/media). Đủ key như ../en/media.ts. */
const vi: AreaShape<'media'> = {
  'menu.insert': 'Chèn ảnh…',
  'add.saved': 'Đã thêm ảnh vào ghi chú.',
  'add.type': 'Chỉ thêm được ảnh PNG và JPEG.',
  'add.fail': 'Không đọc được ảnh này.',
  'preview.label': 'Ảnh và sơ đồ trong ghi chú',
  'preview.missing': 'Không tìm thấy ảnh trên máy này.',
  'diagram.label': 'Sơ đồ',
  'diagram.fail': 'Không vẽ được sơ đồ này.',
  'shot.button': 'Chụp màn hình',
  'shot.title': 'Chụp màn hình và gắn vào thời điểm này của bản ghi',
  'shot.saved': 'Đã lưu ảnh chụp màn hình lúc {time}.',
  'shot.fail': 'Không chụp được màn hình.',
  'shot.caption': 'Ảnh chụp {time}',
  'shot.label': 'Ảnh chụp',
  'shot.open': 'Ảnh chụp lúc {time}',
  'caption.default': 'ảnh',
  'settings.title': 'Ảnh trong ghi chú',
  'settings.hint': '{count} ảnh · {size}. Ảnh bị xoá khi không còn ghi chú nào dùng.',
  'settings.clear': 'Xoá ảnh',
  'clear.title': 'Xoá mọi ảnh?',
  'clear.text': 'Ảnh và ảnh chụp màn hình trong mọi ghi chú bị xoá khỏi máy. Đường dẫn ảnh trong chữ ghi chú vẫn giữ.',
  'clear.ok': 'Xoá ảnh',
  'clear.done': 'Đã xoá ảnh.',
  'export.zip': 'Markdown kèm ảnh (.zip)',
  'export.zipDownloading': 'Đang tải ghi chú kèm ảnh…',
  'export.noImages': 'Ghi chú này không có ảnh',
};
export default vi;
