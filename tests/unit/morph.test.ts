import { describe, expect, it } from 'vitest';
import { morph } from '../../src/core/morph';

const rows = (names: string[]) => `<ul class="list">${names.map(n => `<li><a href="#/note/${n}"><strong>${n}</strong></a></li>`).join('')}</ul>`;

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
