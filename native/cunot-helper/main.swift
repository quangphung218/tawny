// cunot-helper: tiến trình con của CuNot.app cho các việc cần API macOS gốc.
// Build: node scripts/build-native.mjs (swiftc, arm64, macOS 14.2) → resources/native/cunot-helper.
//
//   cunot-helper audio-tap --probe   in 1 dòng JSON ra stdout: {"ok":true} hoặc {"ok":false,"kind":…,"detail":…}
//   cunot-helper audio-tap           ghi PCM float32 LE mono 48000 Hz ra stdout, trạng thái/lỗi JSON từng dòng ra stderr
//   cunot-helper events --status     in 1 dòng JSON trạng thái quyền lịch, không hỏi: {"ok":true,"status":"granted|prompt|denied","calendars"?:n}
//   cunot-helper events --from <ISO> --to <ISO>
//                                    chưa hỏi thì xin quyền lịch, in 1 dòng JSON {"ok":true,"calendars":n,"events":[…]}
//                                    hoặc {"ok":false,"kind":"denied|error","detail":…}
//   cunot-helper mic-users [--watch] in 1 dòng JSON {"apps":[{"pid":…,"bundleId":…,"name":…}]} các app đang thu micro;
//                                    --watch: in ngay rồi mỗi lần danh sách đổi, tới khi SIGTERM/SIGINT hoặc stdin đóng
import Foundation

let args = Array(CommandLine.arguments.dropFirst())

func supportsTaps() -> Bool {
  ProcessInfo.processInfo.isOperatingSystemAtLeast(OperatingSystemVersion(majorVersion: 14, minorVersion: 2, patchVersion: 0))
}

switch args.first {
case "audio-tap":
  let probe = args.dropFirst().contains("--probe")
  guard supportsTaps(), #available(macOS 14.2, *) else {
    let detail = "Core Audio tap cần macOS 14.2 trở lên (máy đang chạy \(ProcessInfo.processInfo.operatingSystemVersionString))"
    if probe { emit(stdout: ["ok": false, "kind": "unsupported", "detail": detail]); exit(0) }
    emit(stderr: ["event": "error", "kind": "unsupported", "detail": detail])
    exit(1)
  }
  if probe { exit(AudioTap.probe()) }
  AudioTap.run()
case "events":
  exit(CalendarEvents.run(Array(args.dropFirst())))
case "mic-users":
  MicUsers.run(Array(args.dropFirst()))
default:
  FileHandle.standardError.write("Cách dùng: cunot-helper audio-tap [--probe] | events --status | events --from <ISO> --to <ISO> | mic-users [--watch]\n".data(using: .utf8)!)
  exit(64)
}
