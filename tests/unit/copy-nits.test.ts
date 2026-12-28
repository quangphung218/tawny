import { freezeTime, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state, ui } from '../../src/core/state';
import { greeting, noteById } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { setLocale } from '../../src/i18n';
import { render } from '../../src/router';
import { endDot, noteMenu, sidePaneHtml } from '../../src/screens/editor';

/* #236: chữ nhỏ sai ở bản 0.3.1 */
beforeEach(() => { freezeTime(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; });
afterEach(() => { setLocale('en'); ui.chatOpen = false; vi.useRealTimers(); });

describe('lời chào theo giờ', () => {
  const at = (h: number, m = 0) => vi.setSystemTime(new Date(2026, 9, 2, h, m));
  it('tiếng Anh: "Good morning" tới 12:00, rồi "Good afternoon"', () => {
    setLocale('en');
    at(10, 59); expect(greeting()).toBe('Good morning');
    at(11, 0); expect(greeting()).toBe('Good morning');
    at(11, 59); expect(greeting()).toBe('Good morning');
    at(12, 0); expect(greeting()).toBe('Good afternoon');
    at(17, 59); expect(greeting()).toBe('Good afternoon');
    at(18, 0); expect(greeting()).toBe('Good evening');
  });
  it('tiếng Việt giữ "buổi trưa" từ 11 tới 14 giờ', () => {
    setLocale('vi');
    at(10, 59); expect(greeting()).toBe('Chào buổi sáng');
    at(11, 0); expect(greeting()).toBe('Chào buổi trưa');
    at(13, 59); expect(greeting()).toBe('Chào buổi trưa');
    at(14, 0); expect(greeting()).toBe('Chào buổi chiều');
  });
});

describe('câu chào của Hỏi đáp trong ghi chú', () => {
  it.each([['Falcon weekly planning!', ''], ['Ready?', ''], ['Notes.', ''], ['Wrap-up…', ''], ['Standup', '.'], ['Standup  ', '.'], ['', '.']])('endDot(%j) = %j', (title, dot) => { expect(endDot(title)).toBe(dot); });
  it.each(['en', 'vi'] as const)('%s: tên kết thúc bằng dấu câu thì không thêm dấu chấm; tên thường thì có', lang => {
    setLocale(lang); ui.chatOpen = true;
    const n = noteById('n-standup-0210')!;
    n.title = 'Falcon weekly planning!';
    expect(sidePaneHtml(n)).toContain('<strong>Falcon weekly planning!</strong> ');
    expect(sidePaneHtml(n)).not.toContain('!</strong>.');
    n.title = 'Standup';
    expect(sidePaneHtml(n)).toContain('<strong>Standup</strong>. ');
  });
});

describe('phiên bản tóm tắt', () => {
  it('nằm trong ⋯, ghi bản đang xem (#351)', () => {
    const n = noteById('n-standup-0210')!; render();
    const btn = document.createElement('button'); document.body.append(btn);
    noteMenu(n.id, btn);
    const item = [...document.querySelectorAll('.menu[role="menu"] button')].find(b => b.textContent!.includes('Summary versions'))!;
    expect(item.textContent).toContain('Version 1/1'); expect(item.getAttribute('aria-haspopup')).toBe('menu');
  });
});
