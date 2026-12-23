import { mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fmtTimer } from '../../src/core/format';
import { rec, replaceState, state } from '../../src/core/state';
import { BACKUP_FORMAT, BACKUP_VERSION, backupName, makeBackup, readBackup, restoreBackup } from '../../src/data/backup';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { DRAFT_KEY, blank, fresh, load, STORE_KEY } from '../../src/data/store';
import { PEOPLE, usePeople } from '../../src/data/sample';
import { personName } from '../../src/data/query';
import { noteMarkdown } from '../../src/export';
import { enSample } from '../../src/i18n/en/sample-data';
import { viSample } from '../../src/i18n/vi/sample-data';
import { closeModal } from '../../src/overlays/modal';
import { proc } from '../../src/processing';
import { render } from '../../src/router';
import { srtTime, transcriptSrt, transcriptTxt } from '../../src/screens/editor';
import { parseTimePrefix } from '../../src/transcript/times';
import { restoreFromFile } from '../../src/screens/restore';
import { whisperLines } from '../../src/transcript/whisper';

/* #86: xuất SRT và Markdown đầy đủ không làm mất thông tin. #91: Sao lưu / Khôi phục cả kho. */
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const file = (text: string) => ({ text: async () => text }) as unknown as File;
const settle = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => {
  mem.clear(); mountApp();
  replaceState(migrate(fresh())); state.settings.onboarded = true; state.settings.name = 'Lan';
  Object.assign(rec, { active: false, starting: false, noteId: null }); proc.noteId = null;
});
afterEach(() => { closeModal(true); vi.restoreAllMocks(); });

describe('#86 SRT', () => {
  const srtOf = (transcript: any[]) => transcriptSrt({ ...state.notes[0], speakers: {}, transcript });
  it('mốc mili giây lấy từ start/end thật của từng đoạn', () => {
    const srt = srtOf([['me', 'Một', 1.25, 3.5], ['me', 'Hai', 10.0, 12.75]]);
    expect(srt).toContain('1\n00:00:01,250 --> 00:00:03,500\nLan: Một\n');
    expect(srt).toContain('2\n00:00:10,000 --> 00:00:12,750\nLan: Hai\n');
  });
  it('hai người nói cùng lúc (#287): câu dài vẫn hiện tới mốc kết thúc của nó khi người kia nói chen', () => {
    const cues = [...srtOf([['spk2', 'Câu dài', 10, 17], ['me', 'Vâng', 10.3, 11], ['me', 'Tiếp', 10.8, 12]]).matchAll(/(\S+) --> (\S+)/g)].map(m => [m[1], m[2]]);
    expect(cues).toEqual([['00:00:10,000', '00:00:17,000'], ['00:00:10,300', '00:00:10,800'], ['00:00:10,800', '00:00:12,000']]);
  });
  it('whisper verbose_json → lời thoại → SRT: không làm tròn giây, không kéo qua khoảng im lặng, không chồng nhau', () => {
    const segs = [[0.0, 2.4, ' Chào mọi người.'], [2.6, 3.4, ' Vâng ạ.'], [3.5, 9.8, ' Hôm nay mình bàn kế hoạch quý tới nhé.'], [30.2, 33.0, ' Hết.']]
      .map(([start, end, text]) => ({ start, end, text }));
    const lines = whisperLines({ segments: segs });
    expect(lines.map(l => [l[2], l[3]])).toEqual([[0, 2.4], [2.6, 3.4], [3.5, 9.8], [30.2, 33]]);
    const cues = [...srtOf(lines).matchAll(/(\S+) --> (\S+)/g)].map(m => [m[1], m[2]]);
    expect(cues).toEqual([
      ['00:00:00,000', '00:00:02,400'], ['00:00:02,600', '00:00:03,400'], ['00:00:03,500', '00:00:09,800'], ['00:00:30,200', '00:00:33,000'],
    ]);
  });
  it('dòng cũ 3 phần tử (giây nguyên, không có end): tới đoạn sau, tối đa 7 giây, không chồng nhau', () => {
    const cues = [...srtOf([['me', 'A', 3], ['me', 'B', 4], ['me', 'C', 30]]).matchAll(/(\S+) --> (\S+)/g)].map(m => [m[1], m[2]]);
    expect(cues).toEqual([['00:00:03,000', '00:00:04,000'], ['00:00:04,000', '00:00:11,000'], ['00:00:30,000', '00:00:37,000']]);
  });
  it('đoạn whisper chồng lên đoạn sau: kết thúc kẹp ở đầu đoạn sau', () => {
    const cues = [...srtOf([['me', 'A', 1, 5], ['me', 'B', 4, 6]]).matchAll(/(\S+) --> (\S+)/g)].map(m => [m[1], m[2]]);
    expect(cues).toEqual([['00:00:01,000', '00:00:04,000'], ['00:00:04,000', '00:00:06,000']]);
  });
  it('srtTime làm tròn ra mili giây trước khi tách (2,3 giây không ra ,299)', () => {
    expect(srtTime(2.3)).toBe('00:00:02,300');
    expect(srtTime(0.29)).toBe('00:00:00,290');
    expect(srtTime(3725.5)).toBe('01:02:05,500');
  });
  it('chữ nối tiếp kéo dài mốc kết thúc của dòng trước', () => {
    const lines = whisperLines({ segments: [{ start: 1.234, end: 2, text: ' Xin chào' }, { start: 2, end: 2.5, text: 'mọi người.', words: [{ word: 'mọi' }] }] });
    expect(lines).toEqual([['me', 'Xin chàomọi người.', 1.23, 2.5]]);
  });
  it('fmtTimer với mốc lẻ lấy giây nguyên', () => {
    expect(fmtTimer(1.25)).toBe('00:01');
    expect(fmtTimer(75.99)).toBe('01:15');
  });
  it('#68: lời thoại quá một giờ ghi H:MM:SS trong .txt và đọc lại được', () => {
    const n = { transcript: [['me', 'Mở đầu', 4], ['me', 'Chốt lại', 7184.4]], speakers: {}, attendees: ['me'] };
    expect(transcriptTxt(n).split('\n').map(l => l.slice(0, l.indexOf(']') + 1))).toEqual(['[00:04]', '[1:59:44]']);
    expect(parseTimePrefix('[1:59:44] Chốt lại').t).toBe(7184);
  });
});

describe('#86 noteMarkdown', () => {
  it('giữ người phụ trách việc cần làm, mốc thời gian lời thoại, thư mục và nhãn', () => {
    const n = clone(state.notes.find(x => x.id === 'n-standup-0210')!);
    n.tags = ['dự án', 'khách hàng'];
    n.enhanced = { summary: 'S', points: [], decisions: [], questions: [], actions: [{ text: 'Review the Markdown export PR', owner: 'minh', done: false }, { text: 'Không ai làm', owner: '', done: true }] };
    n.transcript = [['minh', 'Hôm qua xong API.', 65.5, 70], ['thu', 'Mình mock xong.']];
    const md = noteMarkdown(n);
    expect(md).toContain('- [ ] Review the Markdown export PR (Ben Carter)');
    expect(md).toContain('- [x] Không ai làm\n');
    expect(md).toContain('[01:05] **Ben Carter:** Hôm qua xong API.');
    expect(md).toMatch(/\[\d\d:\d\d\] \*\*[^*]+:\*\* Mình mock xong\./);
    const folder = state.folders.find(f => f.id === n.folder)!;
    expect(md.split('\n')[4]).toBe(`Folder: ${folder.name} · Tags: dự án, khách hàng`);
  });
  it('chưa tóm tắt: không có dòng _Chưa tóm tắt._, không thư mục không nhãn thì không có dòng đó', () => {
    const n = { ...clone(state.notes[0]), enhanced: null, folder: '', tags: [] };
    const md = noteMarkdown(n);
    expect(md).not.toContain('Not summarized');
    expect(md).not.toContain('Folder:');
    expect(md).not.toContain('Tags:');
  });
});

describe('#91 sao lưu / khôi phục', () => {
  /** Kho có đủ loại dữ liệu: ghi chú mẫu, thư mục, nhãn, mẫu tự tạo, cài đặt đã đổi, chữ Unicode NFD */
  function richState() {
    const s = state;
    s.notes[0].title = 'Họp quý ' + 'Tiếng Việt'.normalize('NFD');
    s.notes[0].tags = ['dự án'];
    s.notes[0].transcript = [['me', 'Một', 1.25, 3.5]];
    s.templates.push({ id: 'tpl-x', name: 'Mẫu riêng', desc: '', sections: ['A', 'B'], builtin: false });
    s.settings.theme = 'dark';
    s.settings.ai!.profiles.openai = { model: 'gpt-x', key: 'sk-SECRET-1234' };
    s.settings.ai!.llm.key = 'sk-SECRET-1234';
    return s;
  }

  it('file sao lưu có format/version/schemaVersion, không chứa API key; tên theo ngày', () => {
    const text = makeBackup(richState(), new Date('2026-12-03T10:00:00'));
    const f = JSON.parse(text);
    expect(f.format).toBe(BACKUP_FORMAT);
    expect(f.version).toBe(1);
    expect(f.state.schemaVersion).toBe(DATA_VERSION);
    expect(text).not.toContain('sk-SECRET');
    expect(state.settings.ai!.profiles.openai.key).toBe('sk-SECRET-1234'); // state đang dùng không bị sửa
    expect(backupName(new Date('2026-12-03T10:00:00'))).toBe('tawny-backup-2026-12-03.json');
  });

  it('sao lưu → khôi phục vào kho trống → state bằng bản gốc (trừ key), Unicode NFD giữ nguyên byte', () => {
    const orig = clone(richState());
    const text = makeBackup();
    replaceState(migrate(blank())); mem.clear();
    const r = readBackup(text);
    expect(r.ok).toBe(true);
    expect(restoreBackup((r as any).data)).toBe('saved');
    const want = clone(orig); want.settings.ai!.profiles.openai.key = ''; want.settings.ai!.llm.key = '';
    expect(clone(state)).toEqual(want);
    expect(state.notes[0].title).toBe(orig.notes[0].title);
    // Đã ghi xuống bộ nhớ: mở lại app đọc ra đúng bản khôi phục
    expect(JSON.parse(mem.get(STORE_KEY)!)).toEqual(want);
    expect(clone(load())).toEqual(want);
  });

  it('bản web đang có key: khôi phục xong key của máy này vẫn còn', () => {
    const text = makeBackup(clone(richState()));
    state.settings.ai!.profiles.openai = { key: 'sk-HERE-9999' };
    const r = readBackup(text) as any;
    restoreBackup(r.data);
    expect(state.settings.ai!.profiles.openai.key).toBe('sk-HERE-9999');
    expect(state.settings.ai!.profiles.openai.model).toBe('gpt-x');
  });

  it('khôi phục bỏ nháp chưa lưu của dữ liệu cũ (không đè tiêu đề ghi chú cùng id lúc mở lại)', () => {
    const text = makeBackup();
    const id = state.notes[0].id; const title = state.notes[0].title;
    mem.set(DRAFT_KEY, JSON.stringify({ edits: [{ id, field: 'title', value: 'NHÁP CŨ' }] }));
    restoreBackup((readBackup(text) as any).data);
    expect(mem.has(DRAFT_KEY)).toBe(false);
    expect(load().notes.find(n => n.id === id)!.title).toBe(title);
  });

  it('bản sao lưu schemaVersion cũ được nâng qua migrate', () => {
    const f = JSON.parse(makeBackup());
    f.state.schemaVersion = 5; f.state.settings.recording.silenceMin = 10; f.state.settings.shortcut = undefined;
    restoreBackup((readBackup(JSON.stringify(f)) as any).data);
    expect(state.schemaVersion).toBe(DATA_VERSION);
    expect(state.settings.recording!.silenceMin).toBe(15);
    expect(state.settings.shortcut).toBeTruthy();
  });

  /* Tên người mẫu (PEOPLE) theo bộ dữ liệu mẫu trong bản khôi phục, không đợi lần mở app sau.
     Bản sao lưu không có sampleLang là dữ liệu cũ: bộ tiếng Việt, như load(). */
  const ids = Object.keys(viSample.people).filter(id => id !== 'me' && enSample.people[id] && enSample.people[id].name !== viSample.people[id].name);
  const sets = { en: enSample.people, vi: viSample.people } as const;
  for (const before of ['en', 'vi'] as const) for (const [bname, lang, want] of [['en', 'en', 'en'], ['vi', 'vi', 'vi'], ['không có sampleLang', undefined, 'vi']] as const) {
    it(`khôi phục bản sao lưu dữ liệu mẫu ${bname} khi đang dùng tên mẫu ${before}: tên người mẫu theo bộ ${want}`, () => {
      expect(ids.length).toBeGreaterThan(0);
      const f = JSON.parse(makeBackup());
      if (lang) f.state.settings.sampleLang = lang; else delete f.state.settings.sampleLang;
      usePeople(before);
      expect(restoreBackup((readBackup(JSON.stringify(f)) as any).data)).toBe('saved');
      for (const id of ids) {
        expect(PEOPLE[id].name).toBe(sets[want][id].name);
        expect(personName(id)).toBe(sets[want][id].name);
      }
      // Sau khi mở lại app vẫn là bộ đó
      load();
      for (const id of ids) expect(PEOPLE[id].name).toBe(sets[want][id].name);
    });
  }

  it('định dạng file sao lưu là tawny-backup', () => {
    expect(BACKUP_FORMAT).toBe('tawny-backup');
    expect(JSON.parse(makeBackup()).format).toBe(BACKUP_FORMAT);
  });

  /* Chỉ nhận đúng định dạng tawny-backup; file định dạng khác (kể cả của bản trước khi đổi tên) báo không phải bản sao lưu */
  const formats: [string, string, boolean][] = [['tawny-backup', BACKUP_FORMAT, true], ['khác', 'other-backup', false], ['không có', '', false]];
  const versions: [string, number][] = [['version 1', 1], ['version mới hơn', BACKUP_VERSION + 1]];
  const schemas: [string, number][] = [['schemaVersion cũ', 5], ['schemaVersion mới hơn', DATA_VERSION + 1]];
  for (const [fname, format, known] of formats) for (const [vname, version] of versions) for (const [sname, sv] of schemas) {
    const newer = version > BACKUP_VERSION || sv > DATA_VERSION;
    const want = !known ? 'bad' : newer ? 'newer' : 'ok';
    it(`format ${fname} × ${vname} × ${sname}: ${want}`, () => {
      const f = JSON.parse(makeBackup());
      f.format = format; f.version = version; f.state.schemaVersion = sv; f.state.settings.recording.silenceMin = 10;
      const r = readBackup(JSON.stringify(f));
      if (want === 'ok') {
        expect(r.ok).toBe(true);
        expect(restoreBackup((r as any).data)).toBe('saved');
        expect(state.schemaVersion).toBe(DATA_VERSION);
        expect(state.settings.recording!.silenceMin).toBe(15);
      } else {
        expect(r.ok).toBe(false);
        expect((r as any).msg).toMatch(want === 'newer' ? /newer version of Tawny/ : /isn’t a Tawny backup/);
      }
    });
  }

  /* #135: dữ liệu chính app tạo ra vẫn khôi phục được sau khi readBackup kiểm chặt hơn */
  it('file thật vẫn nhận: dữ liệu mẫu en và vi, dòng 2 phần tử, dòng whisper 4 phần tử, mốc null', async () => {
    const { setLocale } = await import('../../src/i18n');
    for (const l of ['en', 'vi'] as const) {
      setLocale(l);
      const s = migrate(fresh());
      expect(readBackup(makeBackup(s)).ok).toBe(true);
    }
    setLocale('en');
    const f = JSON.parse(makeBackup());
    f.state.notes[0].transcript = [['me', 'hai phần tử'], ['p1', 'whisper', 1.25, 3.5], ['me', 'mốc null', null, null], ['me', 'ba phần tử', 6]];
    f.state.notes[0].folder = ''; f.state.notes[1].folder = f.state.folders[0].id; f.state.notes[0].template = undefined;
    f.state.folders.push({ id: 'f-abc123', name: 'Mới', color: '#FAE3D4' });
    const r = readBackup(JSON.stringify(f));
    expect(r.ok).toBe(true);
    expect(restoreBackup((r as any).data)).toBe('saved');
  });

  const bad: [string, (f: any) => string][] = [
    ['JSON hỏng', () => '{"format": "tawny-backup", "ver'],
    ['không phải bản sao lưu', () => JSON.stringify({ notes: [] })],
    ['version file mới hơn', f => JSON.stringify({ ...f, version: 2 })],
    ['schemaVersion mới hơn', f => JSON.stringify({ ...f, state: { ...f.state, schemaVersion: DATA_VERSION + 1 } })],
    ['ghi chú thiếu trường', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ id: 'x' }] } })],
    ['ghi chú thiếu raw', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], raw: undefined }] } })],
    ['ghi chú tiêu đề không phải chữ', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], title: 5 }] } })],
    ['ghi chú trùng id', f => JSON.stringify({ ...f, state: { ...f.state, notes: [f.state.notes[0], f.state.notes[0]] } })],
    ['thư mục sai kiểu', f => JSON.stringify({ ...f, state: { ...f.state, folders: {} } })],
    ['mẫu thiếu sections', f => JSON.stringify({ ...f, state: { ...f.state, templates: [{ id: 't', name: 'T' }] } })],
    ['thiếu settings', f => JSON.stringify({ ...f, state: { ...f.state, settings: null } })],
    // #135: dữ liệu đi thẳng vào HTML (style, data-folder, data-note, href) phải đúng dạng app tự tạo
    ['màu thư mục chứa HTML', f => JSON.stringify({ ...f, state: { ...f.state, folders: [{ ...f.state.folders[0], color: '#fff"><b id="inj">X</b>' }] } })],
    ['màu thư mục không phải mã hex', f => JSON.stringify({ ...f, state: { ...f.state, folders: [{ ...f.state.folders[0], color: 'red' }] } })],
    ['id thư mục chứa HTML', f => JSON.stringify({ ...f, state: { ...f.state, folders: [{ ...f.state.folders[0], id: 'a"><b>X</b>' }] } })],
    ['thư mục trùng id', f => JSON.stringify({ ...f, state: { ...f.state, folders: [f.state.folders[0], f.state.folders[0]] } })],
    ['id ghi chú chứa HTML', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], id: 'n"><img src=x>' }] } })],
    ['id ghi chú quá dài', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], id: 'n'.repeat(65) }] } })],
    ['note.folder chứa HTML', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], folder: '"><b>X</b>' }] } })],
    ['note.template chứa HTML', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], template: '"><b>X</b>' }] } })],
    ['gợi ý thư mục trỏ id chứa HTML', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], folderSuggest: { folderId: '"><b>X</b>', name: 'A', at: 1 } }] } })],
    ['id mẫu chứa HTML', f => JSON.stringify({ ...f, state: { ...f.state, templates: [{ ...f.state.templates[0], id: 't"><b>X</b>' }] } })],
    ['dòng lời thoại là object', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], transcript: [{ who: 'me', text: 'hi', t: 1 }] }] } })],
    ['dòng lời thoại thiếu câu', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], transcript: [['me']] }] } })],
    ['dòng lời thoại mốc là chữ', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], transcript: [['me', 'hi', '1']] }] } })],
    ['dòng lời thoại người nói là số', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], transcript: [[1, 'hi', 1]] }] } })],
    ['nhãn không phải chữ', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], tags: [{ x: 1 }] }] } })],
    ['người dự không phải chữ', f => JSON.stringify({ ...f, state: { ...f.state, notes: [{ ...f.state.notes[0], attendees: [1] }] } })],
  ];
  for (const [name, make] of bad) {
    it(`file ${name}: báo lỗi, không đổi state lẫn bộ nhớ`, async () => {
      const f = JSON.parse(makeBackup());
      state.notes[0].title = 'In use'; mem.set(STORE_KEY, JSON.stringify(state));
      const before = clone(state); const stored = mem.get(STORE_KEY);
      const text = make(f);
      expect(readBackup(text).ok).toBe(false);
      await restoreFromFile(file(text)); await settle();
      expect(modalTitle()).toBeNull();
      expect(toasts().join(' ')).toMatch(name.includes('mới hơn') ? /newer version of Tawny/ : /isn’t a Tawny backup/);
      expect(clone(state)).toEqual(before);
      expect(mem.get(STORE_KEY)).toBe(stored);
    });
  }

  it('Khôi phục qua hộp xác nhận: Huỷ thì không đổi, đồng ý thì thay dữ liệu', async () => {
    const text = makeBackup();
    const backupTitles = state.notes.map(n => n.title);
    state.notes.splice(1); state.notes[0].title = 'Sửa sau khi sao lưu';
    const before = clone(state);
    await restoreFromFile(file(text)); await settle();
    expect(modalTitle()).toBe('Restore backup?');
    expect($('#modal-root')!.textContent).toContain(`This backup has ${backupTitles.length} notes`);
    expect($('#modal-root')!.textContent).toContain('Recording files aren’t in the backup');
    closeModal(true);
    expect(clone(state)).toEqual(before);
    await restoreFromFile(file(text)); await settle();
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(state.notes.map(n => n.title)).toEqual(backupTitles);
    // Báo đã khôi phục sau khi dữ liệu tới bộ nhớ lưu (saved(), #160)
    await settle();
    expect(toasts().join(' ')).toContain(`Restored ${backupTitles.length} notes.`);
  });

  for (const [busy, set] of [['đang ghi âm', () => { rec.active = true; }], ['đang xử lý', () => { proc.noteId = 'n1'; }]] as const) {
    it(`${busy}: không khôi phục, dữ liệu giữ nguyên`, async () => {
      const text = makeBackup(); state.notes.splice(1);
      await restoreFromFile(file(text)); await settle();
      set(); const before = clone(state);
      $('#modal-root [data-action="confirm-ok"]')!.click();
      expect(clone(state)).toEqual(before);
      expect(toasts().join(' ')).toMatch(/Stop recording, then restore|Wait until it finishes, then restore/);
    });
  }

  it('bộ nhớ đầy khi ghi: báo chưa lưu được, không báo đã khôi phục; nháp của dữ liệu cũ vẫn bỏ', async () => {
    const text = makeBackup(); state.notes.splice(1);
    mem.set(DRAFT_KEY, JSON.stringify({ edits: [{ id: state.notes[0].id, field: 'title', value: 'NHÁP CŨ' }] }));
    await restoreFromFile(file(text)); await settle();
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    $('#modal-root [data-action="confirm-ok"]')!.click();
    expect(toasts().join(' ')).toContain('Restored but not saved');
    expect(toasts().join(' ')).not.toMatch(/Restored \d+ notes?\./);
    expect(mem.has(DRAFT_KEY)).toBe(false);
  });

  it('Cài đặt › Dữ liệu có Sao lưu, Khôi phục; hộp Xoá toàn bộ khuyên Sao lưu', () => {
    history.replaceState(null, '', '#/settings'); render();
    const data = $('#s-data')!;
    expect(data.querySelector('[data-action="backup"]')).not.toBeNull();
    expect(data.querySelector('[data-action="restore"]')).not.toBeNull();
    expect(data.textContent).toContain('Recordings and API keys aren’t included');
  });
});
