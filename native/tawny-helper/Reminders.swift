// reminders: việc cần làm trong app Lời nhắc qua EventKit (macOS 14: "Toàn quyền truy cập"; macOS 13: quyền Lời nhắc cũ).
// Quyền tính cho Tawny.app (NSRemindersFullAccessUsageDescription, NSRemindersUsageDescription cho macOS 13). Hardened runtime dùng
// chung entitlement com.apple.security.personal-information.calendars với lịch, không có entitlement riêng cho Lời nhắc.
// Chỉ --ask hỏi quyền. Luật "chỉ đụng lời nhắc của Tawny" nằm ở RemindersRules.swift.
import EventKit
import Foundation

extension EKReminder: ReminderRecord {
  var markURL: URL? { url }
  var createdAt: Date? { creationDate }

  func change(title: String?, due: ReminderOp.Due, done: Bool?) {
    if let title { self.title = title }
    switch due {
    case .keep: break
    case .clear: dueDateComponents = nil
    case .day(let d): dueDateComponents = d
    }
    if let done, done != isCompleted { isCompleted = done }
  }
}

struct EventKitReminders: ReminderBackend {
  static let defaultList = "Tawny"
  let store: EKEventStore

  var writable: [EKCalendar] { store.calendars(for: .reminder).filter { $0.allowsContentModifications } }

  /** Danh sách theo id; rỗng thì danh sách "Tawny", chưa có thì tạo */
  func list(_ id: String) throws -> EKCalendar {
    if !id.isEmpty {
      guard let c = writable.first(where: { $0.calendarIdentifier == id }) else { throw ReminderListMissing() }
      return c
    }
    if let c = writable.first(where: { $0.title == Self.defaultList }) { return c }
    guard let source = store.defaultCalendarForNewReminders()?.source else { throw ReminderListMissing() }
    let c = EKCalendar(for: .reminder, eventStore: store)
    c.title = Self.defaultList
    c.source = source
    try store.saveCalendar(c, commit: true)
    return c
  }

  func create(list id: String, url: URL, notes: String) throws -> EKReminder {
    let calendar = try list(id)
    let r = EKReminder(eventStore: store)
    r.calendar = calendar
    r.url = url
    if !notes.isEmpty { r.notes = notes }
    return r
  }

  func save(_ r: EKReminder) throws { try store.save(r, commit: true) }
  func remove(_ r: EKReminder) throws { try store.remove(r, commit: true) }
}

enum Reminders {
  static let fetchTimeout = 60.0

  static func emitJSON(_ obj: [String: Any]) -> Int32 { CalendarEvents.emitJSON(obj); return 0 }
  static func fail(_ kind: String, _ detail: String) -> Int32 { emitJSON(["ok": false, "kind": kind, "detail": detail]) }

  static func status() -> Int32 {
    emitJSON(["ok": true, "status": CalendarEvents.statusName(EKEventStore.authorizationStatus(for: .reminder))])
  }

  /** Chưa hỏi thì macOS hiện hộp xin quyền, chờ tới khi người dùng chọn, rồi in trạng thái */
  static func ask() -> Int32 {
    if EKEventStore.authorizationStatus(for: .reminder) == .notDetermined {
      let store = EKEventStore()
      let done = DispatchSemaphore(value: 0)
      if #available(macOS 14.0, *) {
        store.requestFullAccessToReminders { _, _ in done.signal() }
      } else {
        store.requestAccess(to: .reminder) { _, _ in done.signal() }
      }
      done.wait()
    }
    return status()
  }

  /** Mọi lời nhắc. nil khi EventKit không đọc được hay quá giờ: khác với danh sách rỗng */
  static func fetchAll(_ store: EKEventStore) -> [EKReminder]? {
    let done = DispatchSemaphore(value: 0)
    var out: [EKReminder]?
    store.fetchReminders(matching: store.predicateForReminders(in: nil)) { out = $0; done.signal() }
    return done.wait(timeout: .now() + fetchTimeout) == .success ? out : nil
  }

  /** Mở kho khi đã có quyền và có ít nhất một danh sách (chưa có danh sách nào: tài khoản chưa tải xong) */
  static func open(_ use: (EventKitReminders, [EKReminder]) -> Int32) -> Int32 {
    let st = EKEventStore.authorizationStatus(for: .reminder)
    guard CalendarEvents.canRead(st) else { return fail("denied", "macOS chưa cho phép dùng Lời nhắc (trạng thái \(st.rawValue))") }
    let backend = EventKitReminders(store: EKEventStore())
    guard !backend.store.calendars(for: .reminder).isEmpty else { return fail("error", "Chưa có danh sách lời nhắc nào") }
    guard let all = fetchAll(backend.store) else { return fail("error", "Không đọc được Lời nhắc") }
    return use(backend, all)
  }

  /** Các danh sách ghi được và lời nhắc của Tawny; không in lời nhắc khác của người dùng */
  static func read() -> Int32 {
    open { backend, all in
      let items = ReminderRules.owned(all).map { key, r -> [String: Any] in
        ["key": key, "note": ReminderMark.parse(r.url)?.note ?? "", "title": r.title ?? "", "due": ReminderDay.text(r.dueDateComponents), "done": r.isCompleted]
      }
      return emitJSON(["ok": true, "lists": backend.writable.map { ["id": $0.calendarIdentifier, "title": $0.title] }, "items": items])
    }
  }

  /** Đọc yêu cầu JSON ở stdin. Sai dạng thì dừng trước khi mở EventKit */
  static func apply() -> Int32 {
    guard let req = ReminderRequest(FileHandle.standardInput.readDataToEndOfFile()) else { return fail("error", "Yêu cầu không đúng dạng") }
    return open { backend, all in emitJSON(["ok": true, "results": ReminderRules.apply(req, all: all, backend: backend)]) }
  }

  static func run(_ args: [String]) -> Int32? {
    switch args.first {
    case "--probe": return emitJSON(["ok": true])
    case "--status": return status()
    case "--ask": return ask()
    case "--read": return read()
    case "--apply": return apply()
    default: return nil
    }
  }
}
