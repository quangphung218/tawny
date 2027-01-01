// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mp4Cut } from '../../src/transcript/mp4-cut';

/* #403: file mp4/m4a cụt nhận ra bằng độ dài các hộp cấp cao nhất, kể cả khi chỉ mục (moov) đứng đầu nên trình duyệt vẫn mở được. */
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const box = (type: string, body: number, size = body + 8) => Buffer.concat([u32(size), Buffer.from(type, 'latin1'), Buffer.alloc(body, 1)]);
const big = (type: string, body: number, size = body + 16) => { const l = Buffer.alloc(8); l.writeBigUInt64BE(BigInt(size)); return Buffer.concat([u32(1), Buffer.from(type, 'latin1'), l, Buffer.alloc(body, 1)]); };
const cut = (...b: Buffer[]) => mp4Cut(new Blob([new Uint8Array(Buffer.concat(b))]));
const F = box('ftyp', 24), M = box('moov', 300);
const tone = readFileSync(path.join(import.meta.dirname, '../e2e/electron/fixtures/tone-2s.mp4'));

describe('mp4Cut', () => {
  it.each<[string, Buffer[], boolean]>([
    ['đủ, moov ở đầu', [F, M, box('mdat', 500)], false],
    ['đủ, moov ở cuối', [F, box('mdat', 500), M], false],
    ['cụt giữa mdat, moov ở đầu', [F, M, box('mdat', 200, 508)], true],
    ['cụt giữa mdat 64 bit', [F, M, big('mdat', 200, 9_000_000_000)], true],
    ['mdat 64 bit đủ', [F, M, big('mdat', 500)], false],
    ['cụt giữa moov ở đầu', [F, box('moov', 100, 308)], true],
    ['cụt giữa moov ở cuối', [F, box('mdat', 500), box('moov', 100, 308)], true],
    ['cụt đúng chỗ hết moov, chưa có mdat', [F, M], true],
    ['cụt giữa phần đầu hộp', [F, M, Buffer.from([0, 0, 1])], true],
    ['mdat dài tới hết file (size 0)', [F, M, box('mdat', 500, 0)], false],
    ['chia đoạn moof/mdat', [F, M, box('moof', 40), box('mdat', 90), box('moof', 40), box('mdat', 90)], false],
    ['chia đoạn, cụt ở moof cuối', [F, M, box('moof', 40), box('mdat', 90), box('moof', 10, 48)], true],
    ['byte 0 thừa ở cuối', [F, M, box('mdat', 500), Buffer.alloc(32)], false],
    ['hộp free cuối bị cụt: âm thanh còn đủ', [F, M, box('mdat', 500), box('free', 10, 900)], false],
    ['không phải mp4', [Buffer.from('RIFF1234WAVEfmt 0000000000')], false],
    ['rỗng', [], false],
  ])('%s', async (_n, bytes, want) => { expect(await cut(...bytes)).toBe(want); });
  it('file thật: đủ thì không, cắt ở mọi chỗ từ 1/4 tới gần hết thì có', async () => {
    expect(await cut(tone)).toBe(false); for (const k of [0.25, 0.5, 0.75, 0.99]) expect(await cut(tone.subarray(0, Math.floor(tone.length * k)))).toBe(true);
  });
});
