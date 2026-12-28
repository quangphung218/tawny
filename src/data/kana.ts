/* Tên viết bằng katakana trong câu tiếng Nhật (#287): "ランさん" là Lan. So cách đọc của chữ katakana với tên trong danh sách. Thuần, không DOM.
   Không đoán khi hai tên cùng khớp: model dịch tự viết theo cách đọc. */
const ROWS: Record<string, string> = {
  '': 'アイウエオ', k: 'カキクケコ', s: 'サシスセソ', t: 'タチツテト', n: 'ナニヌネノ', h: 'ハヒフヘホ', m: 'マミムメモ', r: 'ラリルレロ',
  g: 'ガギグゲゴ', z: 'ザジズゼゾ', d: 'ダヂヅデド', b: 'バビブベボ', p: 'パピプペポ',
};
const KANA = new Map<string, string>([['ヤ', 'ya'], ['ユ', 'yu'], ['ヨ', 'yo'], ['ワ', 'wa'], ['ヲ', 'o'], ['ン', 'n'], ['ヴ', 'vu'], ['ッ', ''], ['ー', '']]);
for (const [c, row] of Object.entries(ROWS)) [...row].forEach((k, i) => KANA.set(k, c + 'aiueo'[i]));
for (const [k, v] of [['シ', 'shi'], ['チ', 'chi'], ['ツ', 'tsu'], ['フ', 'fu'], ['ジ', 'ji'], ['ヂ', 'ji']] as const) KANA.set(k, v);
const SMALL: Record<string, string> = { ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ャ: 'ya', ュ: 'yu', ョ: 'yo' };

/** Cách đọc của một chuỗi katakana: "ラン" → "ran", "トゥアン" → "tuan" */
export function readKana(s: string): string {
  let out = '';
  for (const c of s) {
    const small = SMALL[c];
    if (!small) { out += KANA.get(c) ?? ''; continue; }
    // ファ → fa, トゥ → tu, チャ → cha, キャ → kya
    out = /^y/.test(small) && !/(sh|ch|j)i$/.test(out) ? out.replace(/i$/, '') + small : out.replace(/[aiueo]$/, '') + small.replace(/^y/, '');
  }
  return out;
}

/** Dạng rút gọn để so hai cách viết: tiếng Nhật không phân biệt l và r, v và b, và chèn nguyên âm sau phụ âm ("Nam" → "ナム") */
function bones(s: string): string {
  const x = s.replace(/l/g, 'r').replace(/v/g, 'b').replace(/f/g, 'h').replace(/sh/g, 's').replace(/ts/g, 't').replace(/j/g, 'z').replace(/ou$/, 'o').replace(/(.)\1+/g, '$1');
  const short = x.replace(/([^aiueo])[uo](?=[^aiueoy]|$)/g, '$1');
  // Tên rất ngắn: rút nữa thì tên nào cũng giống nhau
  return short.replace(/[aiueo]/g, '').length < 1 || short.length < 2 ? x : short;
}
/** Các cách một tên viết bằng chữ Latin (kể cả tên Việt) có thể được đọc trong tiếng Nhật */
function readings(name: string): Set<string> {
  const s = name.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z]/g, '');
  const base = s.replace(/^ngh?/, 'g').replace(/guye/, 'gue').replace(/ph/g, 'f').replace(/th/g, 't').replace(/kh/g, 'k').replace(/tr/g, 'ch').replace(/qu/g, 'ku').replace(/x/g, 's').replace(/c(?!h)/g, 'k').replace(/([aiueo])y/g, '$1i').replace(/uy/g, 'ui');
  const end = (nh: string) => base.replace(/anh/g, nh).replace(/nh/g, 'n').replace(/ng/g, 'n').replace(/h(?=[^aiueoy]|$)/g, (m, i: number) => (/[sc]/.test(base[i - 1] || '') ? m : ''));
  return new Set([end('an'), end('ain')].filter(Boolean).map(bones));
}

/** Các tên trong `names` xuất hiện bằng katakana trong câu: [chữ trong câu, tên, cách đọc] */
export function kanaNames(text: string, names: string[]): [from: string, name: string, read: string][] {
  const runs = [...new Set(text.match(/[ァ-ヴー]+/g) || [])]; if (!runs.length) return [];
  // Người Nhật gọi tên hai chữ viết liền: "ミンドゥック" là Minh Đức trong "Trần Minh Đức"
  const known = [...new Set(names.flatMap(x => { const w = x.split(/\s+/); return w.length > 2 ? [x, w.slice(-2).join(' ')] : [x]; }))].filter(x => /^[\p{Script=Latin}\p{M}\s.'’-]+$/u.test(x)).map(name => ({ name, as: readings(name) }));
  return runs.flatMap(run => {
    const read = readKana(run); const key = bones(read); const hit = read.length > 1 ? known.filter(k => k.as.has(key)) : [];
    return hit.length === 1 ? [[run, hit[0]!.name, read] as [string, string, string]] : [];
  });
}
