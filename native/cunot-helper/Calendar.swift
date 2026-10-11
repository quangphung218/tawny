// events: đọc lịch trên máy bằng EventKit (quyền "Toàn quyền truy cập" lịch, macOS 14+).
// Quyền tính cho app chịu trách nhiệm (CuNot.app, cần NSCalendarsFullAccessUsageDescription và entitlement
// com.apple.security.personal-information.calendars khi bật hardened runtime).
// Tài liệu: https://developer.apple.com/documentation/technotes/tn3152-migrating-to-the-latest-calendar-access-levels
import EventKit
import Foundation

enum CalendarEvents {
  /** granted: đọc được; prompt: chưa hỏi; denied: bị từ chối, bị hạn chế hoặc chỉ cho ghi. */
  static func statusName(_ st: EKAuthorizationStatus) -> String {
    switch st {
    case .fullAccess: return "granted"
    case .notDetermined: return "prompt"
    default: return "denied"
    }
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
    if st == .fullAccess { out["calendars"] = EKEventStore().calendars(for: .event).count }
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
    if EKEventStore.authorizationStatus(for: .event) == .notDetermined {
      let done = DispatchSemaphore(value: 0)
      store.requestFullAccessToEvents { _, _ in done.signal() }
      done.wait()
    }
    let st = EKEventStore.authorizationStatus(for: .event)
    guard st == .fullAccess else {
      emitJSON(["ok": false, "kind": "denied", "detail": "macOS chưa cho phép đọc lịch (trạng thái \(st.rawValue))"])
      return 0
    }
    let calendars = store.calendars(for: .event)
    let iso = ISO8601DateFormatter()
    let events = store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: calendars))
      .sorted { $0.startDate < $1.startDate }
      .map { ev -> [String: Any] in
        [
          "id": ev.calendarItemExternalIdentifier ?? ev.calendarItemIdentifier,
          "title": ev.title ?? "",
          "start": iso.string(from: ev.startDate),
          "end": iso.string(from: ev.endDate),
          "allDay": ev.isAllDay,
          "calendar": ev.calendar?.title ?? "",
          "attendees": (ev.attendees ?? []).compactMap { $0.name }.filter { !$0.isEmpty },
        ]
      }
    emitJSON(["ok": true, "calendars": calendars.count, "events": events])
    return 0
  }

  static func run(_ args: [String]) -> Int32 {
    args.contains("--status") ? status() : fetch(args)
  }
}
