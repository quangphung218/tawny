import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { morph } from '../../src/core/morph';
import { selEnhance } from '../../src/core/select';

const html = (cur = 'b') => `<label for="s">Model</label><select class="input select-inline" id="s" data-key="k">${['a', 'b', 'c'].map(v => `<option value="${v}" ${v === cur ? 'selected' : ''}>Mục ${v.toUpperCase()}</option>`).join('')}</select>`;
const flush = () => new Promise(r => setTimeout(r, 0));
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

function mount(markup = html()) {
  const root = document.createElement('div'); root.innerHTML = markup; document.body.append(root);
  selEnhance(root);
  return { root, sel: root.querySelector('select') as HTMLSelectElement, box: root.querySelector('.sel-box') as HTMLElement };
}
afterEach(() => { key(document.activeElement || document.body, 'Escape'); document.body.innerHTML = ''; });

describe('ô chọn tự vẽ', () => {
  it('gắn combobox sau select: chép class, tên lấy từ nhãn, chữ đang chọn; select ẩn khỏi Tab và trình đọc màn hình', () => {
    const { sel, box } = mount();
    expect(box.id).toBe('s-cb');
    expect(box.className).toBe('input select-inline sel-box');
    expect(box.getAttribute('role')).toBe('combobox');
    expect(box.getAttribute('aria-label')).toBe('Model');
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(box.querySelector('.sel-val')!.textContent).toBe('Mục B');
    expect(Array.from(box.querySelectorAll('.sel-size > span')).map(s => s.textContent)).toEqual(['Mục A', 'Mục B', 'Mục C']);
    expect(sel.tabIndex).toBe(-1);
    expect(sel.getAttribute('aria-hidden')).toBe('true');
    selEnhance(document.body);
    expect(document.querySelectorAll('.sel-box')).toHaveLength(1);
  });

  it('bàn phím: Enter mở, mũi tên đi, Enter chọn thì phát change và focus về ô; Esc đóng không đổi giá trị', () => {
    const { sel, box } = mount(); const changes: string[] = [];
    sel.addEventListener('change', () => changes.push(sel.value));
    box.focus(); key(box, 'Enter');
    const pop = document.querySelector('.sel-pop')!;
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(box.getAttribute('aria-controls')).toBe(pop.id);
    expect(pop.getAttribute('role')).toBe('listbox');
    expect(document.getElementById(box.getAttribute('aria-activedescendant')!)!.textContent).toBe('Mục B');
    key(box, 'ArrowDown');
    expect(document.getElementById(box.getAttribute('aria-activedescendant')!)!.textContent).toBe('Mục C');
    key(box, 'Enter');
    expect(document.querySelector('.sel-pop')).toBeNull();
    expect(changes).toEqual(['c']);
    expect(box.querySelector('.sel-val')!.textContent).toBe('Mục C');
    expect(document.activeElement).toBe(box);

    key(box, ' '); key(box, 'Home'); key(box, 'Escape');
    expect(document.querySelector('.sel-pop')).toBeNull();
    expect(sel.value).toBe('c');
    expect(box.getAttribute('aria-expanded')).toBe('false');
  });

  it('gõ chữ nhảy tới mục khớp, không phân biệt dấu; phím đã dùng không lọt ra phím tắt của app', () => {
    const { box } = mount('<select class="input" id="t"><option>Sáng</option><option>Tối</option><option>Theo hệ thống</option></select>');
    let leaked = 0; const spy = () => { leaked++; };
    document.addEventListener('keydown', spy);
    box.focus(); key(box, 't');
    expect(document.getElementById(box.getAttribute('aria-activedescendant')!)!.textContent).toBe('Tối');
    key(box, 'h');
    expect(document.getElementById(box.getAttribute('aria-activedescendant')!)!.textContent).toBe('Theo hệ thống');
    document.removeEventListener('keydown', spy);
    expect(leaked).toBe(0);
  });

  it('optgroup thành nhóm có tiêu đề, data-hint thành nhãn phụ, mục tắt bị bỏ qua khi đi bằng mũi tên', () => {
    const { box } = mount('<select class="input" id="g"><optgroup label="On device"><option value="1" data-hint="On device">qwen</option><option value="2" disabled>llama</option></optgroup><optgroup label="Google"><option value="3">gemini</option></optgroup></select>');
    box.focus(); key(box, 'Enter');
    const groups = document.querySelectorAll('.sel-pop [role="group"]');
    expect(Array.from(groups).map(g => document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent)).toEqual(['On device', 'Google']);
    expect(document.querySelector('.sel-opt .sel-hint')!.textContent).toBe('On device');
    key(box, 'ArrowDown');
    expect(document.getElementById(box.getAttribute('aria-activedescendant')!)!.textContent).toBe('gemini');
  });

  it('vẽ lại bằng morph khi đang mở: giữ node ô, focus và danh sách đang mở', async () => {
    const root = document.createElement('div'); document.body.append(root);
    morph(root, html()); await flush();
    const box = root.querySelector('.sel-box') as HTMLElement;
    box.focus(); key(box, 'Enter'); key(box, 'ArrowDown');
    morph(root, html()); await flush();
    expect(root.querySelector('.sel-box')).toBe(box);
    expect(root.querySelectorAll('.sel-box')).toHaveLength(1);
    expect(document.activeElement).toBe(box);
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.sel-pop')).not.toBeNull();
    expect(document.getElementById(box.getAttribute('aria-activedescendant')!)!.textContent).toBe('Mục C');
  });

  it('code đổi danh sách lựa chọn (innerHTML) thì chữ trên ô cập nhật theo', async () => {
    const { sel, box } = mount();
    sel.innerHTML = '<option value="x" selected>Micro USB</option>'; await flush();
    expect(box.querySelector('.sel-val')!.textContent).toBe('Micro USB');
  });

  it('focus vào select ẩn (nhãn for=, code gọi .focus()) chuyển sang combobox', () => {
    const { sel, box } = mount();
    sel.focus();
    expect(document.activeElement).toBe(box);
  });
});

describe('ô gõ có gợi ý (input list=)', () => {
  const cmbHtml = (v = '') => `<div class="field"><label for="m">Model</label><input class="input" id="m" name="model" list="m-list" value="${v}"><datalist id="m-list"><option value="gpt-4.1"><option value="gpt-4o-mini"><option value="o3"></datalist><span class="hint">Gợi ý</span></div>`;
  function mountCmb(v = '') {
    const root = document.createElement('div'); root.innerHTML = cmbHtml(v); document.body.append(root);
    selEnhance(root);
    return { root, inp: root.querySelector('input') as HTMLInputElement, btn: root.querySelector('.cmb-btn') as HTMLButtonElement };
  }
  const shown = () => Array.from(document.querySelectorAll('.sel-pop .sel-opt-text')).map(o => o.textContent);
  const typeIn = (inp: HTMLInputElement, v: string) => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); };

  it('bỏ datalist gốc: list chuyển sang data-list, ô thành combobox bọc trong .cmb cùng nút mũi tên', () => {
    const { inp, btn } = mountCmb('o3');
    expect(inp.hasAttribute('list')).toBe(false);
    expect(inp.dataset.list).toBe('m-list');
    expect(inp.getAttribute('role')).toBe('combobox');
    expect(inp.getAttribute('aria-autocomplete')).toBe('list');
    expect(inp.getAttribute('aria-expanded')).toBe('false');
    expect(inp.parentElement!.className).toBe('cmb');
    expect(btn.tabIndex).toBe(-1);
    expect(btn.querySelector('.sel-chev')).not.toBeNull();
    expect(inp.value).toBe('o3');
    selEnhance(document.body);
    expect(document.querySelectorAll('.cmb')).toHaveLength(1);
  });

  it('gõ chữ lọc danh sách, không tự chọn; gõ chữ không khớp thì đóng; giá trị gõ tự do giữ nguyên', () => {
    const { inp } = mountCmb();
    inp.focus(); typeIn(inp, '4O');
    expect(shown()).toEqual(['gpt-4o-mini']);
    expect(inp.getAttribute('aria-expanded')).toBe('true');
    expect(inp.hasAttribute('aria-activedescendant')).toBe(false);
    typeIn(inp, 'claude-x');
    expect(document.querySelector('.sel-pop')).toBeNull();
    expect(inp.value).toBe('claude-x');
  });

  it('nút mũi tên mở toàn bộ danh sách dù đang có chữ; bấm mục thì điền, phát input/change, focus ở ô', () => {
    const { inp, btn } = mountCmb('gpt-4.1'); const ev: string[] = [];
    inp.addEventListener('change', () => ev.push('change:' + inp.value));
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(shown()).toEqual(['gpt-4.1', 'gpt-4o-mini', 'o3']);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.sel-opt[aria-selected="true"]')!.textContent).toBe('gpt-4.1');
    (document.querySelectorAll('.sel-opt')[2] as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(inp.value).toBe('o3');
    expect(ev).toEqual(['change:o3']);
    expect(document.querySelector('.sel-pop')).toBeNull();
    expect(document.activeElement).toBe(inp);
  });

  it('bàn phím: mũi tên xuống mở và đi, Enter chọn, Esc đóng không lọt ra ngoài, Tab giữ chữ đang gõ', () => {
    const { inp } = mountCmb('gpt-4o-mini'); let leaked = 0; const spy = () => { leaked++; };
    inp.focus(); key(inp, 'ArrowDown');
    const pop = document.querySelector('.sel-pop')!;
    expect(inp.getAttribute('aria-controls')).toBe(pop.id);
    expect(document.getElementById(inp.getAttribute('aria-activedescendant')!)!.textContent).toBe('gpt-4o-mini');
    key(inp, 'ArrowDown'); key(inp, 'Enter');
    expect(inp.value).toBe('o3');
    expect(document.querySelector('.sel-pop')).toBeNull();

    document.addEventListener('keydown', spy);
    key(inp, 'ArrowUp'); key(inp, 'Escape');
    expect(document.querySelector('.sel-pop')).toBeNull();
    expect(leaked).toBe(0);
    document.removeEventListener('keydown', spy);

    typeIn(inp, 'gpt'); key(inp, 'ArrowDown'); key(inp, 'Tab');
    expect(document.querySelector('.sel-pop')).toBeNull();
    expect(inp.value).toBe('gpt');
  });

  it('vẽ lại bằng morph khi đang mở: giữ node ô, chữ đang gõ và danh sách', async () => {
    // Không bọc .field: jsdom thiếu CSS.escape mà morph dùng cho ô trong .field
    const bare = cmbHtml().replace('<div class="field">', '<div>');
    const root = document.createElement('div'); document.body.append(root);
    morph(root, bare); await flush();
    const inp = root.querySelector('input') as HTMLInputElement;
    inp.focus(); typeIn(inp, 'gpt');
    morph(root, bare); await flush();
    expect(root.querySelector('input')).toBe(inp);
    expect(root.querySelectorAll('.cmb')).toHaveLength(1);
    expect(inp.value).toBe('gpt');
    expect(inp.getAttribute('aria-expanded')).toBe('true');
    expect(shown()).toEqual(['gpt-4.1', 'gpt-4o-mini']);
  });
});

describe('prototype giữ cùng bản ô chọn', () => {
  it('thân hàm trong docs/spec/index.html giống src/core/select.ts', () => {
    // src/core/select.ts lấy aria-label nút mở gợi ý từ t() (giao diện nhiều ngôn ngữ); prototype viết sẵn chữ Việt.
    // Chuẩn hoá chỗ đó về cùng một chữ rồi so: test giữ logic ô chọn giống prototype, không so chữ giao diện.
    const body = (s: string) => s.slice(s.indexOf('const SEL_CHEV'), s.indexOf('selEnhance(document);')).replace(/^export /gm, '')
      .replace("' + t('core.select.openSuggestions') + '", 'Mở danh sách gợi ý');
    expect(body(readFileSync('docs/spec/index.html', 'utf8'))).toBe(body(readFileSync('src/core/select.ts', 'utf8')));
  });
});
