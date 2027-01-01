// @vitest-environment node
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MARGIN, MATCH, matchVoices, sameNameLonger, SAMPLES_MAX, VoiceStore } from '../../electron/voice-store';
import { normalize, parseEmbeddings, pickPieces, PIECE_MAX, soloRanges, startEmbed, VOICE_MAX, VOICE_MIN, type Voice } from '../../electron/voice-embed';

/* Hồ sơ giọng nói (#154): electron/voice-store.ts trên file thật trong thư mục tạm, electron/voice-embed.ts với tiến trình giả.
   Vector trong test là số tự đặt, không phải giọng của ai. */

/** Vector 8 chiều: chủ yếu theo trục `who`, `mix` là phần lệch sang trục kế tiếp */
const vec = (who: number, mix = 0) => normalize(Array.from({ length: 8 }, (_, i) => (i === who ? 1 : i === (who + 1) % 8 ? mix : 0)));
const voice = (who: number, mix = 0): Voice => ({ embedding: vec(who, mix), seconds: 20 });
const LAN = 0, HUNG = 2, LA = 4;

let dir: string; let file: string; let s: VoiceStore; let clock = 0;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'tawny-voices-')); file = path.join(dir, 'voices.json'); clock = 1000; s = new VoiceStore(file, 'm.onnx', () => ++clock); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const saved = () => JSON.parse(readFileSync(file, 'utf8'));
const people = async () => Object.fromEntries((await s.state()).profiles.map(p => [p.name, p.count]));
/** Một lần tách của ghi chú: cụm k mang giọng voices[k], là người nói spk(k+2) */
async function meeting(note: string, voices: Voice[], taken: string[] = []) {
  const run = `1:${note}:${++clock}`; s.hear(run, new Map(voices.map((v, k) => [k, v])), s.gen);
  return s.bind(run, note, Object.fromEntries(voices.map((_, k) => [`spk${k + 2}`, k])), taken);
}

describe('khớp giọng', () => {
  const P = [{ name: 'Lan', embedding: vec(LAN) }, { name: 'Hùng', embedding: vec(HUNG) }];
  it('đủ ngưỡng thì điền tên; dưới ngưỡng, hay hai hồ sơ gần bằng nhau thì để trống', () => {
    expect(Object.fromEntries(matchVoices(new Map([['a', vec(LAN, 0.3)], ['b', vec(HUNG)], ['c', vec(LA)]]), P))).toEqual({ a: 'Lan', b: 'Hùng' });
    const far = normalize([MATCH - 0.02, 0, 0, 0, 0, 0, Math.sqrt(1 - (MATCH - 0.02) ** 2), 0]);
    expect(matchVoices(new Map([['a', far]]), P).size).toBe(0);
    const between = normalize([1, 0, 1 - MARGIN / 2, 0, 0, 0, 0, 0]);
    expect(matchVoices(new Map([['a', between]]), P).size).toBe(0);
  });
  it('hai cụm giống một hồ sơ: chỉ cụm gần hơn nhận tên; tên đang dùng thì không điền lần nữa', () => {
    expect(Object.fromEntries(matchVoices(new Map([['a', vec(LAN, 0.5)], ['b', vec(LAN)]]), P))).toEqual({ b: 'Lan' });
    expect(matchVoices(new Map([['a', vec(LAN)]]), P, ['lan ']).size).toBe(0);
  });
  it('tên ngắn và tên không dấu là một người; tên khác dấu thì không', () => {
    expect(sameNameLonger('Lan', 'Phạm Lan')).toBe(true); expect(sameNameLonger('pham lan', 'Phạm Lan')).toBe(true);
    expect(sameNameLonger('Thuý', 'Thuỳ')).toBe(false); expect(sameNameLonger('Lan', 'Hùng')).toBe(false);
  });
});

describe('voices.json', () => {
  it('đang tắt: không có file, đặt tên không tạo gì', async () => {
    expect(await meeting('n1', [voice(LAN)])).toBeNull();
    expect(await s.set('n1', [{ id: 'spk2', name: 'Lan' }])).toEqual({ need: [] });
    expect(await s.state()).toEqual({ on: false, broken: false, profiles: [] }); expect(readdirSync(dir)).toEqual([]);
  });
  it('bật, đặt hai tên, cuộc họp sau điền đúng hai tên dù thứ tự đảo; người lạ để trống', async () => {
    await s.enable(); expect(statSync(file).mode & 0o777).toBe(0o600);
    await meeting('n1', [voice(LAN), voice(HUNG)]); expect(saved().profiles).toEqual([]); // chưa đặt tên thì chưa ghi gì
    await s.set('n1', [{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }]);
    expect(await meeting('n2', [voice(HUNG, 0.2), voice(LA), voice(LAN, 0.2)])).toEqual({ names: { spk2: 'Hùng', spk4: 'Lan' }, kept: [] });
    expect(statSync(file).mode & 0o777).toBe(0o600); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 });
  });
  it('state không có embedding', async () => {
    await s.enable(); await meeting('n1', [voice(LAN)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]);
    expect(Object.keys((await s.state()).profiles[0]).sort()).toEqual(['count', 'id', 'name', 'updatedAt']);
    expect(JSON.stringify(await s.state())).not.toContain('embedding'); expect(saved().profiles[0].samples[0].embedding).toHaveLength(8);
  });
  it('đổi tên, xoá tên, gộp người và hoàn tác: mẫu đi theo', async () => {
    await s.enable(); await meeting('n1', [voice(LAN), voice(HUNG)]);
    await s.set('n1', [{ id: 'spk2', name: 'Hoa' }]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]); expect(await people()).toEqual({ Lan: 1 });
    await s.set('n1', [{ id: 'spk2', name: null }]); expect(await people()).toEqual({});
    await s.set('n1', [{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }]);
    await s.set('n1', [{ id: 'spk3', to: 'spk2', name: 'Lan' }]); expect(await people()).toEqual({ Lan: 2 });
    await s.set('n1', [{ id: 'spk3', to: 'spk2', back: true, name: 'Hùng' }]); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 });
  });
  it('chuyển hết dòng sang chính người dùng: không thành hồ sơ', async () => {
    await s.enable(); await meeting('n1', [voice(LAN)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]);
    await s.set('n1', [{ id: 'spk2', to: 'me', name: null }]); expect(await people()).toEqual({});
  });
  it('redo: giọng chưa có tên thì bỏ; mẫu đã có tên ở lại tới khi có giọng mới', async () => {
    await s.enable(); await meeting('n1', [voice(LAN, 0.9)]);
    expect(await s.set('n1', [{ id: 'spk2', redo: true, name: null }])).toEqual({ need: [] });
    expect(await s.set('n1', [{ id: 'spk2', name: 'Lan' }])).toEqual({ need: ['spk2'] }); expect(await people()).toEqual({});
    s.add('n1', new Map([['spk2', voice(LAN)]]), s.gen); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]); expect(await people()).toEqual({ Lan: 1 });
    expect(await s.set('n1', [{ id: 'spk2', redo: true, name: 'Lan' }])).toEqual({ need: ['spk2'] }); expect(await people()).toEqual({ Lan: 1 });
    const heard = [{ id: 'spk2', name: 'Lan', heard: true }]; const old = saved().profiles[0].samples[0].embedding;
    await s.set('n1', heard); expect(saved().profiles[0].samples[0].embedding).toEqual(old); // không nghe được gì mới
    s.add('n1', new Map([['spk2', voice(LAN, 0.3)]]), s.gen); await s.set('n1', heard); expect(await people()).toEqual({ Lan: 1 }); expect(saved().profiles[0].samples[0].embedding).not.toEqual(old);
    s.add('n1', new Map([['spk2', voice(HUNG)]]), s.gen); await s.set('n1', heard); expect(await people()).toEqual({ Lan: 1 }); // không ai xin nghe thì không nhận
  });
  it('xoá mẫu trong lúc đang nghe lại: giọng vừa nghe không được nhận, không giữ trong bộ nhớ, không xin nghe nữa', async () => {
    await s.enable(); await meeting('n1', [voice(LAN)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]); await s.set('n1', [{ id: 'spk2', redo: true, name: 'Lan' }]); expect(s.wanted('n1', 'spk2')).toBe(true);
    await s.remove((await s.state()).profiles[0].id); s.add('n1', new Map([['spk2', voice(LAN)]]), s.gen);
    expect(await s.set('n1', [{ id: 'spk2', name: 'Lan', heard: true }])).toEqual({ need: [] }); expect(s.wanted('n1', 'spk2')).toBe(false); expect(await people()).toEqual({});
    expect(await s.set('n1', [{ id: 'spk2', name: 'Lan' }])).toEqual({ need: ['spk2'] }); expect(await people()).toEqual({});
  });
  it('gộp, nghe lại, rồi mới Hoàn tác: mẫu lẫn hai người bị bỏ, xin nghe lại từng người', async () => {
    await s.enable(); await meeting('n1', [voice(LAN), voice(HUNG)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }]);
    await s.set('n1', [{ id: 'spk2', redo: true, name: 'Lan' }]); expect(await s.set('n1', [{ id: 'spk2', to: 'spk3', name: 'Hùng' }])).toEqual({ need: ['spk3'] });
    s.add('n1', new Map([['spk3', voice(LA)]]), s.gen); await s.set('n1', [{ id: 'spk3', name: 'Hùng', heard: true }]); expect(await people()).toEqual({ 'Hùng': 1 });
    expect(await s.set('n1', [{ id: 'spk2', to: 'spk3', back: true, name: 'Lan' }])).toEqual({ need: ['spk3', 'spk2'] }); expect(await people()).toEqual({});
  });
  it('gộp Lan vào Hùng, xoá mẫu của Lan ở Cài đặt, rồi Hoàn tác: không tạo lại hồ sơ Lan', async () => {
    await s.enable(); for (const n of ['n0', 'n1']) { await meeting(n, [voice(LAN), voice(HUNG)]); await s.set(n, [{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }]); }
    await s.set('n1', [{ id: 'spk2', to: 'spk3', name: 'Hùng' }]); await s.remove((await s.state()).profiles.find(p => p.name === 'Lan')!.id);
    await s.set('n1', [{ id: 'spk2', to: 'spk3', back: true, name: 'Lan' }]); expect(await people()).toEqual({ 'Hùng': 2 });
  });
  it('tách lại cùng ghi chú: giọng cũ còn đúng thì giữ, người nói mang giọng khác thì mẫu thôi gắn với người đó', async () => {
    await s.enable(); await meeting('n1', [voice(LAN), voice(HUNG)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]);
    expect(await meeting('n1', [voice(LAN, 0.1), voice(HUNG)])).toEqual({ names: {}, kept: ['spk2'] });
    expect(await meeting('n1', [voice(HUNG), voice(LAN)])).toEqual({ names: { spk3: 'Lan' }, kept: [] });
    await s.set('n1', [{ id: 'spk2', name: 'Hùng' }]); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 });
  });
  it('"Lan" đổi thành "Phạm Lan" ở cuộc họp sau, cùng giọng: một hồ sơ; hai người cùng ghi chú thì không gộp', async () => {
    await s.enable(); await meeting('n1', [voice(LAN)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]);
    await meeting('n2', [voice(LAN, 0.1)]); await s.set('n2', [{ id: 'spk2', name: 'Phạm Lan' }]); expect(await people()).toEqual({ 'Phạm Lan': 2 });
    await meeting('n3', [voice(LAN), voice(LAN, 0.2)]); await s.set('n3', [{ id: 'spk2', name: 'An' }, { id: 'spk3', name: 'Lê An' }]);
    expect(await people()).toEqual({ 'Phạm Lan': 2, An: 1, 'Lê An': 1 });
  });
  it(`mỗi người giữ ${SAMPLES_MAX} mẫu mới nhất`, async () => {
    await s.enable();
    for (let i = 0; i < SAMPLES_MAX + 3; i++) { await meeting(`n${i}`, [voice(LAN)]); await s.set(`n${i}`, [{ id: 'spk2', name: 'Lan' }]); }
    expect(await people()).toEqual({ Lan: SAMPLES_MAX }); expect(saved().profiles[0].samples[0].note).toBe('n3');
  });
  it('xoá một, xoá hết; tắt là xoá file', async () => {
    await s.enable(); await meeting('n1', [voice(LAN), voice(HUNG)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }, { id: 'spk3', name: 'Hùng' }]);
    await s.remove((await s.state()).profiles.find(p => p.name === 'Lan')!.id); expect(await people()).toEqual({ 'Hùng': 1 });
    await s.clear(); expect(await s.state()).toEqual({ on: true, broken: false, profiles: [] });
    await s.erase(); expect(readdirSync(dir)).toEqual([]);
  });
  it('tắt trong lúc đang nghe hay đang ghi: việc cũ không ghi lại file, kể cả khi đã bật lại', async () => {
    await s.enable(); const gen = s.gen; await meeting('n1', [voice(LAN)]);
    const writing = s.set('n1', [{ id: 'spk2', name: 'Lan' }]); await s.erase(); await writing; expect(existsSync(file)).toBe(false);
    await s.enable(); s.hear('1:9', new Map([[0, voice(LAN)]]), gen); s.add('n1', new Map([['spk2', voice(LAN)]]), gen);
    expect(await s.bind('1:9', 'n1', { spk2: 0 }, [])).toEqual({ names: {}, kept: [] });
    expect(await s.set('n1', [{ id: 'spk2', name: 'Lan' }])).toEqual({ need: ['spk2'] }); expect(await people()).toEqual({});
  });
  it('tắt trong lúc đang khớp: không trả tên gợi ý', async () => {
    await s.enable(); await meeting('n1', [voice(LAN)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]);
    const p = meeting('n2', [voice(LAN)]); const off = s.erase(); expect(await p).toBeNull(); await off;
  });
  it('hai lệnh ghi cùng lúc: không mất lệnh nào', async () => {
    await s.enable(); await Promise.all([meeting('n1', [voice(LAN)]), meeting('n2', [voice(HUNG)])]);
    await Promise.all([s.set('n1', [{ id: 'spk2', name: 'Lan' }]), s.set('n2', [{ id: 'spk2', name: 'Hùng' }])]); expect(await people()).toEqual({ Lan: 1, 'Hùng': 1 });
  });
  it.each([['không phải JSON', '{"version":1,'], ['rỗng', ''], ['sai dạng', '{"version":1,"model":"m.onnx","profiles":[{"id":1}]}']])('file %s: báo hỏng, không ghi đè; xoá hết thì dùng lại được', async (_n, text) => {
    writeFileSync(file, text); expect(await s.state()).toEqual({ on: true, broken: true, profiles: [] });
    await s.enable(); await meeting('n1', [voice(LAN)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]); expect(readFileSync(file, 'utf8')).toBe(text);
    await s.clear(); expect(await s.state()).toEqual({ on: true, broken: false, profiles: [] });
  });
  it('file bị xoá từ ngoài: coi như đã tắt, không tạo lại', async () => {
    await s.enable(); await meeting('n1', [voice(LAN)]); rmSync(file);
    await s.set('n1', [{ id: 'spk2', name: 'Lan' }]); expect(existsSync(file)).toBe(false); expect(await s.isOn()).toBe(false);
  });
  it('app tắt giữa lúc ghi để lại file tạm: bản cũ vẫn đọc được, lần ghi sau thay file tạm', async () => {
    await s.enable(); writeFileSync(`${file}.tmp`, '{"dở'); await meeting('n1', [voice(LAN)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]);
    expect(await people()).toEqual({ Lan: 1 }); expect(readdirSync(dir)).toEqual(['voices.json']);
  });
  it('file tạm hay voices.json là symlink: không ghi vào file đích', async () => {
    const target = path.join(dir, 'khac.txt'); writeFileSync(target, 'của người dùng'); symlinkSync(target, `${file}.tmp`);
    await s.enable(); expect(readFileSync(target, 'utf8')).toBe('của người dùng');
    rmSync(file); const own = path.join(dir, 'own.json'); writeFileSync(own, JSON.stringify({ version: 1, model: 'm.onnx', profiles: [] })); symlinkSync(own, file); const before = readFileSync(own, 'utf8');
    await meeting('n1', [voice(LAN)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]); expect(readFileSync(own, 'utf8')).toBe(before); expect(await people()).toEqual({ Lan: 1 });
    await s.erase(); expect(readFileSync(own, 'utf8')).toBe(before);
  });
  it('model đổi: hồ sơ cũ không được so với giọng mới', async () => {
    await s.enable(); await meeting('n1', [voice(LAN)]); await s.set('n1', [{ id: 'spk2', name: 'Lan' }]);
    s = new VoiceStore(file, 'khac.onnx'); expect(await meeting('n2', [voice(LAN)])).toEqual({ names: {}, kept: [] });
  });
});

describe('nghe giọng (electron/voice-embed.ts)', () => {
  it('bỏ phần hai người nói cùng lúc; khúc dài trước, đủ giây thì dừng', () => {
    expect(soloRanges([[0, 10, 0], [4, 6, 1], [20, 25, 0]], 0)).toEqual([[0, 4], [6, 10], [20, 25]]);
    const p = pickPieces([[0, 1], [10, 14], [20, 200]]); expect(p.every(([a, b]) => b - a <= PIECE_MAX && b - a >= 2)).toBe(true);
    expect(p.reduce((t, [a, b]) => t + b - a, 0)).toBeGreaterThanOrEqual(VOICE_MAX); expect(p.reduce((t, [a, b]) => t + b - a, 0)).toBeLessThan(VOICE_MAX + PIECE_MAX);
  });
  it('khúc không có vector thì null', () => { expect(parseEmbeddings('0 2 3 4\n2 4\n')).toEqual([[0.6, 0.8], null]); });

  const JOB = { bin: '/m/voice-embed', embedding: '/m/e.onnx', wav: '/t/a.wav', threads: 2 };
  function proc() {
    const on: Record<string, (...a: any[]) => void> = {}; const out: ((d: string) => void)[] = []; const err: ((d: string) => void)[] = []; let sent = ''; let killed = 0;
    return { sent: () => sent, killed: () => killed, out: (t: string) => out.forEach(f => f(t)), err: (t: string) => err.forEach(f => f(t)), close: (c: number | null, sig: any = null) => on.close(c, sig),
      child: { stdin: { end: (x: string) => { sent = x; }, on() {} }, stdout: { on: (_e: 'data', f: any) => out.push(f) }, stderr: { on: (_e: 'data', f: any) => err.push(f) }, kill: () => { killed++; return true; }, on: (e: string, f: any) => { on[e] = f; } } as any };
  }
  it(`người có dưới ${VOICE_MIN} giây lời nói thì không nghe; không còn ai thì không chạy tiến trình`, async () => {
    let runs = 0; const r = await startEmbed(JOB, new Map([['a', [[0, VOICE_MIN - 1]] as [number, number][]]]), () => { runs++; return proc().child; }).done;
    expect(r).toEqual({ ok: true, voices: new Map() }); expect(runs).toBe(0);
  });
  it('gửi khúc qua stdin, gộp kết quả theo người; lỗi thì báo mã thoát, không có vector trong câu lỗi', async () => {
    const p = proc(); const run = startEmbed(JOB, new Map([['a', [[0, 8]] as [number, number][]], ['b', [[10, 18]] as [number, number][]]]), () => p.child);
    expect(p.sent()).toBe('0.000 8.000\n10.000 18.000\n'); p.out('0 8 1 0\n10 18 '); p.out('0 2\n'); p.close(0);
    expect(await run.done).toEqual({ ok: true, voices: new Map([['a', { embedding: [1, 0], seconds: 8 }], ['b', { embedding: [0, 1], seconds: 8 }]]) });
    const q = proc(); const bad = startEmbed(JOB, new Map([['a', [[0, 8]] as [number, number][]]]), () => q.child); q.out('0 8 0.123 0.456\n'); q.err('no model\n'); q.close(1);
    const r = await bad.done; expect(r).toEqual({ ok: false, message: 'exited with code 1: no model' }); expect(JSON.stringify(r)).not.toContain('0.123');
  });
});
