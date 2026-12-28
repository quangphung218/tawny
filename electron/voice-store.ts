import { randomUUID } from 'node:crypto';
import { open, readFile, rename, rm } from 'node:fs/promises';
import { cosine, meanVoice, type Voice } from './voice-embed.js';

/* Hồ sơ giọng nói (#154): <userData>/voices.json, quyền 0600, chỉ tiến trình chính đọc và ghi. Không import electron.
   - File có mặt là công tắc đang bật. Tắt hay Xoá toàn bộ là xoá file, nên không có trạng thái "đã tắt mà hồ sơ còn".
   - Hồ sơ chỉ sinh ra từ set() khi renderer báo người dùng đã đặt tên lúc công tắc bật; sửa dòng hay gộp người không sinh hồ sơ. Mỗi mẫu nhớ ghi chú và người nói của nó, để đổi tên, gộp,
     xoá tên hay Hoàn tác chuyển đúng mẫu đó.
   - spkN chỉ có nghĩa trong một lượt tách (split, renderer đặt: src/transcript/voice-names.ts). Mẫu, giọng chờ và người chờ nghe lại đều nhớ
     lượt của mình: lệnh của lượt này không chạm được giọng của lượt khác. Dữ liệu cũ không có split là lượt ''.
   - Giọng của người chưa đặt tên chỉ nằm trong bộ nhớ (pending), mất khi thoát app.
   - Mọi lần đọc rồi ghi đi qua một hàng đợi. erase() tăng gen trước: việc đang chạy từ trước đó không ghi lại được gì. */

/** Khớp giọng, đo bằng scripts/voices-measure.mjs. MATCH: cosine thấp nhất để điền tên. MARGIN: phải hơn hồ sơ thứ hai chừng này. */
export const MATCH = 0.6, MARGIN = 0.1;
/** Số mẫu giữ cho mỗi người, bỏ mẫu cũ nhất; số ghi chú có giọng chưa đặt tên giữ trong bộ nhớ */
export const SAMPLES_MAX = 10, NOTES_MAX = 30;

interface Sample { note: string; /** lượt tách; thiếu ở mẫu cũ */ split?: string; /** người nói lúc tách */ spk: string; /** người nói đang giữ giọng này (khác spk sau khi gộp) */ who: string; at: number; seconds: number; embedding: number[] }
interface Profile { id: string; name: string; updatedAt: number; samples: Sample[] }
interface Data { version: 1; model: string; profiles: Profile[] }
interface Heard { spk: string; who: string; voice: Voice }
/** Một lần gộp, để Hoàn tác trả đúng các giọng đã chuyển. saved: người bị gộp có mẫu trong hồ sơ. wanted: người đó đang chờ nghe lại.
    stale: sau khi gộp đã nghe lại, không còn tách được giọng cũ */
interface Merge { at: string; to: string; /** tên hồ sơ của người bị gộp */ fromName: string; voices: Set<string>; saved: boolean; wanted: boolean; stale: boolean }
const mergeKey = (at: string, from: string, to: string) => JSON.stringify([at, from, to]);
/** Khoá của một lượt tách trong bộ nhớ */
const placeOf = (note: string, split: string) => JSON.stringify([note, split]);
const noteOfPlace = (at: string): string => JSON.parse(at)[0];
/** Phần file ghi âm trong id của lượt tách ('<file>.<lượt>') */
const fileOf = (split = '') => split.split('.')[0];
const rounded = (v: number[]) => v.map(x => +x.toFixed(5));
const voiceKey = (h: Heard) => JSON.stringify([h.spk, h.voice.embedding]);

/** Thứ duy nhất renderer nhận được về một hồ sơ: không có embedding */
export interface VoiceRow { id: string; name: string; count: number; updatedAt: number }
export interface VoiceState { on: boolean; /** không đọc được voices.json: không nhận giọng, không ghi đè; xoá hết hoặc tắt được */ broken: boolean; profiles: VoiceRow[] }
/** id: người nói đang giữ giọng. to: các dòng của id vừa gộp hết sang người này. back: hoàn tác lần gộp từ id sang to.
    redo: các dòng của id vừa đổi một phần, giọng đã nhớ có thể lẫn người khác: tính lại từ file ghi âm. heard: vừa tính lại xong.
    keep (cùng redo): tên đang là gợi ý, nên mẫu đã có ở lại hồ sơ của nó.
    name: tên người dùng đã đặt, null là không còn tên (tên chung, tên chưa xác nhận, hay chính người dùng) */
export interface VoiceChange { id: string; to?: string; back?: boolean; redo?: boolean; keep?: boolean; heard?: boolean; name: string | null }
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
  /** Lượt tách (placeOf) → người nói → tên: người dùng đã đặt tên lúc công tắc bật, mà app chưa có giọng hay giọng đang giữ có thể lẫn người khác.
      Chỉ những người này được nghe lại. Xoá mẫu thì bỏ khỏi đây, nên việc nghe lại đang chờ hay đang chạy không tạo lại mẫu đã xoá. */
  private wants = new Map<string, Map<string, string>>();
  private merges = new Map<string, Merge>();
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
  private forget() { this.gen++; this.heard.clear(); this.pending.clear(); this.wants.clear(); this.merges.clear(); }
  /** Xoá hết hồ sơ, công tắc vẫn bật. File hỏng cũng thay bằng file trống. */
  clear(): Promise<void> {
    this.forget();
    return this.run(async () => { this.forget(); if (await this.read() !== null) await this.write(this.empty()); });
  }
  remove(id: string): Promise<void> {
    return this.run(async () => {
      const d = await this.read(); if (d === null || d === 'bad') return;
      const gone = d.profiles.find(p => p.id === id); if (!gone) return;
      // Theo tên, và theo mẫu: tên trong danh sách chờ có thể khác tên hiện tại của hồ sơ
      const key = keyOf(gone.name); const mine = new Set(gone.samples.map(x => JSON.stringify([placeOf(x.note, x.split || ''), x.who])));
      for (const [at, w] of this.wants) for (const [who, name] of w) if (keyOf(name) === key || mine.has(JSON.stringify([at, who]))) { w.delete(who); this.remember(at, (this.pending.get(at) || []).filter(h => h.who !== who)); }
      for (const m of this.merges.values()) if (keyOf(m.fromName) === key) m.saved = m.wanted = false;
      await this.write({ ...d, profiles: d.profiles.filter(p => p !== gone) });
    });
  }

  /** Giọng của từng cụm vừa tách, chờ renderer báo cụm nào là người nói nào (bind) */
  hear(run: string, voices: Map<number, Voice>, gen: number) { if (gen === this.gen) this.heard.set(run, voices); }
  dropHeard(prefix: string) { for (const k of [...this.heard.keys()]) if (k.startsWith(prefix)) this.heard.delete(k); }
  /** Nhớ giọng của các người nói trong lượt tách vừa xong, trả tên gợi ý; null khi đang tắt. Không nghe được giọng nào thì coi như mọi người đều mới.
      Mẫu của lượt trước, cùng file ghi âm, theo giọng sang lượt này: cùng người nói thì là kept, người nói khác (thứ tự đảo) thì là gợi ý. Không còn giọng
      nào giống, hay file đã khác, thì mẫu vẫn thuộc hồ sơ nhưng thôi gắn với ghi chú. taken: tên của người nói không qua tách.
      named: người nói → lượt mà ghi chú có tên đã xác nhận. Khác lượt của mẫu (app đóng trước khi ghi chú kịp lưu) thì không phải kept. */
  bind(run: string, note: string, speakers: Record<string, number>, taken: string[], split = '', named?: Record<string, string>): Promise<Bound | null> {
    const voices = this.heard.get(run) || new Map<number, Voice>(); this.heard.delete(run); const gen = this.gen; const at = placeOf(note, split);
    return this.run(async () => {
      // Việc đang chờ của các lượt trước không còn đúng người
      for (const m of [this.wants, this.pending]) for (const k of [...m.keys()]) if (noteOfPlace(k) === note) m.delete(k);
      for (const [k, m] of this.merges) if (noteOfPlace(m.at) === note) this.merges.delete(k);
      const d = await this.read(); if (d === null || d === 'bad' || gen !== this.gen) return null;
      if (!this.usable(d)) { d.model = this.model; d.profiles = []; }
      const list = Object.entries(speakers).flatMap(([spk, cluster]): Heard[] => { const voice = voices.get(cluster); return voice ? [{ spk, who: spk, voice }] : []; });
      const profiles = d.profiles.map(p => ({ name: p.name, embedding: voiceOf(p) }));
      const before = JSON.stringify(d.profiles); const kept: string[] = []; const moved: Record<string, string> = {}; const used = new Set(taken.map(keyOf));
      const holds = new Map<Profile, Heard>(); const free = () => list.filter(h => ![...holds.values()].includes(h));
      const near = (h: Heard, x: Sample) => cosine(h.voice.embedding, x.embedding) >= MATCH;
      const old = d.profiles.flatMap(p => p.samples.filter(x => x.note === note).map(x => ({ p, x, same: fileOf(x.split) === fileOf(split) })));
      for (const { p, x, same } of old) { const h = same && (!named || (named[x.who] ?? '') === (x.split ?? '')) && !holds.has(p) && free().find(k => k.spk === x.who && near(k, x)); if (h) { holds.set(p, h); kept.push(h.spk); } }
      for (const { p, x, same } of old) {
        if (!same || holds.has(p) || used.has(keyOf(p.name))) continue;
        const [name] = matchVoices(new Map([['x', x.embedding]]), free().map(h => ({ name: h.spk, embedding: h.voice.embedding }))).values();
        const h = list.find(k => k.spk === name); if (h) { holds.set(p, h); moved[h.spk] = p.name; }
      }
      for (const { p, x, same } of old) { const h = holds.get(p); if (same && h && near(h, x)) { x.who = h.spk; if (split) x.split = split; } else { x.note = x.spk = x.who = ''; delete x.split; } }
      const busy = [...taken, ...[...holds.keys()].map(p => p.name)]; const rest = free();
      const names = matchVoices(new Map(rest.map(h => [h.spk, h.voice.embedding])), profiles, busy);
      this.remember(at, rest);
      if (JSON.stringify(d.profiles) !== before) await this.write(d);
      return { names: { ...Object.fromEntries(names), ...moved }, kept };
    });
  }
  private remember(at: string, list: Heard[]) {
    this.pending.delete(at); if (list.length) this.pending.set(at, list);
    for (const k of this.pending.keys()) { if (this.pending.size <= NOTES_MAX) break; this.pending.delete(k); }
  }
  /** Người này còn cần nghe lại */
  wanted(note: string, who: string, split = '') { return !!this.wants.get(placeOf(note, split))?.has(who); }
  /** Giọng tính lại từ file ghi âm, của những người còn cần nghe lại */
  add(note: string, all: Map<string, Voice>, gen: number, split = '') {
    if (gen !== this.gen) return;
    const at = placeOf(note, split); const voices = new Map([...all].filter(([who]) => this.wanted(note, who, split)));
    const old = (this.pending.get(at) || []).filter(h => !voices.has(h.who));
    this.remember(at, [...old, ...[...voices].map(([spk, voice]) => ({ spk, who: spk, voice }))]);
  }

  /** Người dùng vừa đặt, đổi, xoá tên, hay vừa chuyển dòng giữa các người nói. need: người cần nghe lại từ file ghi âm.
      Chỉ lệnh đặt tên (không to, back, redo, heard) mới đưa một người chưa có mẫu vào hồ sơ. Các lệnh khác chỉ chuyển, thay hay bỏ mẫu đang có. */
  set(note: string, changes: VoiceChange[], split = ''): Promise<{ need: string[] }> {
    return this.run(async () => {
      const d = await this.read(); if (d === null || d === 'bad') return { need: [] };
      if (!this.usable(d)) { d.model = this.model; d.profiles = []; }
      const need: string[] = []; const before = JSON.stringify(d.profiles);
      for (const c of changes) this.apply(d, note, split, c, need);
      d.profiles = d.profiles.filter(p => p.samples.length);
      if (JSON.stringify(d.profiles) !== before) await this.write(d);
      return { need };
    });
  }
  private apply(d: Data, note: string, split: string, c: VoiceChange, need: string[]) {
    const at = placeOf(note, split); const here = (x: Sample) => x.note === note && (x.split || '') === split;
    const wants = this.wants.get(at) || new Map<string, string>(); this.wants.set(at, wants);
    const name = c.name && cleanName(c.name);
    const ask = (who: string, as: string) => { wants.set(who, as); need.push(who); };
    /** Lấy ra khỏi hồ sơ, hay khỏi giọng chưa có tên, các giọng của ghi chú này */
    const take = (ok: (h: Heard) => boolean) => {
      const out: Heard[] = [];
      for (const p of d.profiles) p.samples = p.samples.filter(s => { const h = { spk: s.spk, who: s.who, voice: { embedding: s.embedding, seconds: s.seconds } }; if (!here(s) || !ok(h)) return true; out.push(h); return false; });
      return out;
    };
    const takeWaiting = (ok: (h: Heard) => boolean) => { const all = this.pending.get(at) || []; this.remember(at, all.filter(h => !ok(h))); return all.filter(ok).map(h => ({ ...h, voice: { ...h.voice, embedding: rounded(h.voice.embedding) } })); };
    const keep = (who: string, got: Heard[], as: string | null) => {
      const moved = got.map(h => ({ ...h, who }));
      if (!as) this.remember(at, [...(this.pending.get(at) || []), ...moved]);
      else if (moved.length) { const now = this.now(); this.learn(d, as, moved.map(h => ({ note, ...(split ? { split } : {}), spk: h.spk, who, at: now, seconds: h.voice.seconds, embedding: h.voice.embedding })), now); }
    };
    const holder = (who: string) => d.profiles.find(p => p.samples.some(s => here(s) && s.who === who));
    const mine = (h: Heard) => h.who === c.id;

    if (c.redo) {
      takeWaiting(mine);
      if (!name) { if (!c.keep) take(mine); wants.delete(c.id); } else if (wants.has(c.id) || holder(c.id)) ask(c.id, name); // mẫu cũ ở lại tới khi có mẫu mới
      return;
    }
    if (c.back) {
      const key = mergeKey(at, c.id, c.to || ''); const m = this.merges.get(key); if (!m || !c.to) return;
      this.merges.delete(key); const to = c.to; const as = m.saved ? name || m.fromName : null; // tên đang là gợi ý thì mẫu về hồ sơ cũ
      if (m.stale) { // đã nghe lại khi còn gộp: mẫu của người nhận lẫn cả hai người, tính lại từng người
        const p = holder(to); take(h => h.who === to); takeWaiting(h => h.who === to); if (p) ask(to, p.name); if (as) ask(c.id, as);
        return;
      }
      const ours = (h: Heard) => h.who === to && m.voices.has(voiceKey(h));
      keep(c.id, [...take(ours), ...takeWaiting(ours)], as); if (m.wanted && name) ask(c.id, name);
      return;
    }
    if (c.to) {
      const to = c.to; const from = holder(c.id); const wanted = wants.has(c.id); wants.delete(c.id);
      const got = [...take(mine), ...takeWaiting(mine)];
      this.merges.set(mergeKey(at, c.id, to), { at, to, fromName: from ? from.name : '', voices: new Set(got.map(voiceKey)), saved: !!from, wanted, stale: false });
      const known = !!name && (wants.has(to) || !!holder(to)); keep(to, got, known ? name : null);
      if (known && (wanted || wants.has(to))) ask(to, name);
      return;
    }
    const stale = wants.has(c.id); const waiting = (this.pending.get(at) || []).some(mine);
    if (c.heard && !(name && stale && waiting)) return; // không nghe được gì mới, hay mẫu đã bị xoá trong lúc nghe
    const old = take(mine); const fresh = takeWaiting(mine);
    if (stale && fresh.length) for (const m of this.merges.values()) if (m.at === at && m.to === c.id) m.stale = true;
    if (!name) { wants.delete(c.id); keep(c.id, stale ? fresh : [...old, ...fresh], null); return; }
    keep(c.id, stale && fresh.length ? fresh : [...old, ...fresh], name);
    if (fresh.length || (old.length && !stale)) wants.delete(c.id); else ask(c.id, name);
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
      // Hồ sơ đổi tên: các việc đang chờ dưới tên cũ là của hồ sơ này, để xoá hồ sơ thì bỏ theo
      for (const w of this.wants.values()) for (const [who, as] of w) if (keyOf(as) === keyOf(o.name)) w.set(who, name);
      for (const m of this.merges.values()) if (keyOf(m.fromName) === keyOf(o.name)) m.fromName = name;
    }
    p.samples = [...p.samples, ...samples].sort((a, b) => a.at - b.at).slice(-SAMPLES_MAX);
  }
}
