import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { closeApp, editStore, killApp, launchApp, readStore, relaunchApp, removeTempDir } from './launch';

/* #316 trên bản desktop: ghi chú đã xoá nằm trong userData/notes/trash/, ghi âm và ảnh trong IndexedDB. Xoá, thoát (hay bị tắt ngang), mở lại,
   Khôi phục: đủ lời thoại, bản tóm tắt, việc, nghe lại được. Đủ 30 ngày: ghi chú, ghi âm, ảnh mất, không file nào dưới userData còn chữ (#136). */
const TITLE = 'GONETITLE-OKAPI-7731'; const WORD = 'GONEWORD-OKAPI-5150'; const RAW = 'GONERAW-OKAPI-9042'; const SUM = 'GONESUM-OKAPI-3318'; const KEEP = 'KEEPTITLE-OKAPI-2468';
const ALL = [TITLE, WORD, RAW, SUM];
const DAY = 864e5;

function scan(dir: string, words: string[]) {
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f); const st = statSync(p, { throwIfNoEntry: false }); if (!st) continue;
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) { const b = readFileSync(p); for (const w of words) if (b.includes(Buffer.from(w, 'utf8')) || b.includes(Buffer.from(w, 'utf16le'))) hits.push(`${path.relative(dir, p)}: ${w}`); }
    }
  };
  walk(dir); return hits;
}
/** Ghi chú trong thùng rác trên đĩa */
const binOnDisk = (page: Page): Promise<any[]> => page.evaluate(() => { const r = (window as any).tawny.notes.load(); return r.trash.map((n: any) => ({ ...n, transcript: JSON.parse(n.transcript) })); });
/** Khoá trong một kho IndexedDB của app; kho chưa có thì rỗng */
const keys = (page: Page, name: string): Promise<string[]> => page.evaluate(name => new Promise<string[]>((res, rej) => {
  const o = indexedDB.open(name); o.onerror = () => rej(o.error);
  o.onsuccess = () => { const db = o.result; const st = db.objectStoreNames[0]; if (!st) { db.close(); res([]); return; } const q = db.transaction(st).objectStore(st).getAllKeys(); q.onsuccess = () => { db.close(); res(q.result.map(String)); }; q.onerror = () => rej(q.error); };
}), name);

/** App có một ghi chú đủ mọi phần (file ghi âm WAV 1 giây, một ảnh trong ghi chú tay) và một ghi chú khác */
async function seeded() {
  const run = await launchApp(); const { page } = run;
  // Hai file nằm trong kho thật của app (src/data/audio-db.ts, media-db.ts)
  await page.evaluate(async () => {
    const put = (name: string, store: string, opts: IDBObjectStoreParameters | undefined, v: unknown, key?: string) => new Promise<void>((res, rej) => {
      const o = indexedDB.open(name, 1); o.onupgradeneeded = () => o.result.createObjectStore(store, opts); o.onerror = () => rej(o.error);
      o.onsuccess = () => { const tx = o.result.transaction(store, 'readwrite'); if (key) tx.objectStore(store).put(v, key); else tx.objectStore(store).put(v); tx.oncomplete = () => { o.result.close(); res(); }; tx.onerror = () => rej(tx.error); };
    });
    const N = 16000; const v = new DataView(new ArrayBuffer(44 + N * 2)); const str = (at: number, t: string) => [...t].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + N * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, N, true); v.setUint32(28, N * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, N * 2, true);
    for (let i = 0; i < N; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / 8) * 9000), true);
    await put('tawny-audio', 'clips', undefined, new Blob([v.buffer], { type: 'audio/wav' }), 'a-okapi');
    await put('tawny-media', 'items', { keyPath: 'id' }, { id: 'm-okapi', noteId: 'x', mime: 'image/png', size: 1, createdAt: 1, caption: '', blob: new Blob(['x'], { type: 'image/png' }) });
  });
  const s = await editStore(page, st => {
    Object.assign(st.notes[0], { title: TITLE, raw: `${RAW}\n![a](media:m-okapi)`, transcript: [['me', `Luong cua Lan la ${WORD} trieu`, 0]], tsource: 'whisper-local', tags: ['okapi'],
      audio: { id: 'a-okapi', mime: 'audio/wav', size: 32044, duration: 1, createdAt: Date.now() },
      enhanced: { summary: SUM, points: [], decisions: [], actions: [{ text: 'Gui bao gia', owner: 'me', done: false }], questions: [] } });
    st.notes[1].title = KEEP;
  });
  await page.reload(); await page.locator('#view .screen').first().waitFor();
  return { run, id: s.notes[0].id as string, page };
}
async function del(page: Page, id: string) {
  await page.evaluate(i => { location.hash = `#/note/${i}`; }, id);
  await page.locator('[data-action="open-note-menu"]').first().click();
  await page.locator('[role="menu"] [data-action="delete-note"]').click();
  await expect(page.locator('#toast-root')).toContainText('Moved to trash');
}
// Mở ghi chú là thấy biên bản (#351): lần vẽ đầu ghi mã phiên bản cho bản tóm tắt cũ, nội dung không đổi
const strip = (n: any) => { const { deletedAt: _d, versions: _v, vActive: _a, ...x } = n; if (x.enhanced) delete x.enhanced.times; return x; };
/** Bấm phát ở trình phát của ghi chú đang mở: thời gian chạy tới */
async function plays(page: Page) {
  await page.waitForFunction(() => { const a = document.querySelector<HTMLAudioElement>('#note-audio'); return !!a && a.readyState >= 1 && a.duration > 0.5; });
  await page.evaluate(() => { const a = document.querySelector<HTMLAudioElement>('#note-audio')!; a.muted = true; return a.play(); });
  await page.waitForFunction(() => document.querySelector<HTMLAudioElement>('#note-audio')!.currentTime > 0.1);
}

for (const how of ['thoát', 'bị tắt ngang'] as const) test(`xoá, app ${how}, mở lại: nghe được trong thùng rác; Khôi phục thì đủ lời thoại, bản tóm tắt, việc, nghe lại được`, async () => {
  test.setTimeout(120_000);
  const { run, id, page } = await seeded(); const { userData } = run;
  try {
    const was = (await readStore(page)).notes.find((n: any) => n.id === id);
    await del(page, id);
    if (how === 'thoát') await closeApp(run.app, { userData }); else {
      // Cài đặt (onboarded) nằm trong localStorage, Chromium ghi xuống đĩa sau: chờ xong rồi mới tắt ngang, để lần mở sau không vào màn chào
      await expect.poll(() => binOnDisk(page).then(x => x.length)).toBe(1); await page.evaluate(() => (window as any).tawny.flushStorage()); await page.waitForTimeout(1000); await killApp(run.app);
    }
    const b = await relaunchApp(userData);
    expect((await readStore(b.page)).notes.some((n: any) => n.id === id)).toBe(false);
    const bin = await binOnDisk(b.page); expect(bin.map(strip)).toEqual([strip(was)]); expect(bin[0].deletedAt).toBeGreaterThan(Date.now() - 600_000);
    await b.page.evaluate(i => { location.hash = `#/trash/${i}`; }, id); await plays(b.page);
    await b.page.locator('[data-action="trash-restore"]').click(); await expect(b.page.locator('#note-title-input')).toHaveValue(TITLE); await plays(b.page);
    await expect(b.page.locator('#transcript-list')).toContainText(WORD);
    await closeApp(b.app, { userData });
    const c = await relaunchApp(userData); const s = await readStore(c.page);
    expect(strip(s.notes.find((n: any) => n.id === id))).toEqual(strip(was)); expect(await binOnDisk(c.page)).toEqual([]);
    await closeApp(c.app, { userData });
  } finally { removeTempDir(userData); }
});

test('đồng hồ thêm 31 ngày: lần mở sau ghi chú, ghi âm, ảnh mất; không file nào dưới userData còn chữ của ghi chú', async () => {
  test.setTimeout(120_000);
  const { run, id, page } = await seeded(); const { userData } = run;
  try {
    await del(page, id); await closeApp(run.app, { userData });

    // 29 ngày: còn đủ. Đối chứng cho cách quét: chữ đang nằm trên đĩa
    const age = async (days: number) => { const a = await relaunchApp(userData); await a.page.evaluate(ms => { const nb = (window as any).tawny.notes; const r = nb.load(); const n = r.trash[0]; const { transcript, ...meta } = n; nb.writeSync({ put: [], del: [], order: r.notes.map((x: any) => x.id), trash: { put: [{ id: n.id, meta: { ...meta, date: '2026-01-05', deletedAt: Date.now() - ms }, transcript: JSON.parse(transcript) }], del: [] } }); }, days * DAY); await killApp(a.app); };
    await age(29); expect(new Set(scan(userData, ALL).map(h => h.split(': ')[1])).size).toBe(ALL.length);
    const b = await relaunchApp(userData); expect(await binOnDisk(b.page)).toHaveLength(1); expect(await keys(b.page, 'tawny-audio')).toHaveLength(1); expect(await keys(b.page, 'tawny-media')).toEqual(['m-okapi']); await closeApp(b.app, { userData });

    await age(31);
    const c = await relaunchApp(userData);
    await expect.poll(() => binOnDisk(c.page)).toEqual([]); await expect.poll(() => keys(c.page, 'tawny-audio')).toEqual([]); await expect.poll(() => keys(c.page, 'tawny-media')).toEqual([]);
    expect((await readStore(c.page)).notes.map((n: any) => n.title)).toContain(KEEP);
    await closeApp(c.app, { userData });
    expect(scan(userData, ALL)).toEqual([]); expect(scan(userData, [KEEP]).length).toBeGreaterThan(0);
  } finally { removeTempDir(userData); }
});
