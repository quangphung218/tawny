// audio-tap: thu âm thanh của máy bằng Core Audio process tap (macOS 14.2+), không cần quyền Ghi màn hình.
// Tap toàn hệ thống (stereo, loại trừ helper và tiến trình cha) → aggregate device riêng tư → IOProc
// → trộn về mono, đổi sang 48000 Hz → stdout. Dừng khi SIGTERM/SIGINT, stdin đóng hoặc stdout đóng.
// Tài liệu: https://developer.apple.com/documentation/coreaudio/capturing-system-audio-with-core-audio-taps
import AVFoundation
import CoreAudio
import Foundation

let OUTPUT_RATE = 48000.0

struct TapError: Error {
  let kind: String
  let detail: String
}

func check(_ status: OSStatus, _ what: String) throws {
  guard status != noErr else { return }
  throw TapError(kind: "error", detail: "\(what) lỗi OSStatus \(status)")
}

func globalAddress(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}

/** Audio object của một PID; nil khi tiến trình đó chưa từng dùng Core Audio. */
@available(macOS 14.0, *)
func processObject(pid: pid_t) -> AudioObjectID? {
  var addr = globalAddress(kAudioHardwarePropertyTranslatePIDToProcessObject)
  var qualifier = pid
  var object = AudioObjectID(kAudioObjectUnknown)
  var size = UInt32(MemoryLayout<AudioObjectID>.size)
  let status = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, UInt32(MemoryLayout<pid_t>.size), &qualifier, &size, &object)
  return status == noErr && object != kAudioObjectUnknown ? object : nil
}

enum CapturePermission { case authorized, denied, unknown }

/**
 * Quyền "thu âm thanh hệ thống" (TCC kTCCServiceAudioCapture) của app chịu trách nhiệm (Tawny.app khi helper là tiến trình con).
 * Apple không có API công khai để đọc quyền này; dùng TCCAccessPreflight như mẫu AudioCap. Không đọc được thì unknown.
 * Bị từ chối thì tap vẫn chạy nhưng chỉ nhận im lặng, nên phải kiểm trước.
 */
func capturePermission() -> CapturePermission {
  guard let handle = dlopen("/System/Library/PrivateFrameworks/TCC.framework/Versions/A/TCC", RTLD_NOW),
        let sym = dlsym(handle, "TCCAccessPreflight") else { return .unknown }
  typealias Preflight = @convention(c) (CFString, CFDictionary?) -> Int
  let preflight = unsafeBitCast(sym, to: Preflight.self)
  switch preflight("kTCCServiceAudioCapture" as CFString, nil) {
  case 0: return .authorized
  case 1: return .denied
  default: return .unknown
  }
}

let PERMISSION_DENIED = "macOS chưa cho phép thu âm thanh hệ thống (Quyền riêng tư và bảo mật › Ghi màn hình và âm thanh hệ thống)"

/** Trộn mọi kênh của AudioBufferList float32 (xen kẽ hay tách kênh) về mono. */
func downmix(_ list: UnsafePointer<AudioBufferList>) -> [Float] {
  let buffers = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: list))
  var frames = Int.max
  var channels = 0
  for b in buffers where b.mData != nil && b.mNumberChannels > 0 {
    frames = min(frames, Int(b.mDataByteSize) / (MemoryLayout<Float>.size * Int(b.mNumberChannels)))
    channels += Int(b.mNumberChannels)
  }
  guard channels > 0, frames > 0, frames != Int.max else { return [] }
  var mono = [Float](repeating: 0, count: frames)
  for b in buffers where b.mData != nil && b.mNumberChannels > 0 {
    let ch = Int(b.mNumberChannels)
    let src = b.mData!.assumingMemoryBound(to: Float.self)
    for i in 0..<frames { for c in 0..<ch { mono[i] += src[i * ch + c] } }
  }
  let scale = 1 / Float(channels)
  for i in 0..<frames { mono[i] *= scale }
  return mono
}

/** Đổi tần số lấy mẫu mono float32 sang 48000 Hz, giữ trạng thái giữa các lần gọi (dòng liên tục). */
final class Resampler {
  private let input: AVAudioFormat
  private let output: AVAudioFormat
  private let converter: AVAudioConverter

  init?(from rate: Double) {
    guard let i = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false),
          let o = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: OUTPUT_RATE, channels: 1, interleaved: false),
          let c = AVAudioConverter(from: i, to: o) else { return nil }
    input = i; output = o; converter = c
  }

  func convert(_ samples: [Float]) -> [Float] {
    guard !samples.isEmpty,
          let src = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: AVAudioFrameCount(samples.count)),
          let dst = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: AVAudioFrameCount(Double(samples.count) * OUTPUT_RATE / input.sampleRate) + 64)
    else { return [] }
    src.frameLength = AVAudioFrameCount(samples.count)
    let channel = src.floatChannelData![0]
    for (i, s) in samples.enumerated() { channel[i] = s }
    var fed = false
    var error: NSError?
    converter.convert(to: dst, error: &error) { _, status in
      if fed { status.pointee = .noDataNow; return nil }
      fed = true
      status.pointee = .haveData
      return src
    }
    if error != nil { return [] }
    return Array(UnsafeBufferPointer(start: dst.floatChannelData![0], count: Int(dst.frameLength)))
  }
}

@available(macOS 14.2, *)
final class AudioTap {
  private var tapID = AudioObjectID(kAudioObjectUnknown)
  private var deviceID = AudioObjectID(kAudioObjectUnknown)
  private var procID: AudioDeviceIOProcID?
  private(set) var format = AudioStreamBasicDescription()

  /** Tạo tap toàn hệ thống loại trừ các PID cho trước (PID nào chưa có audio object thì bỏ qua), rồi aggregate device chứa tap. */
  init(excluding pids: [pid_t]) throws {
    do {
      // muteBehavior mặc định là không tắt tiếng: người dùng vẫn nghe loa như thường
      let desc = CATapDescription(stereoGlobalTapButExcludeProcesses: pids.compactMap(processObject(pid:)))
      desc.name = "Tawny audio tap"
      desc.isPrivate = true
      try check(AudioHardwareCreateProcessTap(desc, &tapID), "AudioHardwareCreateProcessTap")

      var addr = globalAddress(kAudioTapPropertyFormat)
      var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
      try check(AudioObjectGetPropertyData(tapID, &addr, 0, nil, &size, &format), "Đọc định dạng tap")
      guard format.mFormatID == kAudioFormatLinearPCM, format.mFormatFlags & kAudioFormatFlagIsFloat != 0, format.mBitsPerChannel == 32 else {
        throw TapError(kind: "error", detail: "Tap trả định dạng không phải float32 (formatID \(format.mFormatID), bits \(format.mBitsPerChannel))")
      }

      // Không gắn thiết bị con: input của aggregate chỉ có kênh của tap, không lẫn micro của tai nghe.
      let config: [String: Any] = [
        kAudioAggregateDeviceNameKey: "Tawny audio tap",
        kAudioAggregateDeviceUIDKey: "app.tawny.helper.tap.\(UUID().uuidString)",
        kAudioAggregateDeviceIsPrivateKey: true,
        kAudioAggregateDeviceIsStackedKey: false,
        kAudioAggregateDeviceTapAutoStartKey: true,
        kAudioAggregateDeviceSubDeviceListKey: [] as [Any],
        kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: desc.uuid.uuidString, kAudioSubTapDriftCompensationKey: true]],
      ]
      try check(AudioHardwareCreateAggregateDevice(config as CFDictionary, &deviceID), "AudioHardwareCreateAggregateDevice")
    } catch {
      destroy()
      throw error
    }
  }

  /** Bắt đầu gọi `onAudio` (trên `queue`) với từng khối AudioBufferList của tap. */
  func start(queue: DispatchQueue, onAudio: @escaping (UnsafePointer<AudioBufferList>) -> Void) throws {
    try check(AudioDeviceCreateIOProcIDWithBlock(&procID, deviceID, queue) { _, input, _, _, _ in onAudio(input) }, "AudioDeviceCreateIOProcIDWithBlock")
    try check(AudioDeviceStart(deviceID, procID), "AudioDeviceStart")
  }

  /** Dừng IOProc, xoá aggregate device rồi xoá tap. Gọi nhiều lần được. */
  func destroy() {
    if let proc = procID {
      AudioDeviceStop(deviceID, proc)
      AudioDeviceDestroyIOProcID(deviceID, proc)
      procID = nil
    }
    if deviceID != kAudioObjectUnknown { AudioHardwareDestroyAggregateDevice(deviceID); deviceID = AudioObjectID(kAudioObjectUnknown) }
    if tapID != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tapID); tapID = AudioObjectID(kAudioObjectUnknown) }
  }

  static var excludedPIDs: [pid_t] { [getpid(), getppid()].filter { $0 > 1 } }

  /** --probe: kiểm quyền, tạo thử tap và aggregate device rồi xoá ngay. Luôn in đúng 1 dòng JSON, thoát 0.
      permission: granted khi macOS đã cho phép; prompt khi chưa hỏi hoặc không đọc được quyền (#284). Bị từ chối là kind permission. */
  static func probe() -> Int32 {
    let permission = capturePermission()
    if permission == .denied { emit(stdout: ["ok": false, "kind": "permission", "detail": PERMISSION_DENIED]); return 0 }
    do {
      let tap = try AudioTap(excluding: excludedPIDs)
      tap.destroy()
    } catch let e as TapError {
      emit(stdout: ["ok": false, "kind": e.kind, "detail": e.detail]); return 0
    } catch {
      emit(stdout: ["ok": false, "kind": "error", "detail": "\(error)"]); return 0
    }
    emit(stdout: ["ok": true, "permission": permission == .authorized ? "granted" : "prompt"])
    return 0
  }

  // Giữ tham chiếu cho tới khi thoát
  private static var current: AudioTap?
  private static var signalSources: [DispatchSourceSignal] = []

  /** Dọn tap/aggregate device rồi thoát; chỉ gọi trên main queue. */
  static func stop(_ code: Int32) -> Never {
    current?.destroy()
    current = nil
    exit(code)
  }

  static func fail(_ e: Error) -> Never {
    let te = e as? TapError ?? TapError(kind: "error", detail: "\(e)")
    emit(stderr: ["event": "error", "kind": te.kind, "detail": te.detail])
    stop(1)
  }

  static func run() -> Never {
    signal(SIGPIPE, SIG_IGN)
    for sig in [SIGTERM, SIGINT] {
      signal(sig, SIG_IGN)
      let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
      source.setEventHandler { stop(0) }
      source.resume()
      signalSources.append(source)
    }
    // stdin đóng (app cha thoát hay đóng pipe) thì dừng
    Thread.detachNewThread {
      var buf = [UInt8](repeating: 0, count: 256)
      while true {
        let n = read(STDIN_FILENO, &buf, buf.count)
        if n > 0 || (n < 0 && errno == EINTR) { continue }
        DispatchQueue.main.async { stop(0) }
        return
      }
    }

    if capturePermission() == .denied { fail(TapError(kind: "permission", detail: PERMISSION_DENIED)) }
    do {
      let tap = try AudioTap(excluding: excludedPIDs)
      current = tap
      let rate = tap.format.mSampleRate
      let resampler = rate == OUTPUT_RATE ? nil : Resampler(from: rate)
      if rate != OUTPUT_RATE && resampler == nil { throw TapError(kind: "error", detail: "Không đổi được \(rate) Hz sang 48000 Hz") }
      let queue = DispatchQueue(label: "app.tawny.helper.audio-tap", qos: .userInitiated)
      try tap.start(queue: queue) { input in
        var mono = downmix(input)
        if let r = resampler { mono = r.convert(mono) }
        if mono.isEmpty { return }
        let ok = mono.withUnsafeBytes { writeAll(STDOUT_FILENO, $0.baseAddress!, $0.count) }
        if !ok { DispatchQueue.main.async { stop(0) } }
      }
      emit(stderr: ["event": "started", "sampleRate": Int(OUTPUT_RATE)])
    } catch {
      fail(error)
    }
    dispatchMain()
  }
}
