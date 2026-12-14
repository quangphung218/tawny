import AVFoundation
import Foundation

// `decode <vào> <ra>`: giải mã file âm thanh/video bằng AVAssetReader ra WAV PCM 16-bit mono 16000 Hz (#224).
// Đọc từng buffer, ghi thẳng ra file: bộ nhớ không tăng theo độ dài file.
// Trộn mono bằng trung bình các kênh, đổi sang 16-bit như wavBytes() của renderer (src/transcript/whisper.ts):
// cắt về [-1, 1], âm nhân 32768, dương nhân 32767, bỏ phần lẻ.
// stderr: {"event":"progress","seconds":n,"duration":n} khoảng mỗi giây. stdout: một dòng kết quả.
//   {"ok":true,"samples":n,"channels":n}   {"ok":false,"kind":"no-audio|unsupported|error","detail":…}
// Dừng khi SIGTERM/SIGINT (mặc định của hệ thống) hoặc stdin đóng (app cha thoát).
enum Decode {
  static let rate = 16000

  static func fail(_ kind: String, _ detail: String) -> Int32 {
    emit(stdout: ["ok": false, "kind": kind, "detail": detail])
    return 1
  }

  static func run(_ args: [String]) -> Int32 {
    guard args.count == 2 else {
      FileHandle.standardError.write("Cách dùng: tawny-helper decode <file vào> <file WAV ra>\n".data(using: .utf8)!)
      return 64
    }
    // stdin đóng thì thoát ngay: tiến trình chính chết thì không giải mã tiếp
    Thread.detachNewThread {
      var buf = [UInt8](repeating: 0, count: 64)
      while true {
        let n = read(STDIN_FILENO, &buf, buf.count)
        if n > 0 || (n < 0 && errno == EINTR) { continue }
        exit(2)
      }
    }
    let asset = AVURLAsset(url: URL(fileURLWithPath: args[0]))
    let tracks = asset.tracks(withMediaType: .audio)
    guard let track = tracks.first else {
      return asset.isReadable || asset.tracks.count > 0 ? fail("no-audio", "file không có track âm thanh") : fail("unsupported", "AVFoundation không đọc được file")
    }
    var srcChannels = 1
    if let desc = track.formatDescriptions.first,
       let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(desc as! CMAudioFormatDescription) {
      srcChannels = Int(asbd.pointee.mChannelsPerFrame)
    }
    // Hơn 2 kênh (5.1…) thì để Core Audio trộn về 1 kênh; 1–2 kênh thì giữ kênh và tự lấy trung bình như renderer
    let ch = srcChannels >= 1 && srcChannels <= 2 ? srcChannels : 1
    let settings: [String: Any] = [
      AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: rate, AVNumberOfChannelsKey: ch,
      AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
    ]
    let reader: AVAssetReader
    do { reader = try AVAssetReader(asset: asset) } catch { return fail("unsupported", error.localizedDescription) }
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: settings)
    output.alwaysCopiesSampleData = false
    guard reader.canAdd(output) else { return fail("unsupported", "không đọc được track âm thanh") }
    reader.add(output)
    guard reader.startReading() else { return fail("unsupported", reader.error?.localizedDescription ?? "startReading") }

    guard FileManager.default.createFile(atPath: args[1], contents: nil, attributes: [.posixPermissions: 0o600]),
          let out = FileHandle(forWritingAtPath: args[1]) else { return fail("error", "không ghi được file ra") }
    out.write(Data(count: 44))
    let duration = asset.duration.seconds.isFinite ? Int(asset.duration.seconds) : 0
    var samples = 0
    var lastReport = Date()
    var floats = [Float]()
    var pcm = [Int16]()
    while let sb = output.copyNextSampleBuffer() {
      guard let block = CMSampleBufferGetDataBuffer(sb) else { continue }
      let bytes = CMBlockBufferGetDataLength(block)
      let count = bytes / 4
      if floats.count < count { floats = [Float](repeating: 0, count: count) }
      _ = floats.withUnsafeMutableBytes { CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: bytes, destination: $0.baseAddress!) }
      let frames = count / ch
      if pcm.count < frames { pcm = [Int16](repeating: 0, count: frames) }
      for f in 0..<frames {
        var s: Float = 0
        for c in 0..<ch { s += floats[f * ch + c] }
        s /= Float(ch)
        s = max(-1, min(1, s))
        pcm[f] = Int16(s < 0 ? s * 32768 : s * 32767)
      }
      pcm.withUnsafeBytes { out.write(Data(bytes: $0.baseAddress!, count: frames * 2)) }
      samples += frames
      if Date().timeIntervalSince(lastReport) >= 1 {
        lastReport = Date()
        emit(stderr: ["event": "progress", "seconds": samples / rate, "duration": duration])
      }
    }
    if reader.status != .completed {
      return fail(samples == 0 ? "unsupported" : "error", reader.error?.localizedDescription ?? "reader status \(reader.status.rawValue)")
    }
    var head = Data(count: 44)
    head.withUnsafeMutableBytes { (p: UnsafeMutableRawBufferPointer) in
      func str(_ o: Int, _ s: String) { for (i, b) in s.utf8.enumerated() { p[o + i] = b } }
      func u32(_ o: Int, _ v: UInt32) { p.storeBytes(of: v.littleEndian, toByteOffset: o, as: UInt32.self) }
      func u16(_ o: Int, _ v: UInt16) { p.storeBytes(of: v.littleEndian, toByteOffset: o, as: UInt16.self) }
      let data = UInt32(min(samples * 2, Int(UInt32.max) - 36))
      str(0, "RIFF"); u32(4, 36 + data); str(8, "WAVE"); str(12, "fmt "); u32(16, 16); u16(20, 1); u16(22, 1)
      u32(24, UInt32(rate)); u32(28, UInt32(rate * 2)); u16(32, 2); u16(34, 16); str(36, "data"); u32(40, data)
    }
    out.seek(toFileOffset: 0); out.write(head); out.closeFile()
    emit(stdout: ["ok": true, "samples": samples, "channels": srcChannels])
    return 0
  }
}
