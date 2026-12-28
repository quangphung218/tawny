import { isDesktop, startBundledWhisper, startLiveModel } from '../config/platform';
import type { TranscriptLine } from '../data/types';
import { speakerOf } from '../transcript/channels';
import { type LiveResult, LiveSession } from '../transcript/live';
import { type Segment, SEG_RATE, type Track } from '../transcript/segmenter';
import { heardLang, langCode, LangVote, type WhisperLang } from '../transcript/whisper-lang';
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
  /** lang: ngôn ngữ đã dùng để chép dòng này, chỉ có khi ghi hai kênh */
  onLine(l: TranscriptLine, track?: Track, lang?: string): void; onDrop?(l: TranscriptLine): void;
  /** LiveDeps.onFix */
  onFix?(l: TranscriptLine, text: string, end: number): boolean;
  /** Ngôn ngữ tại giây `at`. Hỏi lại cho từng đoạn, vì người dùng có thể đổi giữa lúc ghi. track: thiếu khi chỉ ghi micro */
  lang(track?: Track, at?: number): string;
  /** App vừa nhận ra ngôn ngữ của track */
  lock?(track: Track, lang: WhisperLang): void;
  /** LiveDeps.onBusy */
  onBusy?(busy: boolean): void;
}
/** Dừng ghi: chờ chép hết phần đã nhận. redo: có đoạn do model nhanh chép (#330), hay chép bằng ngôn ngữ khác ngôn ngữ nhận ra sau
    đó (#287), nên cần chép lại cả file. */
export async function finishLive(tap: LiveTap): Promise<LiveResult> {
  const r = await tap.session.finish();
  // Lỗi giữa chừng hay không ra dòng nào: lượt chép cả file sau đó nghe được nhiều hơn, để nó tự nhận
  if (r.ok && r.lines) tap.langs.close((from, to) => tap.session.maybeEcho(from, to));
  return tap.model.used || tap.langs.wrong ? { ...r, redo: true } : r;
}

/** Ngôn ngữ của từng track khi cuộc họp để Tự nhận diện (#287), và của "Người khác" với cài đặt mặc định (#363) */
export class LiveLangs {
  /** Có đoạn đã chép bằng ngôn ngữ khác ngôn ngữ đã khoá, hay câu của "Bạn" là tiếng người khác lọt vào (close) */
  wrong = false;
  private votes = new Map<Track, LangVote>(); private sent = new Map<Track, Set<WhisperLang>>();
  private used = new Map<Track, string>();
  /** Ngôn ngữ đã dùng để chép đoạn gần nhất của track */
  usedFor(track?: Track) { return track && this.used.get(track); }
  /** Các đoạn của "Bạn" nghe ra thứ tiếng khác thứ tiếng đã dùng để chép (giây) */
  private odd: { from: number; to: number; heard: WhisperLang }[] = [];
  constructor(private sink: Pick<LiveSink, 'lang' | 'lock'>) {}
  /** Chép một đoạn. Chưa biết ngôn ngữ thì nghe (LangVote.hear), rồi gửi lại nếu đoạn đó được chép bằng ngôn ngữ khác ngôn ngữ nghe được từ đầu tới giờ */
  async ask(s: Segment, send: (lang: string) => Promise<any>): Promise<any> {
    const lang = this.sink.lang(s.track, s.start); const track = s.track;
    if (lang !== 'auto' || !track) {
      if (track) this.used.set(track, lang);
      const data = await send(lang); const other = heardLang(data);
      if (track === 'me' && other && other !== lang && data.segments?.length) this.odd.push({ from: s.start + (s.overlap || 0), to: s.start + s.pcm.length / SEG_RATE, heard: other });
      return data;
    }
    const v = this.votes.get(track) || new LangVote(langCode(this.sink.lang())); this.votes.set(track, v);
    const heard = await v.hear(send, () => (s.again ? 0 : s.pcm.length / SEG_RATE - (s.overlap || 0))); let data = heard.data;
    if (heard.lang === null) return data;
    const pick = v.pick; if (heard.lang !== pick) data = await send(pick);
    this.used.set(track, pick);
    this.sent.set(track, (this.sent.get(track) || new Set()).add(pick));
    // Người dùng chọn ngôn ngữ trong lúc chờ server: lựa chọn đó thắng
    if (v.done && this.sink.lang(track, s.start) === 'auto') this.lock(track, pick);
    return data;
  }
  private lock(track: Track, lang: WhisperLang) {
    if ([...this.sent.get(track)!].some(x => x !== lang)) this.wrong = true;
    this.votes.delete(track); this.sink.lock?.(track, lang);
  }
  /** Dừng ghi. Chưa đủ 30 giây có tiếng: chốt theo phần đã nghe.
      Tiếng người khác lọt vào micro lúc chưa đo được mức lọt được chép bằng ngôn ngữ của "Bạn". Hai bên nói hai thứ tiếng thì chữ không trùng câu gốc nên
      dropEcho không gỡ được (#363): báo chép lại cả file, lượt đó tắt tiếng lọt trên cả file (trackMutes). maybe: LiveSession.maybeEcho */
  close(maybe: (from: number, to: number) => boolean = () => false) {
    for (const [track, v] of [...this.votes]) if (this.sent.has(track) && this.sink.lang(track, 0) === 'auto') this.lock(track, v.pick);
    if (this.odd.some(x => this.sink.lang('them', x.from) === x.heard && maybe(x.from, x.to))) this.wrong = true;
  }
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
    const ask = async (s: Segment, signal: AbortSignal, lang: string) => {
      await warm; const wav = toWav(s.pcm);
      return model.run(base => whisperSegment(wav, signal, lang, base, base || s.again ? undefined : ms => model.timed(ms)), signal);
    };
    const session = new LiveSession({
      async transcribe(s, prev, signal) { return whisperLines(await langs.ask(s, lang => ask(s, signal, lang)), speakerOf(s.track), prev); },
      sameLang: (a, b) => sink.lang(a.track, a.start) === sink.lang(b.track, b.start),
      onDrop: sink.onDrop, onFix: sink.onFix, onLine: (l, track) => sink.onLine(l, track, langs.usedFor(track)), onBusy: sink.onBusy,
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
