// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from '@typescript/typescript6'; // TS 7 không có JS API; gói tương thích chính thức giữ API 6.0
import { describe, expect, it } from 'vitest';

/* Guard i18n: chữ tiếng Việt có dấu chỉ được nằm trong từ điển tiếng Việt (src/i18n/vi/, electron/i18n/vi.ts).
   Quét mọi chuỗi trong mã (string literal '…' "…", template `…` kể cả phần giữa các ${}) của src/ và electron/
   bằng AST của TypeScript, nên comment và regex literal không bị tính; quét index.html, popup.html sau khi bỏ
   comment HTML và comment JS trong <script>. Chỗ cố ý giữ chữ Việt ghi trong ALLOW kèm lý do. */

const ROOT = path.resolve(import.meta.dirname, '../..');
/** Chữ cái tiếng Việt có dấu (và đ), hoa và thường */
export const VI_CHAR = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴĐ]/;

/** Thư mục/file được phép chứa chữ Việt: chính là từ điển tiếng Việt */
const VI_HOME = [/^src\/i18n\/vi\//, /^electron\/i18n\/vi\.ts$/];

/** Chỗ cố ý giữ chữ Việt ngoài từ điển: [file, đoạn chữ trong chuỗi, lý do] */
const ALLOW: [string, string, string][] = [
  ['src/config/defaults.ts', 'Mặc định', "Giá trị ai.stt.model đã lưu trong dữ liệu (dữ liệu cũ và test migrate so đúng chuỗi); STT trình duyệt không hiện model nên người dùng không thấy"],
  ['src/i18n/index.ts', 'Tiếng Việt', 'Tên ngôn ngữ viết bằng chính ngôn ngữ đó (endonym), giống nhau ở mọi giao diện'],
  ['src/ai/local-summary.ts', 'và là của có', 'Từ dừng tiếng Việt để chấm điểm câu của người dùng khi tóm tắt nhanh (#66), không phải chữ hiển thị'],
  ['src/screens/editor.ts', 'và của là có', 'Từ dừng tiếng Việt để lọc từ khoá trong lời thoại của người dùng (tab Phân tích), không phải chữ hiển thị'],
  ['src/export/share-page.ts', "replace(/đ/g,'d')", 'Script tìm không dấu của trang chia sẻ (#158), cùng phép gấp đ → d như core/fold.ts, không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'anh ông chú', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'chị bà cô', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'bác em thầy', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'nhóm', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'đội', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'phòng', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'bộ phận', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'khách hàng,khách', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'và hoặc với cùng', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  ['src/export/owner-names.ts', 'bên từ của', 'Từ để nhận ra tên người trong chữ do model trả (#349), không phải chữ hiển thị'],
  // Đoạn rỗng: cả file. File chỉ chứa dữ liệu so khớp, không có chữ hiển thị nào
  ['src/transcript/hallucination.ts', '', 'Cụm câu bịa tiếng Việt của whisper ("đăng ký kênh", "phụ đề"…) để so với lời thoại (#63), không phải chữ hiển thị'],
];

export interface Hit { line: number; text: string }

/** Chuỗi có chữ Việt trong một file TypeScript/JavaScript (bỏ comment, regex literal) */
export function viStrings(code: string, fileName = 'x.ts'): Hit[] {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits: Hit[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n)) {
      const text = (n as any).text as string;
      if (VI_CHAR.test(text)) hits.push({ line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, text });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

/** Chữ Việt trong một file HTML: bỏ comment HTML; trong <script> dùng viStrings (bỏ comment JS) */
export function viHtml(html: string): Hit[] {
  const hits: Hit[] = [];
  const lineAt = (i: number) => html.slice(0, i).split('\n').length;
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  let rest = html.replace(/<!--[\s\S]*?-->/g, blank);
  rest = rest.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (all, open, body, close, at: number) => {
    const base = lineAt(at) - 1;
    for (const h of viStrings(body)) hits.push({ line: base + h.line, text: h.text });
    return open + blank(body) + close;
  });
  rest.split('\n').forEach((l, i) => { if (VI_CHAR.test(l)) hits.push({ line: i + 1, text: l.trim() }); });
  return hits.sort((a, b) => a.line - b.line);
}

const walk = (d: string): string[] => readdirSync(d).flatMap(f => {
  const p = path.join(d, f);
  if (statSync(p).isDirectory()) return f === 'node_modules' ? [] : walk(p);
  return /\.(ts|tsx|mts|js|mjs)$/.test(f) && !f.endsWith('.d.ts') ? [p] : [];
});

function offenders(): string[] {
  const rel = (p: string) => path.relative(ROOT, p).split(path.sep).join('/');
  const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'electron'))].map(rel).filter(f => !VI_HOME.some(r => r.test(f)));
  const out: string[] = [];
  const check = (f: string, hits: Hit[]) => {
    for (const h of hits) {
      if (ALLOW.some(([af, frag]) => af === f && h.text.includes(frag))) continue;
      out.push(`${f}:${h.line}: ${JSON.stringify(h.text.slice(0, 80))}`);
    }
  };
  for (const f of files) check(f, viStrings(readFileSync(path.join(ROOT, f), 'utf8'), f));
  for (const f of ['index.html', 'popup.html']) check(f, viHtml(readFileSync(path.join(ROOT, f), 'utf8')));
  return out;
}

describe('guard i18n: không còn chữ Việt ngoài từ điển tiếng Việt', () => {
  it('src/, electron/, index.html, popup.html', () => {
    expect(offenders()).toEqual([]);
  });

  it('mỗi dòng ALLOW còn khớp một chuỗi thật và có lý do', () => {
    for (const [f, frag, why] of ALLOW) {
      expect(why.length, `${f}: lý do`).toBeGreaterThan(10);
      expect(viStrings(readFileSync(path.join(ROOT, f), 'utf8'), f).some(h => h.text.includes(frag)), `${f}: "${frag}"`).toBe(true);
    }
  });

  /* Đột biến: mọi cách viết một chuỗi có chữ Việt mà prettier/tay người có thể sinh ra đều bị bắt; comment và regex thì không */
  it('bắt mọi cách viết chuỗi, bỏ qua comment và regex literal', () => {
    const one = (code: string) => viStrings(code).map(h => h.text);
    expect(one(`toast('Đã lưu')`)).toEqual(['Đã lưu']);
    expect(one(`toast("Đã lưu")`)).toEqual(['Đã lưu']);
    expect(one('toast(`Đã lưu`)')).toEqual(['Đã lưu']);
    expect(one('el.innerHTML = `<b>${n}</b> ghi chú`;')).toEqual(['</b> ghi chú']);
    expect(one('x = `${a} xong ${b} rồi`')).toEqual([' rồi']);
    expect(one('x = `a\n  <span>Lưu</span>\n`')).toEqual(['a\n  <span>Lưu</span>\n']);
    expect(one(`const T = { a: 'Mở' }; f(T.a)`)).toEqual(['Mở']);
    expect(one(`f(cond ? 'Bật' : 'Tắt')`)).toEqual(['Bật', 'Tắt']);
    expect(one(`const s = 'Đ' + 'ã'`)).toEqual(['Đ', 'ã']);
    expect(one(`// Đã lưu\n/* Ghi chú */ const a = 1; /** Tài liệu */`)).toEqual([]);
    expect(one(`const r = /đã lưu|ghi âm/i;`)).toEqual([]);
    expect(viStrings(`const e = <p>Xin chào</p>;`, 'x.tsx').map(h => h.text)).toEqual(['Xin chào']);
  });

  it('HTML: bắt chữ và thuộc tính, bỏ comment HTML và comment JS trong <script>', () => {
    const html = '<!DOCTYPE html>\n<!-- Ghi chú -->\n<title>Cuộc họp</title>\n<button aria-label="Mở menu"></button>\n<script>\n/* Đặt theme */ var a = "Lưu";\n</script>\n<p>ok</p>';
    expect(viHtml(html).map(h => `${h.line}:${h.text}`)).toEqual(['3:<title>Cuộc họp</title>', '4:<button aria-label="Mở menu"></button>', '6:Lưu']);
  });
});
