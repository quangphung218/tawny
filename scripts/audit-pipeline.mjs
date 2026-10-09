// Đo luồng thật whisper.cpp → Ollama trên máy, không qua giao diện (docs/audit-real-pipeline-packaging.md).
//   node scripts/audit-pipeline.mjs                                  # câu họp mẫu đọc bằng say -v Linh
//   node scripts/audit-pipeline.mjs --minutes 60                     # nối file mẫu thành 60 phút để thử file dài
//   node scripts/audit-pipeline.mjs --wav ~/ghi-am.wav               # file WAV của bạn (PCM 16-bit)
//   node scripts/audit-pipeline.mjs --whisper http://127.0.0.1:17821 --ollama http://127.0.0.1:11434 --model qwen2.5:7b
// whisper-server phải đang chạy (app đang mở, hoặc tự chạy lệnh in ở bước 2 của báo cáo).
// Request giống app: POST /inference như src/transcript/whisper.ts, POST /api/chat format json như src/ai/llm.ts.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: opt } = parseArgs({ options: {
  whisper: { type: 'string', default: 'http://127.0.0.1:17821' },
  ollama: { type: 'string', default: 'http://127.0.0.1:11434' },
  model: { type: 'string', default: '' },
  minutes: { type: 'string', default: '0' },
  wav: { type: 'string', default: '' },
} });

const SAMPLE = 'Xin chào mọi người, hôm nay chúng ta họp về kế hoạch quý bốn. Chị Lan sẽ gửi báo cáo doanh thu trước thứ sáu. '
  + 'Anh Minh phụ trách liên hệ nhà cung cấp mới. Cuộc họp tuần sau dời sang chiều thứ ba.';
// Lấy từ src/ai/summary.ts (SUM_SCHEMA) và src/config/defaults.ts (DEFAULT_PROMPT) lúc viết script
const SUM_SCHEMA = '{"tong_quan":"3 câu","diem_chinh":["..."],"quyet_dinh":["..."],"viec_can_lam":[{"viec":"...","nguoi":"tên hoặc rỗng","han":"hạn hoặc rỗng"}],"cau_hoi":["..."]}';
const PROMPT = 'Bạn là trợ lý ghi chú cuộc họp. Dựa trên ghi chú tay và lời thoại, viết bằng tiếng Việt: tổng quan 3 câu, các điểm chính, quyết định, việc cần làm kèm hạn chót, câu hỏi còn mở. Ngắn gọn, không bịa thông tin.';

const sec = ms => `${(ms / 1000).toFixed(1)} giây`;
const tmp = mkdtempSync(path.join(tmpdir(), 'cu-not-audit-'));

/** Đọc WAV PCM 16-bit: trả header fmt và phần data (bỏ qua các chunk khác như FLLR của say) */
function readWav(file) {
  const b = readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`${file} không phải WAV`);
  let fmt = null; let data = null;
  for (let o = 12; o + 8 <= b.length;) {
    const id = b.toString('ascii', o, o + 4); const size = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = b.subarray(o + 8, o + 8 + size);
    if (id === 'data') data = b.subarray(o + 8, Math.min(b.length, o + 8 + size));
    o += 8 + size + (size % 2);
  }
  if (!fmt || !data || fmt.readUInt16LE(0) !== 1 || fmt.readUInt16LE(14) !== 16) throw new Error('Chỉ đọc WAV PCM 16-bit');
  return { fmt, data, rate: fmt.readUInt32LE(4), channels: fmt.readUInt16LE(2) };
}
function writeWav({ fmt, data }) {
  const head = Buffer.alloc(12 + 8 + fmt.length + 8);
  head.write('RIFF', 0, 'ascii'); head.writeUInt32LE(head.length - 8 + data.length, 4); head.write('WAVE', 8, 'ascii');
  head.write('fmt ', 12, 'ascii'); head.writeUInt32LE(fmt.length, 16); fmt.copy(head, 20);
  head.write('data', 20 + fmt.length, 'ascii'); head.writeUInt32LE(data.length, 24 + fmt.length);
  return Buffer.concat([head, data]);
}

function sampleWav() {
  if (opt.wav) return readWav(opt.wav);
  const file = path.join(tmp, 'mau.wav');
  execFileSync('say', ['-v', 'Linh', '-o', file, '--file-format=WAVE', '--data-format=LEI16@16000', SAMPLE]);
  return readWav(file);
}

async function whisper(wav) {
  const fd = new FormData();
  fd.append('file', new Blob([writeWav(wav)], { type: 'audio/wav' }), 'cu-not.wav');
  fd.append('response_format', 'verbose_json'); fd.append('temperature', '0'); fd.append('language', 'vi');
  const t0 = Date.now();
  const res = await fetch(`${opt.whisper}/inference`, { method: 'POST', body: fd });
  const ms = Date.now() - t0;
  const body = await res.text();
  if (!res.ok) throw new Error(`whisper trả ${res.status} sau ${sec(ms)}: ${body.slice(0, 200)}`);
  const j = JSON.parse(body);
  const text = (Array.isArray(j.segments) && j.segments.length ? j.segments.map(s => String(s.text || '').trim()).join(' ') : String(j.text || '')).trim();
  return { ms, text, segments: Array.isArray(j.segments) ? j.segments.length : 0 };
}

async function ollama(transcript) {
  let model = opt.model;
  if (!model) {
    const tags = await (await fetch(`${opt.ollama}/api/tags`)).json();
    model = tags.models?.[0]?.name || '';
    if (!model) throw new Error('Ollama chưa có model nào (ollama pull qwen2.5:7b)');
  }
  const body = { model, stream: false, format: 'json', options: { temperature: 0.3 }, messages: [
    { role: 'system', content: `${PROMPT}\nChỉ trả lời bằng một đối tượng JSON hợp lệ theo đúng cấu trúc sau, không thêm chữ nào khác:\n${SUM_SCHEMA}` },
    { role: 'user', content: `Cuộc họp: Thử luồng thật\nGhi chú tay:\n(trống)\n\nLời thoại:\n[00:00] Tôi: ${transcript}` },
  ] };
  const t0 = Date.now();
  const res = await fetch(`${opt.ollama}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const ms = Date.now() - t0;
  if (!res.ok) throw new Error(`Ollama trả ${res.status} sau ${sec(ms)}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  let parsed = null; try { parsed = JSON.parse(j.message?.content || ''); } catch { /* model trả sai JSON */ }
  return { ms, model, promptTokens: j.prompt_eval_count, parsed, raw: j.message?.content || '' };
}

try {
  let wav = sampleWav();
  const once = wav.data.length / (wav.rate * wav.channels * 2);
  const minutes = Number(opt.minutes) || 0;
  if (minutes > 0) {
    const times = Math.max(1, Math.round(minutes * 60 / once));
    wav = { ...wav, data: Buffer.concat(Array(times).fill(wav.data)) };
  }
  const seconds = wav.data.length / (wav.rate * wav.channels * 2);
  console.log(`Âm thanh: ${seconds.toFixed(0)} giây, ${wav.rate} Hz, ${wav.channels} kênh, WAV ${(wav.data.length / 1e6).toFixed(1)} MB`);

  const w = await whisper(wav);
  console.log(`\n[whisper] ${opt.whisper}: ${sec(w.ms)} (${(seconds / (w.ms / 1000)).toFixed(1)}× thời gian thực), ${w.segments} đoạn`);
  console.log(minutes > 0 ? `${w.text.slice(0, 400)}…` : w.text);
  if (!opt.wav) {
    const lower = w.text.toLowerCase();
    console.log(`Đối chiếu câu mẫu: "họp" ${lower.includes('họp') ? 'đúng' : 'sai'}${lower.includes('hợp') ? ' (nghe thành "hợp")' : ''}; `
      + ['kế hoạch', 'quý bốn', 'lan', 'báo cáo', 'thứ sáu', 'minh', 'nhà cung cấp', 'thứ ba'].map(k => `${k}: ${lower.includes(k) ? 'có' : 'THIẾU'}`).join(', '));
  }

  const o = await ollama(w.text);
  console.log(`\n[Ollama] ${o.model}: ${sec(o.ms)}, prompt ${o.promptTokens ?? '?'} token`);
  if (!o.parsed) console.log(`Trả về không phải JSON: ${o.raw.slice(0, 300)}`);
  else {
    console.log(`Tổng quan: ${o.parsed.tong_quan || '(trống)'}`);
    const acts = Array.isArray(o.parsed.viec_can_lam) ? o.parsed.viec_can_lam : [];
    console.log(`Việc cần làm (${acts.length}):`);
    acts.forEach(a => console.log(`  - ${typeof a === 'string' ? a : `${a.viec || ''} · ${a.nguoi || '?'} · ${a.han || 'không hạn'}`}`));
  }
} catch (e) {
  console.error(`\n✗ ${e.message}${e.cause ? ` (${e.cause.code || e.cause.message})` : ''}`);
  process.exitCode = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
