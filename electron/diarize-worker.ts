import { createRequire } from 'node:module';

/* Tách người nói chạy trong utilityProcess (electron/diarize.ts fork file này), để model sherpa-onnx không chiếm bộ nhớ
   và không chặn tiến trình chính. Nhận một việc qua parentPort, trả một tin rồi tiến trình chính kết thúc nó.
   Huỷ hay quá giờ: tiến trình chính kill() cả tiến trình, nên ở đây không cần kiểm huỷ giữa chừng. */

// Khai ở đây (không import electron) để scripts/diarize-measure.mjs chạy được bằng node; tên file khớp scripts/fetch-diarize.mjs
export const SEGMENTATION_FILE = 'pyannote-segmentation-3-0.onnx';
export const EMBEDDING_FILE = '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx';
export const DIARIZE_CONFIG = { threshold: 0.5, minOn: 0.3, minOff: 0.5, threads: 2 };

export interface DiarizeJob { wav: string; segmentation: string; embedding: string; threshold: number; minOn: number; minOff: number; threads: number }
/** segments: [bắt đầu, kết thúc (giây), số thứ tự người nói]; rss, maxRss: byte, đo trong tiến trình này */
export type DiarizeReply =
  | { ok: true; segments: [number, number, number][]; rss: number; maxRss: number; seconds: number }
  | { ok: false; kind: 'missing' | 'error'; message: string };

// API của sherpa-onnx-node đang dùng (nodejs-addon-examples/test_offline_speaker_diarization.js của k2-fsa/sherpa-onnx)
interface Sherpa {
  OfflineSpeakerDiarization: new (config: unknown) => { sampleRate: number; process(samples: Float32Array): { start: number; end: number; speaker: number }[] };
  readWave(file: string): { samples: Float32Array; sampleRate: number };
}

const port = (process as any).parentPort as { on(ev: 'message', cb: (e: { data: DiarizeJob }) => void): void; postMessage(m: DiarizeReply): void } | undefined;

export function runJob(job: DiarizeJob, load: () => Sherpa = () => createRequire(import.meta.url)('sherpa-onnx-node')): DiarizeReply {
  let sherpa: Sherpa;
  try { sherpa = load(); } catch (e) { return { ok: false, kind: 'missing', message: (e as Error).message }; }
  try {
    const sd = new sherpa.OfflineSpeakerDiarization({
      segmentation: { pyannote: { model: job.segmentation }, numThreads: job.threads },
      embedding: { model: job.embedding, numThreads: job.threads },
      // Không biết trước số người: numClusters -1, gom theo threshold
      clustering: { numClusters: -1, threshold: job.threshold },
      minDurationOn: job.minOn,
      minDurationOff: job.minOff,
    });
    const wave = sherpa.readWave(job.wav);
    if (wave.sampleRate !== sd.sampleRate) return { ok: false, kind: 'error', message: `cần ${sd.sampleRate} Hz, file là ${wave.sampleRate} Hz` };
    const segments = sd.process(wave.samples).map(s => [s.start, s.end, s.speaker] as [number, number, number]);
    // maxRSS là đỉnh RSS của cả tiến trình (KB), đo được cả lúc process() chạy đồng bộ
    return { ok: true, segments, rss: process.memoryUsage().rss, maxRss: process.resourceUsage().maxRSS * 1024, seconds: wave.samples.length / wave.sampleRate };
  } catch (e) {
    return { ok: false, kind: 'error', message: (e as Error).message };
  }
}

port?.on('message', e => { port.postMessage(runJob(e.data)); });
