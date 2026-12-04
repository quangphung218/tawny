import Foundation

/** Một object JSON trên một dòng, giữ thứ tự khoá như khi viết. Giá trị: Bool, Int hoặc chuỗi. */
func jsonLine(_ pairs: KeyValuePairs<String, Any>) -> String {
  let body = pairs.map { key, value -> String in
    let v: String
    switch value {
    case let b as Bool: v = b ? "true" : "false"
    case let i as Int: v = String(i)
    default: v = jsonString(String(describing: value))
    }
    return "\(jsonString(key)):\(v)"
  }
  return "{" + body.joined(separator: ",") + "}\n"
}

func jsonString(_ s: String) -> String {
  guard let data = try? JSONSerialization.data(withJSONObject: s, options: [.fragmentsAllowed, .withoutEscapingSlashes]),
        let out = String(data: data, encoding: .utf8) else { return "\"\"" }
  return out
}

/** Ghi hết `count` byte vào fd; false khi đầu bên kia đã đóng (EPIPE) hoặc lỗi khác. */
@discardableResult
func writeAll(_ fd: Int32, _ ptr: UnsafeRawPointer, _ count: Int) -> Bool {
  var off = 0
  while off < count {
    let n = write(fd, ptr + off, count - off)
    if n < 0 { if errno == EINTR { continue }; return false }
    off += n
  }
  return true
}

func emit(stdout pairs: KeyValuePairs<String, Any>) {
  let line = Array(jsonLine(pairs).utf8)
  writeAll(STDOUT_FILENO, line, line.count)
}

func emit(stderr pairs: KeyValuePairs<String, Any>) {
  let line = Array(jsonLine(pairs).utf8)
  writeAll(STDERR_FILENO, line, line.count)
}
