import { mem, mountApp } from './helpers/env';
import { beforeEach, describe, expect, it } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { speakerNameList, speakerNameSuggestions } from '../../src/data/speaker-names';
import { fresh } from '../../src/data/store';
import { speakersModal } from '../../src/recording/review';
import type { Note } from '../../src/data/types';

/* #154 phần 1: gợi ý tên người nói từ lịch và từ ghi chú khác */
const mk = (id: string, over: Partial<Note> = {}) => ({ id, title: id, date: '2026-10-02', start: '09:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: [], enhanced: null, ...over }) as Note;
const others = (...speakers: Record<string, string>[]) => { state.notes = speakers.map((s, i) => mk('o' + i, { speakers: s })); };

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.notes = []; state.settings.name = 'Quang Phùng'; });

describe('speakerNameSuggestions', () => {
  it('người dự trong lịch đứng đầu theo thứ tự lịch, rồi tên ở ghi chú khác, dùng nhiều trước', () => {
    others({ spk2: 'An' }, { spk2: 'Hoa' }, { spk2: 'Hoa' });
    expect(speakerNameSuggestions(mk('n', { attendees: ['me', 'Zoe Park', 'Bình'] }))).toEqual(['Zoe Park', 'Bình', 'Hoa', 'An']);
  });
  it('không có "tôi", tên của người dùng, tên mặc định ở cả hai ngôn ngữ, id thô', () => {
    others({ spk2: 'Người bên kia', spk3: 'Người bên kia 1', spk4: 'Other side 2', spk5: 'Other side' }, { spk2: 'Người nói 2', spk3: 'Speaker 3', me: 'Tôi', imp1: 'Me' }, { imp2: 'Hoa', imp3: 'Người nói', imp4: 'Speaker', me: 'quang phùng' });
    const n = mk('n', { attendees: ['me', 'Quang Phùng', 'spk2', 'spk4', 'imp1', 'u-ab12cd', 'An'], speakers: { spk2: 'Other side 1' } });
    expect(speakerNameSuggestions(n)).toEqual(['An', 'Hoa']);
  });
  it('tên của người dùng trong lịch khác dấu với Tên hiển thị, hay đã đổi ở dòng "Tôi" của ghi chú khác: không gợi ý', () => {
    others({ me: 'Quang P', spk2: 'Hoa' });
    expect(speakerNameSuggestions(mk('n', { attendees: ['me', 'Quang Phung', 'Zoe Park'] }))).toEqual(['Zoe Park', 'Hoa']);
  });
  it('tên trong lịch dài hơn ô tên: cắt ở 40 ký tự', () => {
    expect(speakerNameSuggestions(mk('n', { attendees: ['me', 'x'.repeat(60)] }))).toEqual(['x'.repeat(40)]);
  });
  it('id của dữ liệu mẫu ra tên thật', () => {
    const [name] = speakerNameSuggestions(mk('n', { attendees: ['me', 'minh'] }));
    expect(name).toBe('Ben Carter');
  });
  it('không trùng khi khác hoa thường, khoảng trắng, NFC/NFD; khác dấu là hai người', () => {
    others({ spk2: 'minh anh' }, { spk2: 'Mình Anh' });
    expect(speakerNameSuggestions(mk('n', { attendees: ['me', 'Minh  Anh', 'Bình', 'Bình'.normalize('NFD')] }))).toEqual(['Minh Anh', 'Bình', 'Mình Anh']);
  });
  it('tên đã gán trong ghi chú này xếp cuối', () => {
    others({ spk2: 'Hoa' });
    expect(speakerNameSuggestions(mk('n', { attendees: ['me', 'An', 'Bình'], speakers: { spk2: 'An' } }))).toEqual(['Bình', 'Hoa', 'An']);
  });
  it('không có gợi ý thì ô là ô chữ thường, không có datalist', () => {
    expect(speakerNameList(mk('n', { speakers: { spk2: 'Other side' } }))).toEqual({ attr: '', html: '' });
  });
  it('tên có ký tự HTML được escape trong datalist', () => {
    const d = document.createElement('div'); d.innerHTML = speakerNameList(mk('n', { attendees: ['me', '"><img src=x>'] })).html;
    expect(d.querySelector('img')).toBeNull();
    expect(d.querySelector('option')!.value).toBe('"><img src=x>');
  });
  it('5.000 ghi chú, mỗi ghi chú một tên: giới hạn số gợi ý, giữ người dự', () => {
    state.notes = Array.from({ length: 5000 }, (_, i) => mk('o' + i, { speakers: { spk2: 'Tên ' + i } }));
    const out = speakerNameSuggestions(mk('n', { attendees: ['me', 'An'] }));
    expect(out).toHaveLength(200); expect(out[0]).toBe('An');
  });
});

describe('hộp Người nói', () => {
  it('đặt tên ở một ô thì tên đó xuống cuối danh sách gợi ý', () => {
    const n = mk('n', { attendees: ['me', 'An', 'Bình'], transcript: [['spk2', 'a'], ['spk3', 'b']] as Note['transcript'] });
    state.notes = [n]; speakersModal(n);
    const opts = () => [...document.querySelectorAll<HTMLOptionElement>('#speaker-names option')].map(o => o.value);
    expect(opts()).toEqual(['An', 'Bình']);
    const inp = document.querySelector<HTMLInputElement>('#spk-spk2')!; inp.value = 'An';
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    expect(opts()).toEqual(['Bình', 'An']);
  });
});
