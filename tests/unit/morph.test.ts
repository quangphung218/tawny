import { beforeAll, describe, expect, it, vi } from 'vitest';
import { morph } from '../../src/core/morph';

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

/* #230: ảnh, ảnh chụp, clip có src là blob URL do media/view.ts fillMedia gắn sau khi vẽ; HTML vẽ lại không có src.
   Sơ đồ mermaid: HTML vẽ lại là khung rỗng. Vẽ lại cùng màn (thêm nhãn, đổi thư mục, bấm tab đang mở) phải giữ chúng. */
describe('morph: ảnh, clip và sơ đồ trong ghi chú', () => {
  const preview = (img: string, src = 'graph TD; A-->B') => `<div class="media-preview"><img data-media-id="${img}" alt="a" loading="lazy"><video data-media-id="v-1" controls></video><div class="mermaid-box" data-mermaid="${src}"></div></div>`;
  function filled(root: HTMLElement) {
    const img = root.querySelector('img')!; const video = root.querySelector('video')!; const box = root.querySelector<HTMLElement>('.mermaid-box')!;
    img.src = 'blob:img'; (img as any)._filled = { id: img.dataset.mediaId }; video.src = 'blob:video'; (video as any)._filled = { id: 'v-1' };
    box.innerHTML = '<svg id="drawn"></svg>'; box.classList.add('is-drawn'); (box as any)._drawn = { src: box.dataset.mermaid, done: true };
    return { img, video, box };
  }
  it('cùng file, cùng nguồn sơ đồ: giữ src, cờ, hình đã vẽ', () => {
    const root = document.createElement('div'); root.innerHTML = preview('m-1');
    const { img, video, box } = filled(root);
    morph(root, preview('m-1'));
    expect(root.querySelector('img')).toBe(img); expect(img.getAttribute('src')).toBe('blob:img'); expect((img as any)._filled).toBeTruthy();
    expect(video.getAttribute('src')).toBe('blob:video');
    expect(box.querySelector('#drawn')).not.toBeNull(); expect(box.classList.contains('is-drawn')).toBe(true);
  });
  it('đổi sang file khác, sơ đồ đổi nguồn: bỏ src và cờ để fillMedia gắn và vẽ lại', () => {
    const root = document.createElement('div'); root.innerHTML = preview('m-1');
    const { img, box } = filled(root);
    morph(root, preview('m-2', 'graph LR; X-->Y'));
    expect(root.querySelector('img')).toBe(img); expect(img.dataset.mediaId).toBe('m-2');
    expect(img.hasAttribute('src')).toBe(false); expect((img as any)._filled).toBeUndefined();
    expect(box.dataset.mermaid).toBe('graph LR; X-->Y'); expect(box.firstChild).toBeNull(); expect((box as any)._drawn).toBeUndefined();
  });
});
