import { beforeAll, describe, expect, it, vi } from 'vitest';
import { morph, settle } from '../../src/core/morph';

const rows = (names: string[]) => `<ul class="list">${names.map(n => `<li><a href="#/note/${n}"><strong>${n}</strong></a></li>`).join('')}</ul>`;
// jsdom chưa có matchMedia: không giảm chuyển động, để morph gắn lớp chuyển động dòng khi animate: true
beforeAll(() => { vi.stubGlobal('matchMedia', () => ({ matches: false })); });

describe('morph: vẽ lại chỉ đổi phần khác', () => {
  it('xoá một dòng ở giữa: dòng đó rời đi, các dòng khác giữ node', () => {
    const root = document.createElement('div'); root.innerHTML = rows(['a', 'b', 'c']);
    const [a, , c] = Array.from(root.querySelectorAll('li'));
    morph(root, rows(['a', 'c']));
    const after = Array.from(root.querySelectorAll('li'));
    expect(after).toEqual([a, c]);
    expect(after.some(li => li.hasAttribute('id') || li.hasAttribute('data-mk'))).toBe(false); // id tạm đã gỡ
  });

  it('thêm dòng lên đầu: các dòng cũ giữ node', () => {
    const root = document.createElement('div'); root.innerHTML = rows(['a', 'b']);
    const [a, b] = Array.from(root.querySelectorAll('li'));
    morph(root, rows(['z', 'a', 'b']));
    const after = Array.from(root.querySelectorAll('li'));
    expect(after.slice(1)).toEqual([a, b]);
    expect(after[0].textContent).toBe('z');
  });

  /* T114: đổi góc nhìn (data-view: thư mục, bộ lọc) là thay cả danh sách, không chuyển động dòng; cùng góc nhìn thì có */
  const view = (key: string, names: string[], extra = '') => `<section class="screen" data-view="${key}">${rows(names)}${extra}</section>`;
  it('cùng data-view: dòng rời mờ đi rồi mới gỡ, dòng mới gắn is-row-entering', () => {
    const root = document.createElement('div'); root.innerHTML = view('all', ['a', 'b']);
    const [, b] = Array.from(root.querySelectorAll('li'));
    morph(root, view('all', ['a', 'c']), { animate: true });
    expect(root.contains(b)).toBe(true); expect(b.classList.contains('is-row-leaving')).toBe(true);
    const c = Array.from(root.querySelectorAll('li')).find(li => li.textContent === 'c')!;
    expect(c.classList.contains('is-row-entering')).toBe(true);
  });
  it('đổi data-view (chuyển thư mục): dòng cũ gỡ ngay, dòng mới không chuyển động, dòng chung giữ node, nhóm mới không so le', () => {
    const root = document.createElement('div'); root.innerHTML = view('all', ['a', 'b']);
    const [a, b] = Array.from(root.querySelectorAll('li'));
    morph(root, view('f1', ['a', 'c'], '<ul class="list stagger"><li><a href="#/note/d"><strong>d</strong></a></li></ul>'), { animate: true });
    expect(root.contains(b)).toBe(false);
    expect(root.querySelectorAll('li')[0]).toBe(a);
    expect(root.querySelectorAll('.is-row-leaving, .is-row-entering').length).toBe(0);
    expect(root.querySelectorAll('.stagger').length).toBe(1);
    expect(root.querySelector('.stagger')!.classList.contains('is-settled')).toBe(true);
    expect(root.querySelector('[data-view]')!.getAttribute('data-view')).toBe('f1');
  });
  it('nhóm .stagger thêm khi cùng góc nhìn: nhóm được đánh dấu is-settled, dòng trong nhóm gắn is-row-entering', () => {
    const root = document.createElement('div'); root.innerHTML = view('all', ['a']);
    morph(root, view('all', ['a'], '<ul class="list stagger"><li><a href="#/note/d"><strong>d</strong></a></li></ul>'), { animate: true });
    const grp = root.querySelector('.stagger')!;
    expect(grp.classList.contains('is-settled')).toBe(true);
    expect(grp.querySelector('li')!.classList.contains('is-row-entering')).toBe(true);
  });

  it('mascot đã gắn cùng trạng thái được giữ; đổi trạng thái thì để trống cho mountMascots gắn lại', () => {
    const root = document.createElement('div');
    root.innerHTML = '<span class="mascot-slot" data-mascot="idle"><svg class="mascot mascot--idle"></svg></span>';
    const svg = root.querySelector('svg');
    morph(root, '<span class="mascot-slot" data-mascot="idle"></span>');
    expect(root.querySelector('svg')).toBe(svg);
    morph(root, '<span class="mascot-slot" data-mascot="listening"></span>');
    expect(root.querySelector('svg')).toBeNull();
  });

  it('vùng data-keep do code khác điền không bị đặt lại', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>1</p><span id="perm-status" data-keep>cũ</span>';
    root.querySelector('#perm-status')!.innerHTML = '<b>Đã cho phép</b>';
    morph(root, '<p>2</p><span id="perm-status" data-keep>cũ</span>');
    expect(root.querySelector('p')!.textContent).toBe('2');
    expect(root.querySelector('#perm-status')!.innerHTML).toBe('<b>Đã cho phép</b>');
  });

  it('file ghi âm giữ src đã gắn; đổi sang file khác thì bỏ src cũ', () => {
    const root = document.createElement('div');
    root.innerHTML = '<audio data-audio-id="x1" aria-label="A"></audio>';
    const el = root.querySelector('audio')!; el.setAttribute('src', 'blob:x1');
    morph(root, '<audio data-audio-id="x1" aria-label="B"></audio>');
    expect(root.querySelector('audio')).toBe(el);
    expect(el.getAttribute('src')).toBe('blob:x1');
    expect(el.getAttribute('aria-label')).toBe('B');
    morph(root, '<audio data-audio-id="x2" aria-label="B"></audio>');
    expect(el.hasAttribute('src')).toBe(false);
  });
});

/* #157 review: màn vẽ lại vì việc chạy nền trong lúc người dùng đã gõ rồi chuyển focus sang chỗ khác */
describe('morph: giữ chữ đã gõ mà chưa lưu', () => {
  const draw = (html: string) => { const root = document.createElement('div'); document.body.append(root); root.innerHTML = html; return root; };
  const f = (root: Element) => root.querySelector('input, textarea') as HTMLInputElement;
  const inp = (v: string, extra = '') => `<form data-form="ai" data-provider="a"><input id="x" name="x" value="${v}" ${extra}></form>`;
  it.each([['text', inp('cũ')], ['password, HTML không có value', '<form data-form="ai" data-provider="a"><input id="x" name="x" type="password"></form>'], ['textarea', '<textarea id="x">cũ</textarea>'], ['textarea rỗng', '<textarea id="x"></textarea>']])('%s: HTML mới vẫn mang giá trị cũ thì giữ chữ, vẽ lại nhiều lần cũng giữ', (_n, html) => {
    const root = draw(html); f(root).value = 'đang gõ'; expect(document.activeElement).not.toBe(f(root));
    const node = f(root); morph(root, html); morph(root, html + '<p>khác</p>'); expect(f(root)).toBe(node); expect(node.value).toBe('đang gõ');
  });
  it.each([['input', inp('cũ'), inp('mới')], ['textarea', '<textarea id="x">cũ</textarea>', '<textarea id="x">mới</textarea>']])('%s: HTML mới mang giá trị khác thì theo giá trị mới', (_n, a, b) => {
    const root = draw(a); f(root).value = 'đang gõ'; morph(root, b); expect(f(root).value).toBe('mới'); expect(f(root).defaultValue).toBe('mới');
  });
  it('ô code đã xoá hay đặt lại (value = "", settle): giữ đúng giá trị đó, gõ tiếp vẫn được giữ', () => {
    const root = draw(inp('')); f(root).value = 'câu hỏi'; f(root).value = ''; morph(root, inp('')); expect(f(root).value).toBe('');
    settle(f(root), 'đã lưu'); morph(root, inp('đã lưu')); expect(f(root).value).toBe('đã lưu');
    f(root).value = 'sửa tiếp'; morph(root, inp('đã lưu')); expect(f(root).value).toBe('sửa tiếp');
  });
  it('form của đối tượng khác, hay ô khác: không mang chữ sang', () => {
    const root = draw(inp('')); f(root).value = 'sk-a'; morph(root, inp('').replace('data-provider="a"', 'data-provider="b"')); expect(f(root).value).toBe('');
    f(root).value = 'sk-b'; morph(root, inp('').replace('name="x"', 'name="y"').replace('data-provider="a"', 'data-provider="b"')); expect(f(root).value).toBe('');
    const bare = draw('<input>'); f(bare).value = 'a'; morph(bare, '<input>'); expect(f(bare).value).toBe('');
  });
  it('ô ghi state theo từng phím: theo HTML mới (xoá bộ lọc thì ô tìm kiếm trống)', () => {
    for (const a of ['data-action="notes-search"', 'data-action="ob-name"', 'data-tfind="q"', 'data-bind="title"']) { const root = draw(inp('', a)); f(root).value = 'từ khoá'; morph(root, inp('', a)); expect(f(root).value).toBe(''); }
  });
  it('checkbox, select, range: theo HTML mới như trước', () => {
    const html = '<input id="c" type="checkbox"><select id="s"><option value="1" selected>1</option><option value="2">2</option></select><input id="r" type="range" value="3" min="0" max="9">';
    const root = draw(html); const q = (s: string) => root.querySelector(s) as any; q('#c').checked = true; q('#s').value = '2'; q('#r').value = '7';
    morph(root, html); expect([q('#c').checked, q('#s').value, q('#r').value]).toEqual([false, '1', '3']);
  });
  it('typed: false: không giữ (hộp thoại đổi sang hộp khác)', () => { const root = draw(inp('')); f(root).value = 'a'; morph(root, inp(''), { typed: false }); expect(f(root).value).toBe(''); });
});

describe('đang gõ chữ của một việc thì màn vẽ lại (#351)', () => {
  const list = (names: string[]) => `<ul class="action-list">${names.map((x, i) => `<li><span class="check-text-main" tabindex="0" data-enh="actions" data-index="${i}" data-note="n">${x}</span></li>`).join('')}</ul>`;
  beforeAll(() => { vi.stubGlobal('CSS', { escape: (s: string) => s }); }); // jsdom không có CSS.escape
  const typing = (at: number, text: string) => {
    const root = document.createElement('div'); document.body.append(root); root.innerHTML = list(['a', 'b', 'c']); const li = Array.from(root.querySelectorAll('li')); const el = li[at]!.firstElementChild as HTMLElement;
    Object.defineProperty(el, 'isContentEditable', { value: true }); el.focus(); el.textContent = text; return { root, li, el, now: () => Array.from(root.querySelectorAll('li')) };
  };
  it('khoá theo chữ đã khác: dòng vẫn giữ node, focus và chữ đang gõ', () => {
    const { root, li, el, now } = typing(1, 'b đang gõ'); morph(root, list(['a', 'b', 'c'])); expect(now()).toEqual(li); expect(document.activeElement).toBe(el); expect(el.textContent).toBe('b đang gõ'); expect(now().some(x => x.id)).toBe(false); root.remove();
  });
  it('số dòng đã đổi: không ghép dòng đang gõ với việc khác ở cùng vị trí', () => {
    const { root, li, now } = typing(1, 'b đang gõ'); morph(root, list(['b', 'c'])); expect(now()[1]).toBe(li[2]); expect(now()[1]!.textContent).toBe('c'); root.remove();
  });
});
