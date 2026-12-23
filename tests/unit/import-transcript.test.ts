import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { migrate } from '../../src/data/migrate';
import { importFiles, openedToFiles } from '../../src/recording/drop';
import { transcriptPaneHtml, transcriptSrt } from '../../src/screens/editor';
import { importFile, importMaxBytes, importTranscriptFile, isImportFile, isMediaFile, isTranscriptFile, isVideoFile } from '../../src/transcript/import';
import { parseTime, parseTranscript, splitSpeaker } from '../../src/transcript/subtitles';
import { closeModal } from '../../src/overlays/modal';
import { render } from '../../src/router';

/* #164: nhập video (.mp4/.mov) và lời thoại có sẵn (.vtt/.srt/.txt). */
// Kho file ghi âm trong bộ nhớ và Audio giả (jsdom không có IndexedDB, không đọc metadata âm thanh), như desktop-shell.test.ts
const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); }, delPrefix: async () => {}, clear: async () => { db.clear(); }, forget: () => {} },
}));
class FakeAudio { duration = 30; preload = ''; onloadedmetadata: any = null; onerror: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } }
vi.stubGlobal('Audio', FakeAudio);
if (!URL.createObjectURL) (URL as any).createObjectURL = () => 'blob:x';
if (!URL.revokeObjectURL) (URL as any).revokeObjectURL = () => {};
const P = (kind: 'vtt' | 'srt' | 'txt', text: string) => parseTranscript(kind, text, 'Speaker');
const names = (r: ReturnType<typeof P>) => r.lines.map(l => r.speakers[l[0]]);

describe('parseTime', () => {
  it('HH:MM:SS.mmm, MM:SS.mmm, dấu phẩy SRT; giữ 0,01 giây', () => {
    expect(parseTime('01:02:03.456')).toBe(3723.46);
    expect(parseTime('02:03.4')).toBe(123.4);
    expect(parseTime('00:00:01,005')).toBe(1.01);
    expect(parseTime('00:00:59.999')).toBe(60);
    expect(parseTime('1:00:00')).toBe(3600);
  });
  it('sai dạng thì null', () => {
    for (const s of ['', 'abc', '00:61:00.000', '00:00:75.000', '1.5']) expect(parseTime(s)).toBeNull();
  });
});

describe('VTT', () => {
  const zoom = `WEBVTT

1
00:00:01.250 --> 00:00:04.500
Minh Trần: Chào mọi người, mình bắt đầu nhé.

2
00:00:05.000 --> 00:00:09.120
Tuấn Anh: Ok, mình
cập nhật tiến độ trước.

3
00:00:10.000 --> 00:00:12.000
Minh Trần: Được.
`;
  it('Zoom: tiền tố "Tên: câu" thành người nói, cue nhiều dòng gộp lại, mốc tới 0,01 s', () => {
    const r = P('vtt', zoom);
    expect(r.lines).toEqual([
      ['imp1', 'Chào mọi người, mình bắt đầu nhé.', 1.25, 4.5],
      ['imp2', 'Ok, mình cập nhật tiến độ trước.', 5, 9.12],
      ['imp1', 'Được.', 10, 12],
    ]);
    expect(r.speakers).toEqual({ imp1: 'Minh Trần', imp2: 'Tuấn Anh' });
    expect(r.end).toBe(12);
  });

  it('Teams: thẻ <v Tên> (có class), id cue dạng uuid, thẻ đóng </v>, thực thể HTML', () => {
    const teams = `WEBVTT

NOTE Teams xuất

a1b2c3d4-0001/12-0
00:00:00.000 --> 00:00:03.040
<v Lena Novak>Thanks &amp; welcome &lt;all&gt;.</v>

a1b2c3d4-0002/9-0
00:00:03.040 --> 00:00:06.500 align:start position:10%
<v.loud Nguyễn Văn An>Xin chào, tôi là An.</v>
`;
    const r = P('vtt', teams);
    expect(r.lines).toEqual([['imp1', 'Thanks & welcome <all>.', 0, 3.04], ['imp2', 'Xin chào, tôi là An.', 3.04, 6.5]]);
    expect(names(r)).toEqual(['Lena Novak', 'Nguyễn Văn An']);
  });

  it('MM:SS.mmm, BOM, xuống dòng CRLF, khối STYLE/REGION, cue không có người nói dùng tên chung', () => {
    const text = '﻿WEBVTT - Meet\r\n\r\nSTYLE\r\n::cue { color: red }\r\n\r\n00:01.500 --> 00:03.000\r\nkhông có tên\r\n\r\n01:02.000 --> 01:04.250\r\n<i>Lan:</i> có tên\r\n';
    const r = P('vtt', text);
    expect(r.lines).toEqual([['imp1', 'không có tên', 1.5, 3], ['imp2', 'có tên', 62, 64.25]]);
    expect(r.speakers).toEqual({ imp1: 'Speaker', imp2: 'Lan' });
  });

  it('chữ NFD (file từ macOS) thành NFC; tên chỉ khác dạng chuẩn hoá là một người', () => {
    const nfd = (s: string) => s.normalize('NFD');
    const r = P('vtt', `WEBVTT\n\n00:00.000 --> 00:01.000\n${nfd('Tuấn Anh')}: ${nfd('Phỏng vấn')}\n\n00:01.000 --> 00:02.000\nTuấn Anh: tiếp\n`);
    expect(r.lines[0][1]).toBe('Phỏng vấn'.normalize('NFC'));
    expect(r.lines[0][0]).toBe(r.lines[1][0]);
    expect(r.speakers.imp1).toBe('Tuấn Anh');
  });

  it('đoạn rỗng, mốc hỏng thì bỏ; giờ "10:30 họp" không bị coi là tên người nói', () => {
    const r = P('vtt', 'WEBVTT\n\n00:00.000 --> 00:01.000\n\n\nxx --> yy\nhỏng\n\n00:02.000 --> 00:03.000\n10:30 họp tiếp\n');
    expect(r.lines).toEqual([['imp1', '10:30 họp tiếp', 2, 3]]);
  });
});

describe('SRT', () => {
  it('SRT có số thứ tự, dấu phẩy, nhiều dòng', () => {
    const r = P('srt', '1\n00:00:01,000 --> 00:00:02,500\nAn: Một\nhai\n\n2\n00:00:03,000 --> 00:00:04,000\nBình: Ba\n');
    expect(r.lines).toEqual([['imp1', 'Một hai', 1, 2.5], ['imp2', 'Ba', 3, 4]]);
    expect(names(r)).toEqual(['An', 'Bình']);
  });

  it('khứ hồi với bộ xuất SRT của Tawny: xuất → nhập → cùng câu, cùng người nói, cùng mốc', () => {
    replaceState(migrate(fresh()));
    const n: any = { ...blankNote('Khứ hồi'), speakers: { spk2: 'Khách hàng' }, transcript: [
      ['me', 'Chào anh, em bắt đầu nhé.', 0, 2.34], ['spk2', 'Ok em.', 2.5, 3.07], ['me', 'Câu thứ ba: có dấu hai chấm.', 4.01, 7.99]] };
    const r = P('srt', transcriptSrt(n));
    expect(r.lines.map(l => [r.speakers[l[0]], l[1], l[2], l[3]])).toEqual(n.transcript.map((l: any[]) => [l[0] === 'me' ? state.settings.name : n.speakers[l[0]], l[1], l[2], l[3]]));
  });
});

describe('TXT', () => {
  it('mỗi dòng một câu, không mốc; "Tên: câu" giữ người nói; "[mm:ss] Tên: câu" (bản .txt Tawny xuất) giữ mốc', () => {
    const r = P('txt', 'Chào cả nhà\n\nLan: Bắt đầu nhé\n[01:05] Minh: Có mốc\n');
    expect(r.lines).toEqual([['imp1', 'Chào cả nhà'], ['imp2', 'Bắt đầu nhé'], ['imp3', 'Có mốc', 65]]);
    expect(r.speakers).toEqual({ imp1: 'Speaker', imp2: 'Lan', imp3: 'Minh' });
  });
  it('file .txt thật ra là WEBVTT thì đọc như VTT', () => {
    expect(P('txt', 'WEBVTT\n\n00:00.000 --> 00:01.000\nA: x\n').lines).toEqual([['imp1', 'x', 0, 1]]);
  });
  it('splitSpeaker không nhận URL, chuỗi dài, hay câu nhiều hơn 5 từ trước dấu hai chấm', () => {
    expect(splitSpeaker('https: //x').name).toBe('');
    expect(splitSpeaker('Một hai ba bốn năm sáu: câu').name).toBe('');
    expect(splitSpeaker('Ghi chú:không có cách').name).toBe('');
  });
});

describe('loại file', () => {
  it('video MP4/MOV nhận theo đuôi hay MIME; lời thoại theo đuôi; PDF thì không', () => {
    expect(isVideoFile({ name: 'zoom_0.mp4' })).toBe(true);
    expect(isVideoFile({ name: 'x', type: 'video/quicktime' })).toBe(true);
    expect(isMediaFile({ name: 'Rec.MOV' })).toBe(true);
    expect(isTranscriptFile({ name: 'meeting.vtt', type: 'text/vtt' })).toBe(true);
    expect(isTranscriptFile({ name: 'a.SRT' })).toBe(true);
    expect(isImportFile({ name: 'a.pdf', type: 'application/pdf' })).toBe(false);
    expect(isImportFile({ name: 'audio.txt', type: 'audio/mpeg' })).toBe(true);
    expect(isTranscriptFile({ name: 'audio.txt', type: 'audio/mpeg' })).toBe(false);
  });
  it('giới hạn cỡ theo loại', () => {
    expect(importMaxBytes({ name: 'a.mp4' })).toBe(1024 * 1024 * 1024);
    expect(importMaxBytes({ name: 'a.m4a' })).toBe(500 * 1024 * 1024);
    expect(importMaxBytes({ name: 'a.vtt' })).toBe(20 * 1024 * 1024);
  });
});

/* Nhập file lời thoại: cùng điều kiện chặn như nhập file ghi âm (src/transcript/import.ts, src/recording/drop.ts) */
const file = (name: string, text: string, type = '') => new File([text], name, { type });
const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Lan>Chào</v>\n\n00:00:03.000 --> 00:02:05.000\n<v Minh>Kết thúc</v>\n';

describe('nhập file lời thoại', () => {
  beforeEach(() => {
    freezeTime(); mem.clear(); mountApp();
    replaceState(migrate(fresh())); state.settings.onboarded = true; state.settings.autoEnhance = false;
    Object.assign(rec, { active: false, noteId: null });
    history.replaceState(null, '', '#/home'); render();
  });
  afterEach(() => { closeModal(); vi.clearAllTimers(); vi.useRealTimers(); });

  it('tạo ghi chú mới có lời thoại, người nói, nguồn "file", thời lượng theo mốc cuối', async () => {
    const before = state.notes.length;
    const id = await importTranscriptFile(file('Họp tuần.vtt', VTT));
    expect(state.notes).toHaveLength(before + 1);
    const n: any = state.notes.find(x => x.id === id);
    expect(n).toMatchObject({ title: 'Họp tuần', tsource: 'file', transcriptFile: { name: 'Họp tuần.vtt' }, duration: 2 });
    expect(n.transcript).toEqual([['imp1', 'Chào', 1, 3], ['imp2', 'Kết thúc', 3, 125]]);
    expect(n.speakers).toEqual({ imp1: 'Lan', imp2: 'Minh' });
    expect(location.hash).toBe('#/note/' + id);
    expect(toasts().join()).toContain('Imported 2 transcript lines');
    expect(transcriptPaneHtml(n)).toContain('Source: Imported from Họp tuần.vtt');
  });

  it('bật Tự tóm tắt thì tóm tắt như sau khi ghi', async () => {
    state.settings.autoEnhance = true;
    const sum = await import('../../src/ai/summary');
    const spy = vi.spyOn(sum, 'enhance').mockImplementation(() => undefined as any);
    const id = await importTranscriptFile(file('a.srt', '1\n00:00:01,000 --> 00:00:02,000\nA: x\n'));
    expect(spy).toHaveBeenCalledWith(id, { auto: true });
    spy.mockRestore();
  });

  it('file không có dòng lời thoại nào: báo rõ, không tạo ghi chú', async () => {
    const before = state.notes.length;
    expect(await importTranscriptFile(file('rong.vtt', 'WEBVTT\n\n'))).toBeNull();
    expect(state.notes).toHaveLength(before);
    expect(toasts().join()).toContain('No transcript lines found in “rong.vtt”');
  });

  it('gắn vào ghi chú đang có lời thoại: hỏi ghi đè, đồng ý thì thay lời thoại và bỏ file ghi âm cũ', async () => {
    const n: any = state.notes.find(x => x.transcript.length)!;
    n.audio = { id: 'a-old', mime: 'audio/wav', size: 1, duration: 1, createdAt: 1 }; n.trackLang = { them: [{ from: 40, lang: 'en' }] };
    history.replaceState(null, '', '#/note/' + n.id); render();
    expect(await importTranscriptFile(file('moi.vtt', VTT), { target: n.id })).toBeNull();
    expect(document.querySelector('#modal-title')?.textContent).toBe('Replace with the uploaded file?');
    (document.querySelector('#modal-root [data-action="confirm-ok"]') as HTMLElement).click();
    expect(n.transcript).toHaveLength(2);
    expect(n.audio).toBeUndefined(); expect(n.trackLang).toBeUndefined();
    expect(n.tsource).toBe('file');
  });

  it('ghi chú đích đang ghi âm: từ chối, không đổi gì', async () => {
    const n: any = blankNote('Đang ghi'); state.notes.unshift(n);
    Object.assign(rec, { active: true, noteId: n.id });
    expect(await importTranscriptFile(file('x.vtt', VTT), { target: n.id })).toBeNull();
    expect(n.transcript).toEqual([]);
    expect(toasts().join()).toContain('Stop recording before attaching');
  });

  describe('kéo thả (importFiles): bảng tổ hợp', () => {
    it('một file lời thoại, không ghi chú đích: ghi chú mới', async () => {
      const before = state.notes.length;
      await importFiles([file('a.vtt', VTT)]);
      expect(state.notes).toHaveLength(before + 1);
      expect(state.notes[0].tsource).toBe('file');
    });
    it('một file lời thoại, có ghi chú đích trống: gắn vào đúng ghi chú, không hỏi', async () => {
      const n: any = blankNote('Trống'); state.notes.unshift(n); const before = state.notes.length;
      await importFiles([file('a.srt', '1\n00:00:01,000 --> 00:00:02,000\nA: x\n')], n.id);
      expect(state.notes).toHaveLength(before);
      expect(n.transcript).toEqual([['imp1', 'x', 1, 2]]);
    });
    it('một file lời thoại gắn vào ghi chú đang ghi: chặn', async () => {
      const n: any = blankNote('Ghi'); state.notes.unshift(n); Object.assign(rec, { active: true, noteId: n.id });
      await importFiles([file('a.vtt', VTT)], n.id);
      expect(n.transcript).toEqual([]);
      expect(toasts().join()).toContain('Stop recording before attaching');
    });
    it('đang ghi nhưng tạo ghi chú mới (không đích): được', async () => {
      Object.assign(rec, { active: true, noteId: 'khac' }); const before = state.notes.length;
      await importFiles([file('a.vtt', VTT)]);
      expect(state.notes).toHaveLength(before + 1);
    });
    it('chưa làm quen: chặn mọi loại file', async () => {
      state.settings.onboarded = false; const before = state.notes.length;
      await importFiles([file('a.vtt', VTT)]);
      expect(state.notes).toHaveLength(before);
    });
    it('đang có hộp thoại: chặn', async () => {
      const { openModal } = await import('../../src/overlays/modal');
      openModal({ title: 'x', body: '<p>x</p>' }); const before = state.notes.length;
      await importFiles([file('a.vtt', VTT)]);
      expect(state.notes).toHaveLength(before);
    });
    it('nhiều file lời thoại, trộn với file lạ: mỗi file một ghi chú, báo số file bỏ qua; có ghi chú đích cũng không gắn', async () => {
      const n: any = blankNote('Đích'); state.notes.unshift(n); const before = state.notes.length;
      await importFiles([file('a.vtt', VTT), file('b.txt', 'Lan: một\n'), file('c.pdf', '%PDF')], n.id);
      expect(state.notes).toHaveLength(before + 2);
      expect(n.transcript).toEqual([]);
      expect(toasts().join()).toContain('Skipped 1 file Tawny can’t import');
      expect(toasts().join()).toContain('Imported 2 files, one note each.');
    });
    it('âm thanh trộn lời thoại: hai ghi chú riêng, không ghép', async () => {
      const before = state.notes.length;
      await importFiles([file('a.wav', 'RIFF', 'audio/wav'), file('a.vtt', VTT)]);
      expect(state.notes).toHaveLength(before + 2);
      const [x, y] = state.notes.slice(0, 2) as any[];
      expect([x.tsource, y.tsource].sort()).toEqual(['file', 'import']);
    });
  });

  it('chọn file (ô Tải file lên) nhận file lời thoại', async () => {
    const before = state.notes.length;
    await importFile(file('picked.txt', 'Một dòng\n'));
    expect(state.notes).toHaveLength(before + 1);
    expect(state.notes[0].transcript).toEqual([['imp1', 'Một dòng']]);
  });

  it('file từ Finder/Dock: lời thoại có byte thành File có nội dung; lời thoại 0 byte hay quá 20 MB thì báo', () => {
    const files = openedToFiles([{ name: 'a.vtt', size: 6, data: new TextEncoder().encode('WEBVTT') }, { name: 'b.srt', size: 0 }, { name: 'c.vtt', size: 30 * 1024 * 1024 }, { name: 'd.mp4', size: 2 * 1024 * 1024 * 1024 }]);
    expect(files.map(f => [f.name, f.type, f.size])).toEqual([['a.vtt', 'text/vtt', 6]]);
    expect(toasts().join()).toContain('Couldn’t read “b.srt”');
    expect(toasts().join()).toContain('larger than 20 MB');
    expect(toasts().join()).toContain('larger than 1 GB');
  });
});
