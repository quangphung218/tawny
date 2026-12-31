/* File m4a/mp4/mov bị cụt (#403). Khi chỉ mục (moov) đứng trước âm thanh (mdat), trình duyệt vẫn mở được file cụt và chép phần đầu như
   thể đủ. Mỗi hộp cấp cao nhất ghi độ dài của nó: hộp dài hơn phần còn lại của file, hay không có hộp mdat nào, là file cụt. */
const FIRST = new Set(['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot']);
/** Bản ghi chia đoạn (moof/mdat) dài có nhiều hộp: dừng ở đây, coi như không cụt */
const MAX_BOXES = 5000;

/** true khi chắc chắn file cụt; file không phải mp4 thì false */
export async function mp4Cut(file: Blob): Promise<boolean> {
  let media = false;
  for (let at = 0, i = 0; i < MAX_BOXES; i++) {
    const left = file.size - at;
    if (left < 8) return i > 0 && !media;
    const v = new DataView(await file.slice(at, at + 16).arrayBuffer());
    const type = String.fromCharCode(v.getUint8(4), v.getUint8(5), v.getUint8(6), v.getUint8(7));
    if (i === 0 && !FIRST.has(type)) return false;
    // Byte thừa sau hộp cuối (không phải tên hộp): không kết luận gì từ chúng
    if (!/^[\x20-\x7e\xa9]{4}$/.test(type)) return !media;
    if (type === 'mdat') media = true;
    let size = v.getUint32(0);
    if (size === 1) { if (v.byteLength < 16) return true; size = Number(v.getBigUint64(8)); }
    if (size < 8) return !media; // 0: hộp dài tới hết file
    if (size > left) return !media || type === 'mdat' || type === 'moov' || type === 'moof';
    at += size;
  }
  return false;
}
