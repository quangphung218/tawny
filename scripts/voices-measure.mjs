// Đo nhận giọng người đã đặt tên (#154) để chọn MATCH, MARGIN ở electron/voice-store.ts và VOICE_MIN ở electron/voice-embed.ts:
//   npm run diarize:fetch && npm run voices:measure
// Cần ffmpeg. Lần đầu tải LibriSpeech test-clean (347 MB, https://www.openslr.org/12, CC BY 4.0) vào resources/voices-data (không commit).
// Giọng thật của 40 người đọc sách; mỗi chương là một "cuộc họp" riêng. Âm thanh đi qua Opus 16 kbit/s như cuộc gọi.
//   1. Từng người: hồ sơ từ chương đầu, nhận ở các chương sau. Mỗi lượt lấy ngẫu nhiên 10 người có hồ sơ, 10 người không có.
//      Chọn ngưỡng trên nửa số người (calib), báo số trên nửa còn lại (test), rồi đổi hai nửa.
//   2. Cả đường đi: ghép 3 người nói xen kẽ thành cuộc họp, tách người nói bằng binary thật rồi mới nhận giọng.
// Chạy đúng startJob, startEmbed, matchVoices mà app dùng. Kết quả lần đo gần nhất: docs/desktop.md mục "Nhận giọng người đã đặt tên".
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIARIZE_DIR, ROOT, embedBinaryName, fetchModel, silentWav } from './fetch-diarize.mjs';

const load = f => import(pathToFileURL(path.join(ROOT, 'dist-electron', f)).href);
const { startJob, BINARY, DIARIZE_CONFIG, SEGMENTATION_FILE, EMBEDDING_FILE } = await load('diarize-worker.js');
const { cosine, soloRanges, startEmbed, VOICE_MIN } = await load('voice-embed.js');
const { matchVoices, MATCH, MARGIN } = await load('voice-store.js');

const RATE = 16000; const DATA = path.join(ROOT, 'resources', 'voices-data');
const SET = { file: 'test-clean.tar.gz', url: 'https://www.openslr.org/resources/12/test-clean.tar.gz', sha256: '39fde525e59672dc6d1551919b1478f724438a95aa55f874b576be21967e6c23' };
const tmp = mkdtempSync(path.join(tmpdir(), 'tawny-voices-measure-'));
const model = path.join(DIARIZE_DIR, EMBEDDING_FILE);
/** Số ngẫu nhiên lặp lại được */
let seed = 154; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const shuffle = a => a.map(x => [rnd(), x]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
const pct = (a, b) => `${(100 * a / Math.max(1, b)).toFixed(1)}% (${a}/${b})`;

const sh = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 1 << 28, encoding: 'buffer' }, (e, out, err) => (e ? reject(new Error(`${cmd}: ${String(err || e.message).trim().split('\n').slice(-3).join(' | ')}`)) : resolve(out))));
/** Chạy fn cho từng mục, nhiều nhất n việc một lúc; giữ thứ tự */
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; }
/** PCM 16 kHz mono của mọi câu trong một chương, đã qua Opus như trong cuộc gọi */
async function chapterPcm(dir, id) {
  const list = path.join(tmp, `${id}.txt`); const opus = path.join(tmp, `${id}.ogg`);
  writeFileSync(list, readdirSync(dir).filter(f => f.endsWith('.flac')).sort().map(f => `file '${path.join(dir, f)}'\n`).join(''));
  await sh('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-t', '60', '-c:a', 'libopus', '-application', 'voip', '-b:a', '16k', opus]);
  return sh('ffmpeg', ['-v', 'error', '-i', opus, '-ar', String(RATE), '-ac', '1', '-f', 's16le', '-']);
}
function wavFile(name, pcm) {
  const f = path.join(tmp, name); const h = silentWav(0); h.writeUInt32LE(36 + pcm.length, 4); h.writeUInt32LE(pcm.length, 40);
  writeFileSync(f, Buffer.concat([h, pcm])); return f;
}
async function embed(wav, people) {
  const r = await startEmbed({ bin: path.join(DIARIZE_DIR, embedBinaryName()), embedding: model, wav, threads: 4 }, people).done;
  if (!r.ok) throw new Error(r.message);
  return r.voices;
}

/** Một lượt nhận: hồ sơ của `known`, người nói ở cuộc họp sau gồm `known` và `strangers`. Mỗi người nói xét riêng */
function trial(voices, known, strangers, opt) {
  const profiles = known.map(p => ({ name: p, embedding: voices.get(`${p}/0`) }));
  const n = { known: 0, right: 0, wrong: 0, stranger: 0, false: 0 };
  const ask = (p, k) => [...matchVoices(new Map([['x', voices.get(`${p}/${k}`)]]), profiles, [], opt).values()][0];
  for (const p of known) for (let k = 1; voices.has(`${p}/${k}`); k++) { n.known++; const got = ask(p, k); if (got === p) n.right++; else if (got) n.wrong++; }
  for (const p of strangers) for (let k = 0; voices.has(`${p}/${k}`); k++) { n.stranger++; if (ask(p, k)) n.false++; }
  return n;
}
/** Cộng 200 lượt với 10 người có hồ sơ và 10 người lạ lấy ngẫu nhiên trong `people` */
function rounds(voices, people, opt) {
  const sum = { known: 0, right: 0, wrong: 0, stranger: 0, false: 0 }; seed = 154;
  const many = people.filter(p => voices.has(`${p}/1`));
  for (let i = 0; i < 200; i++) {
    const known = shuffle(many).slice(0, 10); const strangers = shuffle(people.filter(p => !known.includes(p))).slice(0, 10);
    const n = trial(voices, known, strangers, opt); for (const k of Object.keys(sum)) sum[k] += n[k];
  }
  return sum;
}
const falseRate = n => n.false / n.stranger; const wrongRate = n => (n.false + n.wrong) / (n.known + n.stranger);

try {
  mkdirSync(DATA, { recursive: true });
  const root = path.join(DATA, 'LibriSpeech', 'test-clean');
  if (!existsSync(root)) await sh('tar', ['-xzf', await fetchModel(SET, { dir: DATA }), '-C', DATA]);
  const speakers = readdirSync(root).filter(d => /^\d+$/.test(d)).sort();
  const chapters = speakers.flatMap(p => readdirSync(path.join(root, p)).sort().map((c, k) => [`${p}/${k}`, path.join(root, p, c)]));
  const pcm = new Map(await pool(chapters, 4, async ([k, dir], i) => [k, await chapterPcm(dir, i)]));
  // Mọi chương nối thành một file, mỗi chương là một khoảng giờ
  const spans = new Map(); let at = 0;
  for (const [k, b] of pcm) { spans.set(k, [at, at + b.length / 2 / RATE]); at += b.length / 2 / RATE; }
  const all = wavFile('all.wav', Buffer.concat([...pcm.values()]));
  const t0 = Date.now();
  const cut = seconds => new Map([...spans].map(([k, [s, e]]) => [k, [[s, Math.min(e, s + seconds)]]]));
  const full = await embed(all, cut(40));
  console.log(`${speakers.length} người, ${pcm.size} chương; nghe ${Math.round(at / 60)} phút trong ${Math.round((Date.now() - t0) / 1000)} s`);

  const vec = v => new Map([...v].map(([k, x]) => [k, x.embedding]));
  const base = vec(full); const same = [], diff = []; const keys = [...base.keys()];
  keys.forEach((a, i) => keys.slice(i + 1).forEach(b => (a.split('/')[0] === b.split('/')[0] ? same : diff).push(cosine(base.get(a), base.get(b)))));
  const q = (a, f) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(f * a.length))].toFixed(3);
  console.log(`cosine cùng người (${same.length} cặp): thấp nhất ${q(same, 0)}, 5% ${q(same, 0.05)}, giữa ${q(same, 0.5)}`);
  console.log(`cosine khác người (${diff.length} cặp): giữa ${q(diff, 0.5)}, 95% ${q(diff, 0.95)}, 99% ${q(diff, 0.99)}, cao nhất ${q(diff, 1)}`);

  const half = [speakers.filter((_, i) => i % 2 === 0), speakers.filter((_, i) => i % 2)];
  console.log('\nngưỡng  khoảng cách  nhận đúng        nhầm người lạ     tên sai trên mọi người nói');
  const line = (match, margin, people, v = base) => { const n = rounds(v, people, { match, margin }); console.log(`${match.toFixed(2)}    ${margin.toFixed(2)}         ${pct(n.right, n.known).padEnd(16)} ${pct(n.false, n.stranger).padEnd(17)} ${pct(n.false + n.wrong, n.known + n.stranger)}`); return n; };
  for (const margin of [0, 0.1]) for (const match of [0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7]) line(match, margin, speakers);
  console.log('\nchọn trên nửa này, đo trên nửa kia (ngưỡng thấp nhất có nhầm người lạ ≤ 1%, khoảng cách đang dùng):');
  for (const [calib, test] of [half, [half[1], half[0]]]) {
    let match = 0.3; while (match < 0.95 && falseRate(rounds(base, calib, { match, margin: MARGIN })) > 0.01) match += 0.01;
    line(match, MARGIN, test);
  }
  console.log(`\nngưỡng app đang dùng (${MATCH}, ${MARGIN}) theo số giây lời nói ở cuộc họp sau (VOICE_MIN ${VOICE_MIN}):`);
  for (const s of [VOICE_MIN, 15]) {
    const short = vec(await embed(all, cut(s))); const v = new Map([...short].map(([k, x]) => [k, k.endsWith('/0') ? base.get(k) : x]));
    process.stdout.write(`${String(s).padStart(3)} s  `); line(MATCH, MARGIN, speakers, v);
  }

  // Cả đường đi: mỗi cuộc họp 3 người, mỗi người 3 lượt 6–12 giây xen kẽ, cách nhau 0,6 giây
  const meeting = (who, k, name) => {
    const cur = new Map(who.map(p => [p, 0])); const parts = []; const truth = []; let t = 0;
    for (let i = 0; i < 9; i++) {
      const p = who[i % 3]; const b = pcm.get(`${p}/${k}`); const len = Math.round((6 + 6 * rnd()) * RATE) * 2; const from = cur.get(p);
      const x = b.subarray(from, from + len); cur.set(p, from + len); parts.push(x, Buffer.alloc(RATE * 0.6 * 2)); truth.push([t, t + x.length / 2 / RATE, p]); t += x.length / 2 / RATE + 0.6;
    }
    return { wav: wavFile(name, Buffer.concat(parts)), truth };
  };
  const hear = async m => {
    const r = await startJob({ wav: m.wav, bin: path.join(DIARIZE_DIR, BINARY), segmentation: path.join(DIARIZE_DIR, SEGMENTATION_FILE), embedding: model, ...DIARIZE_CONFIG }).done;
    if (!r.ok) throw new Error(r.message);
    const ids = [...new Set(r.segments.map(s => s[2]))];
    const voices = await embed(m.wav, new Map(ids.map(k => [k, soloRanges(r.segments, k)])));
    // Người thật của một cụm: người có nhiều giây chồng lên cụm đó nhất
    return [...voices].map(([k, v]) => { const sum = {}; for (const [s, e, c] of r.segments) if (c === k) for (const [a, b, p] of m.truth) sum[p] = (sum[p] || 0) + Math.max(0, Math.min(e, b) - Math.max(s, a)); return { k, v: v.embedding, who: Object.entries(sum).sort((x, y) => y[1] - x[1])[0][0] }; });
  };
  seed = 154; const n = { known: 0, right: 0, wrong: 0, stranger: 0, false: 0, clusters: 0, meetings: 0, people: 0 };
  const order = shuffle(speakers.filter(p => pcm.has(`${p}/1`)));
  const pairs = Array.from({ length: Math.floor(order.length / 4) }, (_, i) => { const [a, b, c, stranger] = order.slice(i * 4, i * 4 + 4); return { stranger, m: [meeting([a, b, c], 0, `a${i}.wav`), meeting([a, b, stranger], 1, `b${i}.wav`)] }; });
  const heard = await pool(pairs.flatMap(p => p.m), 2, hear);
  for (const [i, { stranger }] of pairs.entries()) {
    const first = heard[i * 2]; const next = heard[i * 2 + 1];
    const profiles = [...new Map(first.map(x => [x.who, x])).values()].map(x => ({ name: x.who, embedding: x.v }));
    const got = matchVoices(new Map(next.map(x => [x.k, x.v])), profiles);
    n.meetings++; n.clusters += next.length; n.people += new Set(next.filter(x => got.get(x.k) === x.who).map(x => x.who)).size;
    for (const x of next) { const name = got.get(x.k); if (x.who === stranger) { n.stranger++; if (name) n.false++; } else { n.known++; if (name === x.who) n.right++; else if (name) n.wrong++; } }
  }
  console.log(`\ncả đường đi, ${n.meetings} cặp cuộc họp 3 người (${n.clusters} người nói tách ra ở cuộc họp sau, đúng ra là ${n.meetings * 3}):`);
  console.log(`người có hồ sơ được nhận ${pct(n.people, n.meetings * 2)}; tính theo người nói tách ra: nhận đúng ${pct(n.right, n.known)} (một người bị tách làm hai thì chỉ một bên có tên), nhầm người lạ ${pct(n.false, n.stranger)}, tên sai ${pct(n.false + n.wrong, n.known + n.stranger)}`);
} finally { rmSync(tmp, { recursive: true, force: true }); }
