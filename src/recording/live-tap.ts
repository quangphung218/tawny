import { isDesktop, startBundledWhisper, startLiveModel } from '../config/platform';
import type { TranscriptLine } from '../data/types';
import { speakerOf } from '../transcript/channels';
import { type LiveResult, LiveSession } from '../transcript/live';
import { type Segment, SEG_RATE, type Track } from '../transcript/segmenter';
import { langCode, LangVote, type WhisperLang } from '../transcript/whisper-lang';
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

export interface LiveTap { session: LiveSession; node: AudioWorkletNode; model: LiveModel; langs: LiveLangs }
export interface LiveSink {
  onLine(l: TranscriptLine): void; onPartial(t: string): void; onDrop?(l: TranscriptLine): void;
  /** Ngôn ngữ tại giây `at`. Hỏi lại cho từng đoạn, vì người dùng có thể đổi giữa lúc ghi. track: thiếu khi chỉ ghi micro */
  lang(track?: Track, at?: number): string;
  /** App vừa nhận ra ngôn ngữ của track */
  lock?(track: Track, lang: WhisperLang): void;
}
/** Dừng ghi: chờ chép hết phần đã nhận. redo: có đoạn do model nhanh chép (#330), hay chép bằng ngôn ngữ khác ngôn ngữ nhận ra sau
    đó (#287), nên cần chép lại cả file. */
export async function finishLive(tap: LiveTap): Promise<LiveResult> { const r = await tap.session.finish(); tap.langs.close(); return tap.model.used || tap.langs.wrong ? { ...r, redo: true } : r; }

/** Ngôn ngữ của từng track khi cuộc họp để Tự nhận diện (#287) */
export class LiveLangs {
  /** Có đoạn đã chép bằng ngôn ngữ khác ngôn ngữ đã khoá */
  wrong = false;
  private votes = new Map<Track, LangVote>(); private sent = new Map<Track, Set<WhisperLang>>();
  constructor(private sink: Pick<LiveSink, 'lang' | 'lock'>) {}
  /** Ngôn ngữ để gửi cho xem trước: đoán theo phần đã nghe */
  guess(track: Track | undefined, lang: string) { return lang === 'auto' && track ? this.votes.get(track)?.pick || lang : lang; }
  /** Chép một đoạn. Chưa biết ngôn ngữ thì gửi 'auto', rồi gửi lại nếu server chọn khác ngôn ngữ nghe được từ đầu tới giờ */
  async ask(s: Segment, send: (lang: string) => Promise<any>): Promise<any> {
    const lang = this.sink.lang(s.track, s.start); const track = s.track;
    let data = await send(lang); if (lang !== 'auto' || !track) return data;
    // Không có lời (tiếng gõ phím): xác suất trong phản hồi là của request trước, có thể của track kia
    if (!data?.segments?.length) return data;
    const v = this.votes.get(track) || new LangVote(); this.votes.set(track, v);
    v.add(data, s.pcm.length / SEG_RATE - (s.overlap || 0));
    const pick = v.pick; if (langCode(data?.language) !== pick) data = await send(pick);
    this.sent.set(track, (this.sent.get(track) || new Set()).add(pick));
    // Người dùng chọn ngôn ngữ trong lúc chờ server: lựa chọn đó thắng
    if (v.done && this.sink.lang(track, s.start) === 'auto') this.lock(track, pick);
    return data;
  }
  private lock(track: Track, lang: WhisperLang) {
    if ([...this.sent.get(track)!].some(x => x !== lang)) this.wrong = true;
    this.votes.delete(track); this.sink.lock?.(track, lang);
  }
  /** Dừng ghi trước khi đủ 30 giây có tiếng: chốt theo phần đã nghe */
  close() { for (const [track, v] of [...this.votes]) if (this.sink.lang(track, 0) === 'auto') this.lock(track, v.pick); }
}

const toWav = (a: Float32Array) => wavBlob(a.length, LIVE_RATE, (i: number) => a[i]);
/** Bắt đầu chép trực tiếp từ `src` (đồ thị trộn 2 kênh khi stereoIsSys, không thì micro). Không tạo được worklet thì null
    (ghi vẫn chạy, chép cả file sau khi dừng như cũ). */
export async function startLiveTap(ctx: AudioContext, src: AudioNode, stereoIsSys: boolean, sink: LiveSink): Promise<LiveTap | null> {
  try {
    await ctx.audioWorklet.addModule(workletUrl);
    const processorOptions: LiveTapOptions = { stereoIsSys };
    const node = new AudioWorkletNode(ctx, LIVE_TAP_WORKLET, { numberOfInputs: 1, numberOfOutputs: 0, channelCount: stereoIsSys ? 2 : 1, channelCountMode: 'explicit', channelInterpretation: stereoIsSys ? 'discrete' : 'speakers', processorOptions });
    // whisper-server đóng gói chỉ chạy khi cần (#88): nạp model ngay lúc bắt đầu ghi để đoạn đầu không phải chờ
    const warm = usesBundled() ? startBundledWhisper() : null;
    // Server người dùng tự chạy thì không đổi model thay họ
    const model = new LiveModel(() => (usesBundled() ? startLiveModel() : Promise.resolve('')));
    const langs = new LiveLangs(sink);
    const ask = async (s: Segment, signal: AbortSignal, kind: 'live' | 'preview', lang: string) => {
      await warm; const wav = toWav(s.pcm);
      return model.run(base => whisperSegment(wav, signal, kind, lang, base, base ? undefined : ms => model.timed(ms)), kind === 'live', signal);
    };
    const session = new LiveSession({
      async transcribe(s, prev, signal) { return whisperLines(await langs.ask(s, lang => ask(s, signal, 'live', lang)), speakerOf(s.track), prev); },
      // Xem trước chỉ gửi khi whisper-server rảnh (không có đoạn live hay đoạn của lượt chép cả file đang chờ, #61)
      async preview(s, signal) {
        const data = await ask(s, signal, 'preview', langs.guess(s.track, sink.lang(s.track, s.start)));
        return data ? whisperLines(data).map(l => l[1]).join(' ') : '';
      },
      sameLang: (a, b) => sink.lang(a.track, a.start) === sink.lang(b.track, b.start),
      onDrop: sink.onDrop, onLine: sink.onLine,
      onPartial: sink.onPartial,
    });
    node.port.onmessage = (e: MessageEvent) => { const d = e.data; if (d && d.mic) session.feed(d.mic, d.sys || null); };
    src.connect(node);
    return { session, node, model, langs };
  } catch (e) {
    return null;
  }
}
/** Tháo worklet khỏi đồ thị (trước khi đóng AudioContext); session vẫn chép nốt phần đã nhận */
export function stopLiveTap(tap: LiveTap | null) {
  if (!tap) return;
  try { tap.node.port.postMessage('stop'); tap.node.port.onmessage = null; tap.node.disconnect(); } catch (e) { /* context đã đóng */ }
}
