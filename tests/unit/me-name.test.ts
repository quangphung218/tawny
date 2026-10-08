import { mem, mountApp } from './helpers/env';
import { beforeEach, describe, expect, it } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { meetingContext } from '../../src/ai/summary';
import { personName, whoName } from '../../src/data/query';
import { makeNotes, PEOPLE } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { noteToMarkdown } from '../../src/screens/editor';
import { avatar, initials } from '../../src/shell/widgets';

// 'me' là người dùng: tên lấy từ Cài đặt, không lấy tên mẫu trong PEOPLE.
const note = () => ({ ...makeNotes().find(n => n.transcript.some(l => l[0] === 'me') && n.attendees[0] === 'me')!, raw: '' });
const avatarText = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild as HTMLElement; };

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); });

describe('tên người dùng cho "me"', () => {
  it('lấy Tên hiển thị trong Cài đặt, avatar ra chữ viết tắt và giữ màu cũ', () => {
    state.settings.name = 'Quang Phùng';
    expect(personName('me')).toBe('Quang Phùng');
    const a = avatarText(avatar('me'));
    expect(a.textContent).toBe('QP');
    expect(a.getAttribute('aria-label')).toBe('Quang Phùng');
    expect(a.getAttribute('style')).toContain(PEOPLE.me.color);
  });

  it('tên "bạn" hoặc rỗng thì gọi là "Tôi"', () => {
    for (const name of ['bạn', '', '   ']) {
      state.settings.name = name;
      expect(personName('me'), JSON.stringify(name)).toBe('Tôi');
      expect(avatarText(avatar('me')).textContent).toBe('T');
    }
  });

  it('chữ viết tắt lấy 2 từ cuối, một từ thì một chữ', () => {
    expect(initials('Nguyễn Văn an')).toBe('VA');
    expect(initials('Quang')).toBe('Q');
    expect(initials('đức  ánh')).toBe('ĐÁ');
  });

  it('tên mẫu "Tuấn Anh" cho kết quả y như PEOPLE (dữ liệu so ảnh)', () => {
    state.settings.name = 'Tuấn Anh';
    expect(personName('me')).toBe(PEOPLE.me.name);
    expect(avatarText(avatar('me')).textContent).toBe(PEOPLE.me.short);
  });

  it('người khác và tên người nói đã đặt không đổi', () => {
    state.settings.name = 'Quang Phùng';
    expect(personName('minh')).toBe('Văn Minh');
    expect(whoName({ speakers: { me: 'Sếp' } }, 'me')).toBe('Sếp');
  });

  it('ngữ cảnh gửi model và file .md dùng tên mới', () => {
    state.settings.name = 'Quang Phùng';
    const n = note();
    const { ctx } = meetingContext(n);
    expect(ctx).toContain('Người dự: Quang Phùng');
    expect(ctx).toContain('] Quang Phùng: ');
    // Nội dung câu nói mẫu có nhắc "Tuấn Anh", nên chỉ soi chỗ ghi tên người dự và người nói
    expect(ctx).not.toMatch(/Người dự: .*Tuấn Anh|\] Tuấn Anh: /);
    const md = noteToMarkdown(n);
    expect(md).toContain('Quang Phùng, Văn Minh');
    expect(md).toContain('**Quang Phùng:**');
    expect(md).not.toContain('**Tuấn Anh:**');
  });
});
