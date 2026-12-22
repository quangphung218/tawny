// tawny-helper: tiến trình con của Tawny.app cho các việc cần API macOS gốc.
// Build: node scripts/build-native.mjs (swiftc, arm64, macOS 13.0) → resources/native/tawny-helper.
// API mới hơn 13.0 nằm sau #available/@available; máy cũ hơn thì lệnh con đó trả kind "unsupported".
//
//   tawny-helper audio-tap --probe   in 1 dòng JSON ra stdout: {"ok":true,"permission":"granted|prompt"} hoặc {"ok":false,"kind":…,"detail":…}
//   tawny-helper audio-tap           ghi PCM float32 LE mono 48000 Hz ra stdout, trạng thái/lỗi JSON từng dòng ra stderr
//   tawny-helper events --status     in 1 dòng JSON trạng thái quyền lịch, không hỏi: {"ok":true,"status":"granted|prompt|denied","calendars"?:n}
//   tawny-helper events --from <ISO> --to <ISO>
//                                    chưa hỏi thì xin quyền lịch, in 1 dòng JSON {"ok":true,"calendars":n,"events":[…]}
//                                    hoặc {"ok":false,"kind":"denied|error","detail":…}
//   tawny-helper mic-users [--watch] in 1 dòng JSON {"apps":[{"pid":…,"bundleId":…,"name":…}]} các app đang thu micro;
//                                    --watch: in ngay rồi mỗi lần danh sách đổi, tới khi SIGTERM/SIGINT hoặc stdin đóng.
//                                    Dưới macOS 14: in {"ok":false,"kind":"unsupported","detail":…} rồi thoát 0
//   tawny-helper decode --probe      in 1 dòng {"ok":true}: helper này có lệnh decode
//   tawny-helper decode <vào> <ra>   giải mã file âm thanh/video (AVFoundation) ra WAV 16-bit mono 16000 Hz, đọc và ghi
//                                    từng buffer (#224). stdout: 1 dòng {"ok":true,"samples":n,"channels":n} hoặc
//                                    {"ok":false,"kind":"no-audio|unsupported|error","detail":…}; stderr: tiến độ JSON
//   tawny-helper ocr --probe         in 1 dòng {"ok":true,"languages":"vi-VT,en-US"}: helper này có lệnh ocr, ngôn ngữ Vision sẽ dùng
//   tawny-helper ocr                 đọc chữ trong ảnh PNG/JPEG ở stdin (Vision, #265). stdout: 1 dòng {"ok":true,"text":"dòng 1\ndòng 2"}
//                                    hoặc {"ok":false,"kind":"error","detail":…}
//   tawny-helper ocr --serve         in {"ok":true,"serve":true}, rồi đọc nhiều ảnh trong một tiến trình (#292). stdin: mỗi ảnh là 4 byte
//                                    độ dài big-endian + ảnh; stdout: mỗi ảnh 1 dòng như `ocr`. Thoát khi stdin đóng
//   tawny-helper reminders --probe   in 1 dòng {"ok":true}: helper này có lệnh reminders (không chạm EventKit)
//   tawny-helper reminders --status  trạng thái quyền Lời nhắc, không hỏi: {"ok":true,"status":"granted|prompt|denied"}
//   tawny-helper reminders --ask     chưa hỏi thì xin quyền, rồi in như --status
//   tawny-helper reminders --read    {"ok":true,"lists":[{id,title}],"items":[{key,note,title,due,done}]}: chỉ lời nhắc do Tawny tạo
//   tawny-helper reminders --apply   stdin {"list":id,"ops":[{"op":"add|update|remove","key":…}]} → {"ok":true,"results":[{key,ok,kind?}]}
//                                    --read, --apply không hỏi quyền; lỗi: {"ok":false,"kind":"denied|error","detail":…} (#156)
import Foundation

let args = Array(CommandLine.arguments.dropFirst())

func supportsTaps() -> Bool {
  ProcessInfo.processInfo.isOperatingSystemAtLeast(OperatingSystemVersion(majorVersion: 14, minorVersion: 2, patchVersion: 0))
}

func needs(_ version: String) -> String {
  "cần macOS \(version) trở lên (máy đang chạy \(ProcessInfo.processInfo.operatingSystemVersionString))"
}

switch args.first {
case "audio-tap":
  let probe = args.dropFirst().contains("--probe")
  guard supportsTaps(), #available(macOS 14.2, *) else {
    let detail = "Core Audio tap \(needs("14.2"))"
    if probe { emit(stdout: ["ok": false, "kind": "unsupported", "detail": detail]); exit(0) }
    emit(stderr: ["event": "error", "kind": "unsupported", "detail": detail])
    exit(1)
  }
  if probe { exit(AudioTap.probe()) }
  AudioTap.run()
case "events":
  exit(CalendarEvents.run(Array(args.dropFirst())))
case "mic-users":
  guard #available(macOS 14.0, *) else {
    emit(stdout: ["ok": false, "kind": "unsupported", "detail": "Danh sách process của Core Audio \(needs("14"))"])
    exit(0)
  }
  MicUsers.run(Array(args.dropFirst()))
case "decode":
  if args.dropFirst().first == "--probe" { emit(stdout: ["ok": true]); exit(0) }
  exit(Decode.run(Array(args.dropFirst())))
case "ocr":
  switch args.dropFirst().first {
  case "--probe": exit(Ocr.probe())
  case "--serve": exit(Ocr.serve())
  default: exit(Ocr.run())
  }
case "reminders":
  if let code = Reminders.run(Array(args.dropFirst())) { exit(code) }
  fallthrough
default:
  FileHandle.standardError.write("Cách dùng: tawny-helper audio-tap [--probe] | events --status | events --from <ISO> --to <ISO> | mic-users [--watch] | decode <vào> <ra> | ocr [--probe|--serve] < ảnh | reminders --probe|--status|--ask|--read|--apply\n".data(using: .utf8)!)
  exit(64)
}
