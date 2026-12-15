import Foundation
import Vision

/* tawny-helper ocr (#265): đọc chữ trong một ảnh PNG/JPEG bằng Apple Vision, ngay trên máy.
   Ảnh vào qua stdin (không có file tạm nào trên đĩa), kết quả là một dòng JSON ra stdout. */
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
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard !data.isEmpty else { emit(stdout: ["ok": false, "kind": "error", "detail": "stdin không có ảnh"]); return 1 }
    let request = makeRequest()
    do {
      try VNImageRequestHandler(data: data, options: [:]).perform([request])
    } catch {
      emit(stdout: ["ok": false, "kind": "error", "detail": error.localizedDescription])
      return 1
    }
    // Vision trả các dòng theo thứ tự đọc; mỗi observation là một dòng chữ
    let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
    emit(stdout: ["ok": true, "text": lines.joined(separator: "\n")])
    return 0
  }
}
