// events: đọc lịch trên máy bằng EventKit (quyền "Toàn quyền truy cập" lịch từ macOS 14; macOS 13 dùng quyền lịch cũ).
// Quyền tính cho app chịu trách nhiệm (Tawny.app, cần NSCalendarsFullAccessUsageDescription, NSCalendarsUsageDescription
// cho macOS 13, và entitlement com.apple.security.personal-information.calendars khi bật hardened runtime).
// Tài liệu: https://developer.apple.com/documentation/technotes/tn3152-migrating-to-the-latest-calendar-access-levels
import EventKit
import Foundation

enum CalendarEvents {
  /** Đọc được sự kiện: fullAccess từ macOS 14, authorized trên macOS 13. */
  static func canRead(_ st: EKAuthorizationStatus) -> Bool {
    if #available(macOS 14.0, *) { return st == .fullAccess }
    return st == .authorized
  }

  /** granted: đọc được; prompt: chưa hỏi; denied: bị từ chối, bị hạn chế hoặc chỉ cho ghi. */
  static func statusName(_ st: EKAuthorizationStatus) -> String {
    if canRead(st) { return "granted" }
    return st == .notDetermined ? "prompt" : "denied"
  }

  /** Hỏi quyền đọc lịch (macOS hiện hộp xin quyền), chờ tới khi người dùng chọn. */
  static func requestAccess(_ store: EKEventStore) {
    let done = DispatchSemaphore(value: 0)
    if #available(macOS 14.0, *) {
      store.requestFullAccessToEvents { _, _ in done.signal() }
    } else {
      store.requestAccess(to: .event) { _, _ in done.signal() }
    }
    done.wait()
  }

  static func emitJSON(_ obj: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes]) else { return }
    var line = Array(data); line.append(0x0A)
    writeAll(STDOUT_FILENO, line, line.count)
  }

  static func value(_ args: [String], _ name: String) -> String? {
    guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
    return args[i + 1]
  }

  static func parseDate(_ s: String?) -> Date? {
    guard let s else { return nil }
    let f = ISO8601DateFormatter()
    if let d = f.date(from: s) { return d }
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f.date(from: s)
  }

  /** `events --status`: chỉ báo trạng thái quyền, không hỏi. Có quyền thì kèm số lịch. */
  static func status() -> Int32 {
    let st = EKEventStore.authorizationStatus(for: .event)
    var out: [String: Any] = ["ok": true, "status": statusName(st)]
    if canRead(st) { out["calendars"] = EKEventStore().calendars(for: .event).count }
    emitJSON(out)
    return 0
  }

  /** `events --from <ISO> --to <ISO>`: chưa hỏi quyền thì hỏi (macOS hiện hộp xin quyền), rồi in sự kiện trong khoảng. */
  static func fetch(_ args: [String]) -> Int32 {
    guard let from = parseDate(value(args, "--from")), let to = parseDate(value(args, "--to")), from < to else {
      emitJSON(["ok": false, "kind": "error", "detail": "Cần --from và --to dạng ISO 8601, --from trước --to"])
      return 0
    }
    let store = EKEventStore()
    if EKEventStore.authorizationStatus(for: .event) == .notDetermined { requestAccess(store) }
    let st = EKEventStore.authorizationStatus(for: .event)
    guard canRead(st) else {
      emitJSON(["ok": false, "kind": "denied", "detail": "macOS chưa cho phép đọc lịch (trạng thái \(st.rawValue))"])
      return 0
    }
    let calendars = store.calendars(for: .event)
    let iso = ISO8601DateFormatter()
    let events = store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: calendars))
      .sorted { $0.startDate < $1.startDate }
      .map { ev -> [String: Any] in
        var out: [String: Any] = [
          "id": ev.calendarItemExternalIdentifier ?? ev.calendarItemIdentifier,
          "title": ev.title ?? "",
          "start": iso.string(from: ev.startDate),
          "end": iso.string(from: ev.endDate),
          "allDay": ev.isAllDay,
          "calendar": ev.calendar?.title ?? "",
          "url": ev.url?.absoluteString ?? "",
          "location": ev.location ?? "",
          "notes": ev.notes ?? "",
          "attendees": (ev.attendees ?? []).filter { !$0.isCurrentUser }.compactMap { $0.name }.filter { !$0.isEmpty },
        ]
        // Giờ gốc của lần này trong chuỗi lặp: mọi lần dùng chung id, và lần đã dời giờ vẫn giữ giờ gốc
        if ev.hasRecurrenceRules || ev.isDetached, let at = ev.occurrenceDate { out["occurrence"] = iso.string(from: at) }
        return out
      }
    emitJSON(["ok": true, "calendars": calendars.count, "events": events])
    return 0
  }

  static func run(_ args: [String]) -> Int32 {
    args.contains("--status") ? status() : fetch(args)
  }
}
