import Foundation
import Vision

/* tawny-helper ocr (#265): đọc chữ trong một ảnh PNG/JPEG bằng Apple Vision, ngay trên máy.
   Ảnh vào qua stdin (không có file tạm nào trên đĩa), kết quả là một dòng JSON ra stdout.
   --serve (#292): một tiến trình đọc nhiều ảnh, nên model của Vision chỉ nạp một lần. */
enum Ocr {
  /** Tiếng Việt và tiếng Anh, chỉ lấy mã mà macOS đang chạy hỗ trợ (bộ ngôn ngữ của Vision khác nhau giữa các bản macOS).
      Không có mã nào thì trả rỗng: giữ ngôn ngữ mặc định của Vision. */
  static func languages(_ request: VNRecognizeTextRequest) -> [String] {
    let supported = (try? request.supportedRecognitionLanguages()) ?? []
    return ["vi", "en"].compactMap { code in supported.first { $0 == code || $0.hasPrefix(code + "-") } }
  }

  static func makeRequest() -> VNRecognizeTextRequest {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    let langs = languages(request)
    if !langs.isEmpty { request.recognitionLanguages = langs }
    return request
  }

  static func probe() -> Int32 {
    emit(stdout: ["ok": true, "languages": languages(makeRequest()).joined(separator: ",")])
    return 0
  }

  static func run() -> Int32 {
    read(FileHandle.standardInput.readDataToEndOfFile()) ? 0 : 1
  }

  /** Ảnh lớn nhất app gửi (OCR_MAX_BYTES ở electron/ocr.ts). Độ dài lớn hơn mức này là luồng byte đã lệch. */
  static let maxBytes = 64 * 1024 * 1024

  /** In {"ok":true,"serve":true} rồi lặp: nhận 4 byte độ dài (big-endian) và chừng đó byte ảnh, trả một dòng JSON như run().
      Ảnh lỗi thì trả ok false và đọc ảnh kế tiếp. stdin đóng (app dừng helper hoặc app thoát) thì thoát 0. */
  static func serve() -> Int32 {
    emit(stdout: ["ok": true, "serve": true])
    while let head = readExact(4) {
      let size = head.reduce(0) { $0 << 8 | Int($1) }
      guard size <= maxBytes else { emit(stdout: ["ok": false, "kind": "error", "detail": "ảnh \(size) byte, quá \(maxBytes)"]); return 1 }
      guard let image = readExact(size) else { return 0 }
      // Vision để lại object autorelease sau mỗi ảnh: không có pool thì bộ nhớ tăng theo số ảnh
      autoreleasepool { _ = read(image) }
    }
    return 0
  }

  /** Đọc đúng `count` byte từ stdin; nil khi stdin đóng trước đó */
  private static func readExact(_ count: Int) -> Data? {
    var data = Data(count: count)
    let got = data.withUnsafeMutableBytes { buf -> Int in
      var off = 0
      while off < count {
        let n = Darwin.read(STDIN_FILENO, buf.baseAddress! + off, count - off)
        if n < 0 && errno == EINTR { continue }
        if n <= 0 { break }
        off += n
      }
      return off
    }
    return got == count ? data : nil
  }

  /** Đọc chữ một ảnh và in một dòng kết quả. Trả false khi ảnh lỗi. */
  private static func read(_ data: Data) -> Bool {
    guard !data.isEmpty else { emit(stdout: ["ok": false, "kind": "error", "detail": "stdin không có ảnh"]); return false }
    let request = makeRequest()
    do {
      try VNImageRequestHandler(data: data, options: [:]).perform([request])
    } catch {
      emit(stdout: ["ok": false, "kind": "error", "detail": error.localizedDescription])
      return false
    }
    // Vision trả các dòng theo thứ tự đọc; mỗi observation là một dòng chữ
    let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
    emit(stdout: ["ok": true, "text": lines.joined(separator: "\n")])
    return true
  }
}
