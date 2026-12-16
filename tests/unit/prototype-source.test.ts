import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Bảo đảm phần tách từ prototype vẫn nguyên văn: CSS, markup và script không bị sửa.
const read = (file: string) => readFileSync(file, 'utf8');
const spec = read('docs/spec/index.html');
const app = read('index.html');
const main = read('src/main.ts');

const STYLE_ORDER = ['layout', 'tokens', 'components', 'screens', 'overrides'];
// Các hàm và hằng đã tách khỏi legacy sang src/core, src/data, src/config, src/router, src/overlays.
const EXTRACTED = [
  '\\$', '\\$\\$', 'esc', 'icon', 'pad', 'fmtTimer', 'fmtDate', 'fmtBytes', 'announce', 'toast', 'state', 'ui', 'rec',
  'PEOPLE', 'FOLDERS', 'TEMPLATES', 'makeNotes', 'load', 'save', 'fresh', 'AudioDB',
  'recCfg', 'privCfg', 'aiCfg', 'detectCfg',
  'route', 'go', 'render', 'afterRender', 'restoreFocus',
  'openModal', 'closeModal', 'confirmModal', 'openPalette', 'closePalette', 'openDrawer', 'closeDrawer', 'overlayState', 'syncInert', 'focusBack', 'wireField', 'syncField',
  // src/recording, src/detect, src/processing, src/transcript, src/ai
  'recStart', 'needCheck', 'ensureLiveMic', 'precheckModal', 'startCapture', 'beginRec', 'recStop', 'reviewModal', 'checkRecovery', 'micLost',
  'getMic', 'listMics', 'micPermState', 'micProblemModal', 'permExplainModal', 'media', 'perm', 'pre', 'QUALITY',
  'detectDismissed', 'dismissDetect', 'detectCheck', 'showDetect', 'renderDetect', 'onDeviceChange', 'detectSim', 'det',
  'autoProcess', 'procStart', 'procSet', 'procEnd', 'proc',
  'speechStart', 'whisperTranscribe', 'toWav16k', 'importAudio', 'SpeechRec', 'speechLang',
  'enhance', 'enhanceReal', 'runSummary', 'transcriptChunks', 'parseJSONLoose', 'toEnhanced', 'enhancePair', 'llmChat', 'chatReal',
  'pushVersion', 'addVersion', 'openCompare', 'SUM_SCHEMA', 'CHUNK_CHARS', 'MAX_VERSIONS', 'fetchJSON',
];
// Hàm của prototype đã được thay bằng hàm khác khi tách. versionBarHtml: thẻ phiên bản thành nút chọn cạnh tab (versionPickHtml, #186).
const REPLACED = ['fetchJSON', 'shareModal', 'versionBarHtml'];
// Hàm trả kết quả mẫu của prototype, app thật không dùng nên đã xoá. silencePrompt: im lặng lâu thì dừng thẳng, không hỏi.
// meetingCard: #188 thay thẻ họp ở Trang chủ bằng dòng gọn (screens/home.ts todayRow) và dải Cuộc họp tiếp theo.
// #189: màn Ghi âm thành bộ lọc Có ghi âm của màn Ghi chú; Mẫu ghi chú thành một mục trong Cài đặt (templatesSectionHtml).
// enforceLocal: #275 bỏ công tắc Chỉ trên máy, không còn gì để ép về model chạy trên máy.
const REMOVED = ['buildEnhanced', 'chatAnswer', 'silencePrompt', 'meetingCard', 'renderRecordings', 'renderTemplates', 'fillListAudio', 'fileMissingText', 'enforceLocal', 'flowBadge'];
// flowBadge: #281 bỏ nhãn luồng dữ liệu (Trên máy / Gửi ra ngoài) trên thẻ nhà cung cấp
const SCREENS = ['home', 'notes', 'editor', 'tasks', 'templates', 'settings', 'ai', 'onboarding'];
function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : []; });
}
const ROOTS = ['app', 'bottom-nav', 'drawer-root', 'recbar-root', 'palette-root', 'modal-root', 'detect-root', 'toast-root', 'sr-live'];

function between(html: string, open: string, close: string) {
  const start = html.indexOf(open) + open.length;
  return html.slice(start, html.indexOf(close, start));
}
function bodyMarkup(html: string) {
  const body = html.slice(html.indexOf('<body>\n') + '<body>\n'.length);
  return body.slice(0, body.lastIndexOf('<script'));
}
/* i18n: app dịch chữ của <body> (mặc định English, tên Tawny; src/core/locale.ts applyDocText đọc data-i18n-label),
   còn prototype là tiếng Việt. So cấu trúc: bỏ data-i18n*, đưa giá trị aria-label và chữ giữa hai thẻ về một dấu chỗ. */
function bodyShape(html: string) {
  return bodyMarkup(html)
    .replace(/ data-i18n(-label)?="[^"]*"/g, '')
    .replace(/ aria-label="[^"]*"/g, ' aria-label="…"')
    .replace(/>([^<>]*\S[^<>]*)</g, '>…<');
}

describe('nguồn tách từ prototype', () => {
  it('ghép src/styles theo thứ tự trong main.ts ra đúng khối <style> gốc', () => {
    const css = STYLE_ORDER.map(name => read(`src/styles/${name}.css`)).join('');
    expect(css).toBe(between(spec, '<style>\n', '</style>'));
  });

  it('main.ts nạp CSS đúng thứ tự gốc, trước script của prototype', () => {
    const positions = [...STYLE_ORDER.map(name => main.indexOf(`./styles/${name}.css`)), main.indexOf("from './events'")];
    expect(positions.every(p => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('đã xoá src/legacy, mỗi hàm của prototype được khai báo đúng một lần trong src', () => {
    expect(existsSync('src/legacy')).toBe(false);
    const script = spec.slice(spec.lastIndexOf('<script>\n') + '<script>\n'.length, spec.lastIndexOf('</script>'));
    for (const name of EXTRACTED) {
      expect(script, `prototype có ${name}`).toMatch(new RegExp(`^(async function|function|const|let) ${name}(?![\\w$])`, 'm'));
    }
    const src = tsFiles('src').map(read).join('\n');
    const names = [...script.matchAll(/^(?:async )?function ([\w$]+)/gm)].map(m => m[1]).filter(name => !REPLACED.includes(name) && !REMOVED.includes(name));
    for (const name of names) {
      const decls = src.match(new RegExp(`^(export )?(async )?function ${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'gm')) || [];
      expect(decls.length, `src khai báo ${name}`).toBe(1);
    }
    for (const name of REMOVED) {
      expect(src, `src không còn ${name}`).not.toMatch(new RegExp(`(?<![\\w$])${name}(?![\\w$])`));
    }
  });

  it('mỗi màn một file trong src/screens', () => {
    for (const s of SCREENS) expect(existsSync(`src/screens/${s}.ts`), s).toBe(true);
  });

  it('index.html giữ nguyên markup <body> và các vùng gốc', () => {
    expect(bodyShape(app)).toBe(bodyShape(spec));
    expect(bodyMarkup(app)).toContain('data-i18n-label="shell.top.openMenu"');
    const doc = new DOMParser().parseFromString(app, 'text/html');
    for (const id of ROOTS) expect(doc.getElementById(id), `#${id}`).not.toBeNull();
    expect(doc.querySelector('template#tpl-mascot')).not.toBeNull();
    expect(doc.querySelector('script[type="module"][src="/src/main.ts"]')).not.toBeNull();
  });

  it('index.html không còn tải Google Fonts', () => {
    expect(app).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });
});
