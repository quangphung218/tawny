import { isDesktop, startBundledWhisper, startLiveModel } from '../config/platform';
import type { TranscriptLine } from '../data/types';
import { channelEnergy } from '../transcript/channels';
import { type LiveResult, LiveSession } from '../transcript/live';
import type { Segment } from '../transcript/segmenter';
import { usesBundled, usesWhisper, wavBlob, whisperLines, whisperSegment } from '../transcript/whisper';
import { whisperModelMissingNow } from '../desktop/model-status';
import { LiveModel } from './live-model';
import workletUrl from './live-tap-worklet.ts?worker&url';
import { LIVE_RATE, LIVE_TAP_WORKLET, type LiveTapOptions } from './live-tap-worklet';

/* =====================================================================
   Nối lời thoại trực tiếp (#61) vào đồ thị âm thanh lúc ghi: AudioWorklet lấy mẫu 16 kHz → LiveSession → whisper-server.
   Chỉ bản desktop với whisper.cpp; bản web giữ chép cả file sau khi dừng.
   ===================================================================== */
/** Chép trực tiếp khi ghi: bản desktop dùng whisper.cpp, và whisper-server đóng gói đã có model (#56: chưa có thì cả file vào hàng chờ) */
export function liveOn() { return isDesktop() && usesWhisper() && !(usesBundled() && whisperModelMissingNow()); }

export interface LiveTap { session: LiveSession; node: AudioWorkletNode; model: LiveModel }
/** Dừng ghi: chờ chép hết phần đã nhận. redo: có đoạn do model nhanh chép (#330), cần chép lại cả file bằng model đang chọn. */
export async function finishLive(tap: LiveTap): Promise<LiveResult> { const r = await tap.session.finish(); return tap.model.used ? { ...r, redo: true } : r; }

const toWav = (a: Float32Array) => wavBlob(a.length, LIVE_RATE, (i: number) => a[i]);
/** Đoạn 2 kênh: trộn đều cho whisper; năng lượng từng kênh để gán Tôi / Người bên kia như whisperLines làm với cả file */
function mono(s: Segment) { if (!s.sys) return s.mic; const out = new Float32Array(s.mic.length); for (let i = 0; i < out.length; i++) out[i] = (s.mic[i] + s.sys[i]) / 2; return out; }

/** sink.lang: hỏi lại cho từng đoạn, vì người dùng có thể tự chọn ngôn ngữ cuộc họp giữa lúc ghi.
    Bắt đầu chép trực tiếp từ `src` (đồ thị trộn 2 kênh khi stereoIsSys, không thì micro). Không tạo được worklet thì null
    (ghi vẫn chạy, chép cả file sau khi dừng như cũ). */
export async function startLiveTap(ctx: AudioContext, src: AudioNode, stereoIsSys: boolean, sink: { onLine(l: TranscriptLine): void; onPartial(t: string): void; lang(): string }): Promise<LiveTap | null> {
  try {
    await ctx.audioWorklet.addModule(workletUrl);
    const processorOptions: LiveTapOptions = { stereoIsSys };
    const node = new AudioWorkletNode(ctx, LIVE_TAP_WORKLET, { numberOfInputs: 1, numberOfOutputs: 0, channelCount: stereoIsSys ? 2 : 1, channelCountMode: 'explicit', channelInterpretation: stereoIsSys ? 'discrete' : 'speakers', processorOptions });
    // whisper-server đóng gói chỉ chạy khi cần (#88): nạp model ngay lúc bắt đầu ghi để đoạn đầu không phải chờ
    const warm = usesBundled() ? startBundledWhisper() : null;
    // Server người dùng tự chạy thì không đổi model thay họ
    const model = new LiveModel(() => (usesBundled() ? startLiveModel() : Promise.resolve('')));
    const ask = async (s: Segment, signal: AbortSignal, kind: 'live' | 'preview') => {
      await warm; const wav = toWav(mono(s));
      return model.run(base => whisperSegment(wav, signal, kind, sink.lang(), base, base ? undefined : ms => model.timed(ms)), kind === 'live', signal);
    };
    const session = new LiveSession({
      async transcribe(s, prev, signal) {
        const data = await ask(s, signal, 'live');
        return whisperLines(data, s.sys ? channelEnergy([s.mic, s.sys], LIVE_RATE) : null, prev);
      },
      // Xem trước chỉ gửi khi whisper-server rảnh (không có đoạn live hay đoạn của lượt chép cả file đang chờ, #61)
      async preview(s, signal) {
        const data = await ask(s, signal, 'preview');
        return data ? whisperLines(data, null).map(l => l[1]).join(' ') : '';
      },
      onLine: sink.onLine,
      onPartial: sink.onPartial,
    });
    node.port.onmessage = (e: MessageEvent) => { const d = e.data; if (d && d.mic) session.feed(d.mic, d.sys || null); };
    src.connect(node);
    return { session, node, model };
  } catch (e) {
    return null;
  }
}
/** Tháo worklet khỏi đồ thị (trước khi đóng AudioContext); session vẫn chép nốt phần đã nhận */
export function stopLiveTap(tap: LiveTap | null) {
  if (!tap) return;
  try { tap.node.port.postMessage('stop'); tap.node.port.onmessage = null; tap.node.disconnect(); } catch (e) { /* context đã đóng */ }
}
