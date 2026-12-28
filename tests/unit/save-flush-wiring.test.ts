import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state, ui } from '../../src/core/state';
import { flushSave, save, savePending } from '../../src/data/save';
import { STORE_KEY } from '../../src/data/store';
import { installEvents } from '../../src/events';
import { render } from '../../src/router';

/* #71: app dựng bộ lắng nghe qua installEvents() (src/main.ts). Kiểm installEvents() có gắn flush lưu gộp:
   focus không ở ô ghi chú (không có focusout) mà cửa sổ bị ẩn, mất focus hay trang đóng thì chữ đang chờ vẫn được lưu. */
const NOTE = 'n-standup-0210';
const storedRaw = () => JSON.parse(mem.get(STORE_KEY)!).notes.find((n: any) => n.id === NOTE).raw as string;

/** Gõ bằng sự kiện input thật (bubbles), đi qua listener của installEvents() */
function typeInArea(text: string) {
  const el = document.querySelector<HTMLTextAreaElement>('#notes-area')!;
  for (const ch of text) { el.value += ch; el.dispatchEvent(new Event('input', { bubbles: true })); }
}

beforeAll(() => { installEvents(); });
beforeEach(() => {
  freezeTime();
  mem.clear(); mountApp();
  state.settings.onboarded = true; replaceState({ ...state }); save();
  history.replaceState(null, '', `#/note/${NOTE}`); render(); ui.noteTab = 'mine'; render(); // ghi chú có biên bản mở ở tab Biên bản (#351)
});
afterEach(() => { flushSave(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('installEvents() gắn flush lưu gộp', () => {
  it('gõ qua listener của app thì chỉ hẹn lưu, chưa ghi', () => {
    typeInArea(' chờ lưu');
    expect(savePending()).toBe(true);
    expect(storedRaw()).not.toMatch(/ chờ lưu$/);
  });

  for (const [name, fire] of [
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
    ['beforeunload', () => window.dispatchEvent(new Event('beforeunload'))],
    ['blur', () => window.dispatchEvent(new Event('blur'))],
    ['visibilitychange hidden', () => { vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden'); document.dispatchEvent(new Event('visibilitychange')); }],
  ] as [string, () => void][]) {
    it(`${name} (không có focusout) thì lưu ngay`, () => {
      typeInArea(' sắp đóng');
      fire();
      expect(savePending()).toBe(false);
      expect(storedRaw()).toMatch(/ sắp đóng$/);
    });
  }
});
