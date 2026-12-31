import { isDesktop, startBundledWhisper, startLiveModel } from '../config/platform';
import type { TranscriptLine } from '../data/types';
import { speakerOf } from '../transcript/channels';
import { type LiveResult, LiveSession } from '../transcript/live';
import { type Segment, SEG_RATE, type Track } from '../transcript/segmenter';
import { langPieces, switchAt } from '../transcript/lang-cut';
import { LangTimeline } from '../transcript/lang-timeline';
import { heardLang, langCode, type WhisperLang } from '../transcript/whisper-lang';
import { usesBundled, usesWhisper, wavBlob, whisperLines, whisperSegment } from '../transcript/whisper';
import { whisperModelMissingNow } from '../desktop/model-status';
import { LiveModel } from './live-model';
import { LostSound } from './lost-sound';
import workletUrl from './live-tap-worklet.ts?worker&url';
import { LIVE_RATE, LIVE_TAP_WORKLET, type LiveTapOptions } from './live-tap-worklet';

/* =====================================================================
   Nối lời thoại trực tiếp (#61) vào đồ thị âm thanh lúc ghi: AudioWorklet lấy mẫu 16 kHz → LiveSession → whisper-server.
   Chỉ bản desktop với whisper.cpp; bản web giữ chép cả file sau khi dừng.
   ===================================================================== */
/** Chép trực tiếp khi ghi: bản desktop dùng whisper.cpp, và whisper-server đóng gói đã có model (#56: chưa có thì cả file vào hàng chờ) */
export function liveOn() { return isDesktop() && usesWhisper() && !(usesBundled() && whisperModelMissingNow()); }

export interface LiveTap { session: LiveSession; node: AudioWorkletNode; model: LiveModel; langs: LiveLangs; sound?: LostSound }
export interface LiveSink {
  /** lang: ngôn ngữ đã dùng để chép dòng này, chỉ có khi ghi hai kênh */
  onLine(l: TranscriptLine, track?: Track, lang?: string): void; onDrop?(l: TranscriptLine): void;
  /** LiveDeps.onFix */
  onFix?(l: TranscriptLine, text: string, end: number): boolean;
  /** Ngôn ngữ tại giây `at`. Hỏi lại cho từng đoạn, vì người dùng có thể đổi giữa lúc ghi. track: thiếu khi chỉ ghi micro */
  lang(track?: Track, at?: number): string;
  /** Ngôn ngữ của track tại giây `at` là do app tự nhận, không phải người dùng chọn */
  auto?(track: Track, at: number): boolean;
  /** App vừa nhận ra ngôn ngữ của track. from: track đổi sang ngôn ngữ này từ giây đó (#393); thiếu thì từ đầu file */
  lock?(track: Track, lang: WhisperLang, from?: number): void;
  /** LiveDeps.onBusy */
  onBusy?(busy: boolean): void;
}
/** Dừng ghi: chờ chép hết phần đã nhận. redo: có đoạn do model nhanh chép (#330), hay chép bằng ngôn ngữ khác ngôn ngữ nhận ra sau
    đó (#287), nên cần chép lại cả file. */
export async function finishLive(tap: LiveTap): Promise<LiveResult> {
  const r = await tap.session.finish();
  // Lỗi giữa chừng hay không ra dòng nào: lượt chép cả file sau đó nghe được nhiều hơn, để nó tự nhận
  if (r.ok && r.lines) { await tap.langs.seams(); tap.langs.close((from, to) => tap.session.maybeEcho(from, to)); }
  return tap.model.used || tap.langs.wrong ? { ...r, redo: true } : r;
}

/** Gửi đoạn cho whisper; pcm: chỉ gửi phần âm thanh này */
type Send = (lang: string, pcm?: Float32Array) => Promise<any>;
interface Own { at: number; pcm: Float32Array; mixed: boolean }
/** Đoạn dài hơn chừng này giây có thể là lời của hai người */
const LONG_S = 6;
/** Nhớ chừng này đoạn: chỗ đổi được nhận ra sau vài đoạn */
const RECENT = 6;
/** Ngôn ngữ của từng track khi cuộc họp để Tự nhận diện (#287), và của "Người khác" với cài đặt mặc định (#363). Track đổi tiếng giữa cuộc họp thì
    mỗi phần có ngôn ngữ riêng (#393, transcript/lang-timeline.ts). */
export class LiveLangs {
  private lines = new Map<Track, LangTimeline>(); private locked = new Map<Track, number>();
  private used = new Map<Track, string>(); private echoed = false; private moved = false;
  /** Âm thanh riêng (không kể phần gửi kèm) của vài đoạn gần nhất, và các chỗ đổi tiếng mà đoạn ngay trước có thể đã nói tiếng mới */
  private recent = new Map<Track, Own[]>(); private seam: { track: Track; part: number; own: Own[]; send: Send }[] = [];
  /** Ngôn ngữ đã dùng để chép đoạn gần nhất của track */
  usedFor(track?: Track) { return track && this.used.get(track); }
  /** Có đoạn đã chép bằng ngôn ngữ khác ngôn ngữ của phần chứa nó, hay câu của "Bạn" là tiếng người khác lọt vào (close) */
  get wrong() { return this.echoed || this.moved || [...this.lines.values()].some(x => x.settled && x.wrong); }
  /** Các đoạn của "Bạn" nghe ra thứ tiếng khác thứ tiếng đã dùng để chép (giây) */
  private odd: { from: number; to: number; heard: WhisperLang }[] = [];
  constructor(private sink: Pick<LiveSink, 'lang' | 'lock' | 'auto'>) {}
  /** App tự nhận ngôn ngữ của track ở giây này: chưa khoá, hay đã khoá mà người dùng chưa tự chọn */
  private detects(track: Track, at: number, lang: string) {
    if (lang === 'auto') return true;
    const x = this.lines.get(track); return !!x?.settled && x.at(at) === lang && (this.sink.auto?.(track, at) ?? true);
  }
  /** Chép một đoạn. App tự nhận ngôn ngữ thì nghe luôn thứ tiếng của đoạn đó, và gửi lại nếu đoạn được chép bằng ngôn ngữ khác ngôn ngữ của phần đang nói */
  async ask(s: Segment, send: Send): Promise<any> {
    const at = Math.round((s.start + (s.overlap || 0)) * 1000) / 1000; const track = s.track; const lang = this.sink.lang(track, at);
    if (!track || !this.detects(track, at, lang)) {
      if (track) this.used.set(track, lang);
      const data = await send(lang); const other = heardLang(data);
      if (track === 'me' && other && other !== lang && data.segments?.length) this.odd.push({ from: at, to: s.start + s.pcm.length / SEG_RATE, heard: other });
      return data;
    }
    const x = this.lines.get(track) || new LangTimeline(langCode(this.sink.lang())); this.lines.set(track, x);
    const heard = await x.hear(send, at, () => (s.again ? 0 : s.pcm.length / SEG_RATE - (s.overlap || 0))); let data = heard.data;
    if (heard.lang === null) return data;
    const now = x.now; if (heard.lang !== now) { data = await send(now); x.sent(at, now); }
    this.used.set(track, now); this.remember(track, x, s, at, send); this.lock(track, x);
    return data;
  }
  /** Đoạn gửi kèm câu trước (overlap), hay ghép từ nhiều đoạn, có một bộ xác suất chung: câu đầu của phần mới có thể nằm trong các đoạn ngay trước chỗ đổi mà
      không nghe ra: whisper thật nghe câu Việt + câu Anh liền nhau là 97% tiếng Việt. Nhớ âm thanh của các đoạn đó để hỏi lại lúc dừng ghi (seams), không làm chậm chữ đang ra. */
  private remember(track: Track, x: LangTimeline, s: Segment, at: number, send: Send) {
    const list = this.recent.get(track) || []; const seen = this.locked.get(track) || 0;
    if (x.settled) for (let i = Math.max(1, seen); i < x.parts.length; i++) {
      const before = list.filter(o => o.at < x.parts[i]!.from && o.at >= x.parts[i - 1]!.from); const own = before.slice(before.findLastIndex(o => !o.mixed) + 1); if (own.length) this.seam.push({ track, part: i, own, send });
    }
    if (s.again) return;
    const pcm = s.pcm.slice(Math.round((s.overlap || 0) * SEG_RATE)); list.push({ at, pcm, mixed: !!s.overlap || pcm.length > LONG_S * SEG_RATE }); this.recent.set(track, list.slice(-RECENT));
  }
  /** Dừng ghi: tìm đúng chỗ đổi tiếng trong các đoạn đã nhớ. Đoạn đó có tiếng mới thì phần mới bắt đầu từ đấy, và cả file được chép lại. */
  async seams() {
    for (const { track, part, own, send } of this.seam) {
      const x = this.lines.get(track)!; const a = x.parts[part - 1]!.lang, b = x.parts[part]!; const pieces = own.flatMap(o => langPieces(o.pcm).map(p => ({ at: o.at + p.from, pcm: o.pcm.slice(Math.round(p.from * SEG_RATE), Math.round(p.to * SEG_RATE)) })));
      try {
        const k = await switchAt(pieces.length, i => send(b.lang, pieces[i]!.pcm), a, b.lang);
        if (k === pieces.length) continue;
        x.move(part, Math.round(pieces[k]!.at * 1000) / 1000); this.locked.set(track, part); this.lock(track, x); this.moved = true;
      } catch { /* server không trả lời: giữ chỗ đổi đã biết */ }
    }
    this.seam = [];
  }
  /** Ghi các phần vừa chốt vào ghi chú. Người dùng chọn ngôn ngữ trong lúc chờ server: lựa chọn đó thắng */
  private lock(track: Track, x: LangTimeline) {
    for (let i = this.locked.get(track) || 0; i < x.parts.length; i++) {
      const { from, lang } = x.parts[i]!; this.locked.set(track, i + 1); const cur = this.sink.lang(track, from);
      if (i ? cur === 'auto' || (this.sink.auto?.(track, from) ?? true) : cur === 'auto') { if (from) this.sink.lock?.(track, lang, from); else this.sink.lock?.(track, lang); }
    }
  }
  /** Dừng ghi. Chưa đủ 30 giây có tiếng: chốt theo phần đã nghe.
      Tiếng người khác lọt vào micro lúc chưa đo được mức lọt được chép bằng ngôn ngữ của "Bạn". Hai bên nói hai thứ tiếng thì chữ không trùng câu gốc nên
      dropEcho không gỡ được (#363): báo chép lại cả file, lượt đó tắt tiếng lọt trên cả file (trackMutes). maybe: LiveSession.maybeEcho */
  close(maybe: (from: number, to: number) => boolean = () => false) {
    for (const [track, x] of this.lines) { x.settle(); this.lock(track, x); }
    if (this.odd.some(x => this.sink.lang('them', x.from) === x.heard && maybe(x.from, x.to))) this.echoed = true;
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
      async transcribe(s, prev, signal) { return whisperLines(await langs.ask(s, (lang, pcm) => ask(pcm ? { ...s, pcm, again: true } : s, signal, lang)), speakerOf(s.track), prev); },
      sameLang: (a, b) => sink.lang(a.track, a.start) === sink.lang(b.track, b.start),
      onDrop: sink.onDrop, onFix: sink.onFix, onLine: (l, track) => sink.onLine(l, track, langs.usedFor(track)), onBusy: sink.onBusy,
    });
    const sound = new LostSound(session);
    node.port.onmessage = (e: MessageEvent) => { const d = e.data; if (d && d.mic) sound.push({ mic: d.mic, sys: d.sys || null, late: d.late }); };
    src.connect(node);
    return { session, node, model, langs, sound };
  } catch (e) {
    return null;
  }
}
/** Tháo worklet khỏi đồ thị (trước khi đóng AudioContext); session vẫn chép nốt phần đã nhận */
export function stopLiveTap(tap: LiveTap | null) {
  if (!tap) return;
  try { tap.node.port.postMessage('stop'); tap.node.port.onmessage = null; tap.node.disconnect(); } catch (e) { /* context đã đóng */ }
  tap.sound?.end();
}
