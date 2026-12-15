// Luật của lệnh reminders, không dùng EventKit để test được mà không chạm Lời nhắc thật (tests/unit/reminders-swift.test.ts).
// Lời nhắc của Tawny mang dấu trong url: tawny://note/<id ghi chú>?task=<khoá>. Chỉ lời nhắc có đúng dấu mới được đọc, sửa, xoá.
import Foundation

enum ReminderMark {
  static func isKey(_ s: String) -> Bool { s.range(of: "^r[0-9a-f]{32}\\z", options: .regularExpression) != nil }
  static func isNote(_ s: String) -> Bool { s.range(of: "^[A-Za-z0-9_-]{1,64}\\z", options: .regularExpression) != nil }

  static func url(note: String, key: String) -> URL? {
    isKey(key) && isNote(note) ? URL(string: "tawny://note/\(note)?task=\(key)") : nil
  }

  static func parse(_ url: URL?) -> (note: String, key: String)? {
    guard let url, url.scheme == "tawny", url.host == "note",
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
      let key = items.first(where: { $0.name == "task" })?.value, isKey(key) else { return nil }
    let note = String(url.path.dropFirst())
    return isNote(note) ? (note, key) : nil
  }
}

enum ReminderDay {
  /** "2026-12-10" thành ngày không kèm giờ và múi giờ; ngày không có thật thì nil */
  static func parse(_ s: String) -> DateComponents? {
    guard s.range(of: "^[0-9]{4}-[0-9]{2}-[0-9]{2}\\z", options: .regularExpression) != nil else { return nil }
    let p = s.split(separator: "-").compactMap { Int($0) }
    let c = DateComponents(calendar: Calendar(identifier: .gregorian), year: p[0], month: p[1], day: p[2])
    return c.isValidDate ? c : nil
  }

  static func text(_ c: DateComponents?) -> String {
    guard let c, let y = c.year, let m = c.month, let d = c.day else { return "" }
    return String(format: "%04d-%02d-%02d", y, m, d)
  }
}

struct ReminderOp {
  enum Kind: String { case add, update, remove }
  /** keep: không đổi hạn */
  enum Due { case keep, clear, day(DateComponents) }
  var kind: Kind
  var key: String
  var note = ""
  var title: String?
  var notes = ""
  var due = Due.keep
  var done: Bool?

  /** Một mục trong "ops"; sai dạng thì nil */
  init?(_ o: [String: Any]) {
    guard let k = (o["op"] as? String).flatMap(Kind.init(rawValue:)), let key = o["key"] as? String, ReminderMark.isKey(key) else { return nil }
    kind = k; self.key = key
    if let v = o["title"] { guard let s = v as? String, !s.isEmpty else { return nil }; title = s }
    if let v = o["done"] { guard let b = v as? Bool else { return nil }; done = b }
    if let v = o["due"] {
      guard let s = v as? String else { return nil }
      if s.isEmpty { due = .clear } else { guard let d = ReminderDay.parse(s) else { return nil }; due = .day(d) }
    }
    notes = o["notes"] as? String ?? ""
    note = o["note"] as? String ?? ""
    if k == .add && (title == nil || !ReminderMark.isNote(note)) { return nil }
  }
}

struct ReminderRequest {
  var list: String
  var ops: [ReminderOp]
  /** Khoá của các mục sai dạng: báo lỗi từng mục, không chạy, mục khác vẫn chạy */
  var bad: [String]

  /** {"list":"<id hoặc rỗng>","ops":[…]} */
  init?(_ data: Data) {
    guard let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let list = o["list"] as? String,
      let raw = o["ops"] as? [[String: Any]] else { return nil }
    self.list = list
    ops = raw.compactMap(ReminderOp.init)
    bad = raw.filter { ReminderOp($0) == nil }.map { $0["key"] as? String ?? "" }
  }
}

protocol ReminderRecord: AnyObject {
  var markURL: URL? { get }
  var createdAt: Date? { get }
  func change(title: String?, due: ReminderOp.Due, done: Bool?)
}

/** Danh sách người dùng chọn không còn, hay không ghi được */
struct ReminderListMissing: Error {}

protocol ReminderBackend {
  associatedtype Record: ReminderRecord
  func create(list: String, url: URL, notes: String) throws -> Record
  func save(_ r: Record) throws
  func remove(_ r: Record) throws
}

enum ReminderRules {
  /** Lời nhắc của Tawny theo khoá. Người dùng nhân bản một lời nhắc thì bản tạo trước là của Tawny, bản sau không bị đụng tới. */
  static func owned<R: ReminderRecord>(_ all: [R]) -> [String: R] {
    var out: [String: R] = [:]
    for r in all {
      guard let m = ReminderMark.parse(r.markURL) else { continue }
      if let old = out[m.key], (old.createdAt ?? .distantPast) <= (r.createdAt ?? .distantPast) { continue }
      out[m.key] = r
    }
    return out
  }

  /** add: đã có khoá thì không tạo nữa ("existed"). update, remove: không thấy khoá thì "missing". */
  static func apply<B: ReminderBackend>(_ req: ReminderRequest, all: [B.Record], backend: B) -> [[String: Any]] {
    var mine = owned(all)
    return req.bad.map { ["key": $0, "ok": false, "kind": "error"] } + req.ops.map { op in
      do {
        switch op.kind {
        case .add:
          if mine[op.key] != nil { return ["key": op.key, "ok": true, "existed": true] }
          guard let url = ReminderMark.url(note: op.note, key: op.key) else { return ["key": op.key, "ok": false, "kind": "error"] }
          let r = try backend.create(list: req.list, url: url, notes: op.notes)
          r.change(title: op.title, due: op.due, done: op.done)
          try backend.save(r)
          mine[op.key] = r
        case .update:
          guard let r = mine[op.key] else { return ["key": op.key, "ok": false, "kind": "missing"] }
          r.change(title: op.title, due: op.due, done: op.done)
          try backend.save(r)
        case .remove:
          guard let r = mine[op.key] else { return ["key": op.key, "ok": false, "kind": "missing"] }
          try backend.remove(r)
          mine[op.key] = nil
        }
        return ["key": op.key, "ok": true]
      } catch is ReminderListMissing {
        return ["key": op.key, "ok": false, "kind": "list"]
      } catch {
        return ["key": op.key, "ok": false, "kind": "error", "detail": error.localizedDescription]
      }
    }
  }
}
