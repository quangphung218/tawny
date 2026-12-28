import { randomUUID } from 'node:crypto';
import { open, readFile, rename, rm } from 'node:fs/promises';
import { cosine, meanVoice, type Voice } from './voice-embed.js';

/* Hồ sơ giọng nói (#154): <userData>/voices.json, quyền 0600, chỉ tiến trình chính đọc và ghi. Không import electron.
   - File có mặt là công tắc đang bật. Tắt hay Xoá toàn bộ là xoá file, nên không có trạng thái "đã tắt mà hồ sơ còn".
   - Hồ sơ chỉ sinh ra từ set() khi renderer báo người dùng đã đặt tên. Mỗi mẫu nhớ ghi chú và người nói của nó, để đổi tên, gộp,
     xoá tên hay Hoàn tác chuyển đúng mẫu đó.
   - Giọng của người chưa đặt tên chỉ nằm trong bộ nhớ (pending), mất khi thoát app.
   - Mọi lần đọc rồi ghi đi qua một hàng đợi. erase() tăng gen trước: việc đang chạy từ trước đó không ghi lại được gì. */

/** Khớp giọng, đo bằng scripts/voices-measure.mjs. MATCH: cosine thấp nhất để điền tên. MARGIN: phải hơn hồ sơ thứ hai chừng này. */
export const MATCH = 0.6, MARGIN = 0.1;
/** Số mẫu giữ cho mỗi người, bỏ mẫu cũ nhất; số ghi chú có giọng chưa đặt tên giữ trong bộ nhớ */
export const SAMPLES_MAX = 10, NOTES_MAX = 30;

interface Sample { note: string; /** người nói lúc tách */ spk: string; /** người nói đang giữ giọng này (khác spk sau khi gộp) */ who: string; at: number; seconds: number; embedding: number[] }
interface Profile { id: string; name: string; updatedAt: number; samples: Sample[] }
interface Data { version: 1; model: string; profiles: Profile[] }
interface Heard { spk: string; who: string; voice: Voice }

/** Thứ duy nhất renderer nhận được về một hồ sơ: không có embedding */
export interface VoiceRow { id: string; name: string; count: number; updatedAt: number }
export interface VoiceState { on: boolean; /** không đọc được voices.json: không nhận giọng, không ghi đè; xoá hết hoặc tắt được */ broken: boolean; profiles: VoiceRow[] }
/** id: người nói đang giữ giọng. to: các dòng của id vừa gộp hết sang người này. back: hoàn tác lần gộp, id là người nói lúc tách.
    redo: các dòng của id vừa đổi một phần, giọng đã nhớ có thể lẫn người khác: bỏ nó, tính lại từ file ghi âm.
    name: tên người dùng đã đặt, null là không còn tên (tên chung, tên chưa xác nhận, hay chính người dùng) */
export interface VoiceChange { id: string; to?: string; back?: boolean; redo?: boolean; name: string | null }
/** names: tên gợi ý theo người nói. kept: người nói vẫn mang đúng giọng mà người dùng đã đặt tên ở lần tách trước của ghi chú này */
export interface Bound { names: Record<string, string>; kept: string[] }

const NAME_MAX = 40;
export const cleanName = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
const keyOf = (s: string) => cleanName(s).toLowerCase();
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
/** Một tên viết ngắn hay viết không dấu của tên kia: "Lan" và "Phạm Lan", "pham lan" và "Phạm Lan". "Thúy" và "Thùy" thì không. */
export function sameNameLonger(a: string, b: string): boolean {
  const [short, long] = [keyOf(a).split(' '), keyOf(b).split(' ')].sort((x, y) => x.length - y.length);
  const same = (x: string, y: string) => x === y || (fold(x) === fold(y) && (x === fold(x) || y === fold(y)));
  return short.every(x => long.some(y => same(x, y)));
}

const voiceOf = (p: Profile) => meanVoice(p.samples);
/** Người nói → hồ sơ. Chỉ điền khi chắc: đủ MATCH, hơn hồ sơ thứ hai MARGIN, và mỗi hồ sơ cho một người (điểm cao nhận trước).
    Hồ sơ hợp nhất đã có người giữ thì để trống, không lấy hồ sơ thứ hai. taken: tên đang dùng trong ghi chú. */
export function matchVoices<K>(voices: Map<K, number[]>, profiles: { name: string; embedding: number[] }[], taken: string[] = [], { match = MATCH, margin = MARGIN } = {}): Map<K, string> {
  const used = new Set(taken.map(keyOf)); const out = new Map<K, string>();
  const best = [...voices].flatMap(([who, v]) => {
    const s = profiles.map(p => ({ who, name: p.name, score: cosine(v, p.embedding) })).sort((a, b) => b.score - a.score);
    return s[0] && s[0].score >= match && (!s[1] || s[0].score - s[1].score >= margin) ? [s[0]] : [];
  }).sort((a, b) => b.score - a.score);
  for (const b of best) { const k = keyOf(b.name); if (used.has(k)) continue; used.add(k); out.set(b.who, b.name); }
  return out;
}

const isSample = (s: any): s is Sample => !!s && typeof s.note === 'string' && typeof s.spk === 'string' && typeof s.who === 'string' && Array.isArray(s.embedding) && s.embedding.length > 0 && s.embedding.every(Number.isFinite) && Number.isFinite(s.seconds) && Number.isFinite(s.at);
const isProfile = (p: any): p is Profile => !!p && typeof p.id === 'string' && typeof p.name === 'string' && Number.isFinite(p.updatedAt) && Array.isArray(p.samples) && p.samples.every(isSample);

export class VoiceStore {
  /** Tăng mỗi lần xoá: việc nền so gen lúc bắt đầu và lúc xong */
  gen = 0;
  private heard = new Map<string, Map<number, Voice>>();
  private pending = new Map<string, Heard[]>();
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private file: string, private model: string, private now: () => number = Date.now) {}

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(fn); this.queue = p.catch(() => {});
    return p;
  }
  /** null: đang tắt; 'bad': có file mà không đọc được */
  private async read(): Promise<Data | null | 'bad'> {
    let text: string;
    try { text = await readFile(this.file, 'utf8'); } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : 'bad'; }
    try {
      const d = JSON.parse(text);
      return d?.version === 1 && typeof d.model === 'string' && Array.isArray(d.profiles) && d.profiles.every(isProfile) ? d : 'bad';
    } catch { return 'bad'; }
  }
  /** File tạm 0600 rồi đổi tên: tắt máy giữa chừng thì còn bản cũ. 'wx' sau khi xoá: không ghi theo symlink có sẵn. */
  private async write(d: Data) {
    const tmp = `${this.file}.tmp`; await rm(tmp, { force: true });
    const f = await open(tmp, 'wx', 0o600);
    try { await f.writeFile(JSON.stringify(d)); await f.sync(); } finally { await f.close(); }
    await rename(tmp, this.file);
  }
  private empty(): Data { return { version: 1, model: this.model, profiles: [] }; }
  /** Model đổi thì vector cũ không so được với vector mới */
  private usable(d: Data) { return d.model === this.model; }

  isOn(): Promise<boolean> { return this.run(async () => { const d = await this.read(); return d !== null && d !== 'bad'; }); }
  state(): Promise<VoiceState> {
    return this.run(async () => {
      const d = await this.read(); if (d === null || d === 'bad') return { on: d === 'bad', broken: d === 'bad', profiles: [] };
      return { on: true, broken: false, profiles: d.profiles.map(p => ({ id: p.id, name: p.name, count: p.samples.length, updatedAt: p.updatedAt })).sort((a, b) => a.name.localeCompare(b.name, 'vi')) };
    });
  }
  enable(): Promise<void> { return this.run(async () => { if (await this.read() === null) await this.write(this.empty()); }); }
  /** Tắt, Xoá toàn bộ: bỏ mọi giọng trong bộ nhớ ngay, rồi xoá file */
  erase(): Promise<void> {
    this.forget();
    return this.run(async () => { this.forget(); await rm(`${this.file}.tmp`, { force: true }); await rm(this.file, { force: true }); });
  }
  private forget() { this.gen++; this.heard.clear(); this.pending.clear(); }
  /** Xoá hết hồ sơ, công tắc vẫn bật. File hỏng cũng thay bằng file trống. */
  clear(): Promise<void> {
    this.forget();
    return this.run(async () => { this.forget(); if (await this.read() !== null) await this.write(this.empty()); });
  }
  remove(id: string): Promise<void> {
    return this.run(async () => {
      const d = await this.read(); if (d === null || d === 'bad') return;
      const left = d.profiles.filter(p => p.id !== id); if (left.length !== d.profiles.length) await this.write({ ...d, profiles: left });
    });
  }

  /** Giọng của từng cụm vừa tách, chờ renderer báo cụm nào là người nói nào (bind) */
  hear(run: string, voices: Map<number, Voice>, gen: number) { if (gen === this.gen) this.heard.set(run, voices); }
  dropHeard(prefix: string) { for (const k of [...this.heard.keys()]) if (k.startsWith(prefix)) this.heard.delete(k); }
  /** Nhớ giọng của các người nói trong ghi chú, trả tên gợi ý; null khi đang tắt. Không nghe được giọng nào thì coi như mọi người đều mới. Mẫu cũ của ghi chú này (lần tách trước) mà người nói
      giờ mang giọng khác thì vẫn thuộc hồ sơ, nhưng thôi gắn với người nói đó. taken: tên của người nói không qua tách. */
  bind(run: string, note: string, speakers: Record<string, number>, taken: string[]): Promise<Bound | null> {
    const voices = this.heard.get(run) || new Map<number, Voice>(); this.heard.delete(run); const gen = this.gen;
    return this.run(async () => {
      const d = await this.read(); if (d === null || d === 'bad' || gen !== this.gen) return null;
      if (!this.usable(d)) { d.model = this.model; d.profiles = []; }
      let list = Object.entries(speakers).flatMap(([spk, cluster]): Heard[] => { const voice = voices.get(cluster); return voice ? [{ spk, who: spk, voice }] : []; });
      const profiles = d.profiles.map(p => ({ name: p.name, embedding: voiceOf(p) }));
      const kept: string[] = []; const busy = [...taken]; let changed = false;
      for (const p of d.profiles) for (const s of p.samples.filter(x => x.note === note)) {
        const same = list.find(h => h.spk === s.who && cosine(h.voice.embedding, s.embedding) >= MATCH);
        if (same) { list = list.filter(h => h !== same); kept.push(same.spk); busy.push(p.name); } else { s.note = s.spk = s.who = ''; changed = true; }
      }
      const names = matchVoices(new Map(list.map(h => [h.spk, h.voice.embedding])), profiles, busy);
      this.remember(note, list);
      if (changed) await this.write(d);
      return { names: Object.fromEntries(names), kept };
    });
  }
  private remember(note: string, list: Heard[]) {
    this.pending.delete(note); if (list.length) this.pending.set(note, list);
    for (const k of this.pending.keys()) { if (this.pending.size <= NOTES_MAX) break; this.pending.delete(k); }
  }
  /** Giọng tính lại từ file ghi âm cho ghi chú không còn trong bộ nhớ */
  add(note: string, voices: Map<string, Voice>, gen: number) {
    if (gen !== this.gen) return;
    const old = (this.pending.get(note) || []).filter(h => !voices.has(h.who));
    this.remember(note, [...old, ...[...voices].map(([spk, voice]) => ({ spk, who: spk, voice }))]);
  }

  /** Người dùng vừa đặt, đổi, xoá tên hay gộp người nói. need: người có tên mà app chưa có giọng (đặt tên sau khi mở lại app). */
  set(note: string, changes: VoiceChange[]): Promise<{ need: string[] }> {
    return this.run(async () => {
      const d = await this.read(); if (d === null || d === 'bad') return { need: [] };
      if (!this.usable(d)) { d.model = this.model; d.profiles = []; }
      const need: string[] = []; const before = JSON.stringify(d.profiles); const at = this.now();
      for (const c of changes) {
        const mine = (x: { spk: string; who: string }) => (c.back ? x.spk === c.id : x.who === c.id); const who = c.to || c.id;
        const waiting = this.pending.get(note) || [];
        if (c.redo) {
          for (const p of d.profiles) p.samples = p.samples.filter(s => !(s.note === note && mine(s)));
          this.remember(note, waiting.filter(h => !mine(h))); if (c.name && cleanName(c.name)) need.push(who);
          continue;
        }
        const got: Heard[] = [
          ...d.profiles.flatMap(p => p.samples).filter(s => s.note === note && mine(s)).map(s => ({ spk: s.spk, who, voice: { embedding: s.embedding, seconds: s.seconds } })),
          ...waiting.filter(mine).map(h => ({ ...h, who })),
        ];
        const rest = waiting.filter(h => !mine(h));
        for (const p of d.profiles) p.samples = p.samples.filter(s => !(s.note === note && mine(s)));
        const name = c.name && cleanName(c.name);
        if (!name) { this.remember(note, [...rest, ...got]); continue; }
        this.remember(note, rest);
        if (!got.length) { need.push(who); continue; }
        this.learn(d, name, got.map(h => ({ note, spk: h.spk, who, at, seconds: h.voice.seconds, embedding: h.voice.embedding.map(x => +x.toFixed(5)) })), at);
      }
      d.profiles = d.profiles.filter(p => p.samples.length);
      if (JSON.stringify(d.profiles) !== before) await this.write(d);
      return { need };
    });
  }
  private learn(d: Data, name: string, samples: Sample[], at: number) {
    let p = d.profiles.find(x => keyOf(x.name) === keyOf(name));
    if (!p) { p = { id: randomUUID(), name, updatedAt: at, samples: [] }; d.profiles.push(p); }
    p.name = name; p.updatedAt = at;
    // "Lan" giờ là "Phạm Lan" và cùng giọng: một người, gộp hồ sơ. Để hai hồ sơ cùng giọng thì lần sau không hồ sơ nào hơn hẳn, app để trống mãi.
    // Hai tên cùng có trong một ghi chú là hai người
    const heard = meanVoice(samples); const here = new Set(samples.map(s => s.note));
    for (const o of d.profiles) {
      if (o === p || !o.samples.length || !sameNameLonger(o.name, name) || o.samples.some(s => here.has(s.note)) || cosine(voiceOf(o), heard) < MATCH) continue;
      p.samples.push(...o.samples); o.samples = [];
    }
    p.samples = [...p.samples, ...samples].sort((a, b) => a.at - b.at).slice(-SAMPLES_MAX);
  }
}
