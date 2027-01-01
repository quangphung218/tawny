// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_BOTTOM, PAD, PANEL_H, SHEET_W, TOP, findDisplay, nearestCorner, panelHeight, parsePlace, placeOf, windowBounds, type Corner, type DisplayInfo } from '../../electron/popup-place';

/* Chỗ của cửa sổ nổi (#328): góc, màn hình, và phần 25% dưới màn hình mà thẻ và viên không được chạm. */
const AREA = { x: 0, y: 25, width: 1440, height: 875 };
const disp = (id: number, label: string, x: number, w = 1440, h = 900): DisplayInfo => ({ id, label, bounds: { x, y: 0, width: w, height: h }, workArea: { x, y: 25, width: w, height: h - 25 } });
/** Khung tờ giấy cỡ w × h khi neo ở góc c */
const sheetAt = (area: typeof AREA, c: Corner, w = SHEET_W, h = 154) => { const b = windowBounds(area, c); return { x: c[1] === 'r' ? b.x + b.width - PAD.x - w : b.x + PAD.x, y: c[0] === 't' ? b.y + PAD.top : b.y + b.height - PAD.bottom - h, width: w, height: h }; };

describe('windowBounds', () => {
  it('chỗ đầu tiên: bên phải, tờ giấy cách mép trên vùng làm việc 96 px', () => {
    const s = sheetAt(AREA, 'tr'); expect(s.y).toBe(25 + 96); expect(s.x + s.width).toBe(1440 - 12);
  });

  for (const area of [AREA, { x: -1920, y: 300, width: 1920, height: 1050 }, { x: 1440, y: -200, width: 1280, height: 695 }]) for (const c of ['tr', 'tl', 'br', 'bl'] as Corner[]) {
    it(`${c}, vùng làm việc ${area.width}×${area.height}: viên và thẻ cao nhất nằm trọn trên 75%, tấm cao nằm trong vùng làm việc`, () => {
      for (const [w, h] of [[176, 42], [SHEET_W, 132], [SHEET_W, 230]]) {
        const s = sheetAt(area, c, w, h);
        expect(s.x).toBeGreaterThanOrEqual(area.x); expect(s.x + s.width).toBeLessThanOrEqual(area.x + area.width);
        expect(s.y).toBeGreaterThanOrEqual(area.y); expect(s.y + s.height).toBeLessThanOrEqual(area.y + area.height * MAX_BOTTOM);
      }
      const p = sheetAt(area, c, SHEET_W, panelHeight(area, c));
      expect(p.y).toBeGreaterThanOrEqual(area.y); expect(p.y + p.height).toBeLessThanOrEqual(area.y + area.height);
    });
  }

  it('tấm cao 600 px, ngắn lại khi màn hình thấp', () => {
    expect(panelHeight(AREA, 'tr')).toBe(PANEL_H);
    expect(panelHeight({ ...AREA, height: 600 }, 'tr')).toBe(600 - TOP - PAD.bottom);
  });
});

it('nearestCorner: thả ở đâu thì về góc gần nhất của màn hình đó', () => {
  const at = (x: number, y: number) => nearestCorner(AREA, { x, y, width: 340, height: 154 });
  expect([at(1000, 60), at(50, 60), at(1000, 600), at(50, 600)]).toEqual(['tr', 'tl', 'br', 'bl']);
  for (const c of ['tr', 'tl', 'br', 'bl'] as Corner[]) expect(nearestCorner(AREA, sheetAt(AREA, c))).toBe(c);
});

describe('findDisplay', () => {
  const main = disp(1, 'Built-in', 0); const ext = disp(2, 'DELL', 1440, 2560, 1440); const p = placeOf(ext, 'bl');
  it('cùng id; id đổi sau khi cắm lại thì nhận theo tên và cỡ; rút ra thì không có', () => {
    expect(findDisplay([main, ext], p)).toBe(ext);
    expect(findDisplay([main, { ...ext, id: 9 }], p)?.id).toBe(9);
    expect(findDisplay([main], p)).toBeUndefined();
  });
  it('hai màn hình cùng loại: lấy đúng cái có id đã nhớ', () => { const twin = { ...ext, id: 3 }; expect(findDisplay([ext, twin], placeOf(twin, 'tr'))).toBe(twin); });
  it('id cũ cấp cho màn hình khác: lấy màn hình khớp tên và cỡ', () => {
    expect(findDisplay([{ ...main, id: 2 }, { ...ext, id: 9 }], p)?.id).toBe(9);
  });
});

it('parsePlace: file hỏng hay sai kiểu thì null', () => {
  const p = placeOf(disp(1, 'A', 0), 'tl'); expect(parsePlace(JSON.parse(JSON.stringify(p)))).toEqual(p);
  for (const bad of [null, 'x', {}, { ...p, corner: 'xx' }, { ...p, id: '1' }]) expect(parsePlace(bad)).toBeNull();
});
