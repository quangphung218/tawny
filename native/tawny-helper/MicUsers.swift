// mic-users: app nào đang thu micro, đọc từ danh sách process object của Core Audio (macOS 14+).
// Chỉ dùng kAudioProcessPropertyIsRunningInput, không dùng kAudioProcessPropertyDevices: phạm vi Input của
// thuộc tính đó trả sai thiết bị khi app đổi micro giữa chừng (https://developer.apple.com/forums/thread/748257).
// Không cần quyền nào: chỉ đọc trạng thái, không thu âm thanh.
// Tài liệu: https://developer.apple.com/documentation/coreaudio/kaudiohardwarepropertyprocessobjectlist
import AppKit
import CoreAudio
import Foundation

@available(macOS 14.0, *)
enum MicUsers {
  struct App: Equatable {
    let pid: pid_t
    let bundleId: String
    let name: String
  }

  // Ngoài listener vẫn quét lại định kỳ, phòng khi Core Audio không báo đổi
  static let POLL_SECONDS = 2.0

  private static let system = AudioObjectID(kAudioObjectSystemObject)
  private static var watched = Set<AudioObjectID>()
  private static var last: [App]?
  private static var keep: [AnyObject] = []

  static func processObjects() -> [AudioObjectID] {
    var addr = globalAddress(kAudioHardwarePropertyProcessObjectList)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(system, &addr, 0, nil, &size) == noErr, size > 0 else { return [] }
    var ids = [AudioObjectID](repeating: AudioObjectID(kAudioObjectUnknown), count: Int(size) / MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(system, &addr, 0, nil, &size, &ids) == noErr else { return [] }
    return Array(ids.prefix(Int(size) / MemoryLayout<AudioObjectID>.size))
  }

  static func runningInput(_ obj: AudioObjectID) -> Bool {
    var addr = globalAddress(kAudioProcessPropertyIsRunningInput)
    var value: UInt32 = 0
    var size = UInt32(MemoryLayout<UInt32>.size)
    return AudioObjectGetPropertyData(obj, &addr, 0, nil, &size, &value) == noErr && value != 0
  }

  static func pid(_ obj: AudioObjectID) -> pid_t? {
    var addr = globalAddress(kAudioProcessPropertyPID)
    var value: pid_t = -1
    var size = UInt32(MemoryLayout<pid_t>.size)
    return AudioObjectGetPropertyData(obj, &addr, 0, nil, &size, &value) == noErr && value > 0 ? value : nil
  }

  static func bundleId(_ obj: AudioObjectID) -> String {
    var addr = globalAddress(kAudioProcessPropertyBundleID)
    var ref: Unmanaged<CFString>?
    var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    guard AudioObjectGetPropertyData(obj, &addr, 0, nil, &size, &ref) == noErr, let ref else { return "" }
    return ref.takeRetainedValue() as String
  }

  static func name(_ pid: pid_t, _ bundleId: String) -> String {
    if let n = NSRunningApplication(processIdentifier: pid)?.localizedName, !n.isEmpty { return n }
    var buf = [CChar](repeating: 0, count: 256)
    if proc_name(pid, &buf, UInt32(buf.count)) > 0 { return String(cString: buf) }
    return bundleId
  }

  /** Các process đang chạy input, sắp theo pid; bỏ chính helper. */
  static func scan() -> [App] {
    processObjects().compactMap { obj -> App? in
      guard runningInput(obj), let p = pid(obj), p != getpid() else { return nil }
      let b = bundleId(obj)
      return App(pid: p, bundleId: b, name: name(p, b))
    }.sorted { $0.pid < $1.pid }
  }

  static func emitApps(_ apps: [App]) {
    let obj: [String: Any] = ["apps": apps.map { ["pid": Int($0.pid), "bundleId": $0.bundleId, "name": $0.name] }]
    guard let data = try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes]) else { return }
    var line = Array(data); line.append(0x0A)
    if !writeAll(STDOUT_FILENO, line, line.count) { exit(0) }
  }

  /** Quét lại; danh sách khác lần trước thì in. Chỉ gọi trên main queue. */
  static func refresh() {
    let objs = processObjects()
    for obj in objs where !watched.contains(obj) {
      var addr = globalAddress(kAudioProcessPropertyIsRunningInput)
      if AudioObjectAddPropertyListenerBlock(obj, &addr, .main, { _, _ in refresh() }) == noErr { watched.insert(obj) }
    }
    // Process đã thoát thì object biến mất cùng listener
    watched.formIntersection(objs)
    let apps = scan()
    if apps != last { last = apps; emitApps(apps) }
  }

  /** `mic-users`: in 1 dòng rồi thoát. `--watch`: in ngay, rồi mỗi lần đổi; dừng khi SIGTERM/SIGINT, stdin hay stdout đóng. */
  static func run(_ args: [String]) -> Never {
    guard args.contains("--watch") else { emitApps(scan()); exit(0) }
    signal(SIGPIPE, SIG_IGN)
    for sig in [SIGTERM, SIGINT] {
      signal(sig, SIG_IGN)
      let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
      source.setEventHandler { exit(0) }
      source.resume()
      keep.append(source)
    }
    Thread.detachNewThread {
      var buf = [UInt8](repeating: 0, count: 256)
      while true {
        let n = read(STDIN_FILENO, &buf, buf.count)
        if n > 0 || (n < 0 && errno == EINTR) { continue }
        DispatchQueue.main.async { exit(0) }
        return
      }
    }
    var addr = globalAddress(kAudioHardwarePropertyProcessObjectList)
    _ = AudioObjectAddPropertyListenerBlock(system, &addr, .main) { _, _ in refresh() }
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + POLL_SECONDS, repeating: POLL_SECONDS)
    timer.setEventHandler { refresh() }
    timer.resume()
    keep.append(timer)
    DispatchQueue.main.async { refresh() }
    dispatchMain()
  }
}
