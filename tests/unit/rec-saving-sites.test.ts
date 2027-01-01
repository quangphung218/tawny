// @vitest-environment node
import { expect, it } from 'vitest';

/* Dừng ghi xong, bản ghi còn được lưu tới 6 giây: rec.active đã tắt mà ghi chú chưa có n.audio. Chỗ nào hỏi "có phải ghi chú đang ghi không" để
   chặn một việc thì phải hỏi thêm recSaving (data/unsaved.ts). Test này quét mọi chỗ so rec.noteId trong src/: cùng dòng có recSaving, hoặc nằm trong
   danh sách dưới đây kèm lý do. Thêm chỗ mới: gọi recSaving, hay ghi một đoạn của dòng đó vào đúng nhóm. */
const OK: [why: string, sites: string[]][] = [
  ['chỉ có nghĩa khi đang thu: màn ghi, đồng hồ, ảnh chụp, đoạn quay, dịch trực tiếp', [
    'media/auto-shot.ts: const recordingNote =', 'media/view.ts: const at = Math.max(0', 'media/view.ts: const n = noteById(noteId); if (!n || !rec.active', 'media/view.ts: noteId) return;', 'media/view.ts: { stopTracks(); return; }',
    "data/query.ts: return 'live';", "screens/home-day.ts: 'live' : n.enhanced", 'screens/transcript-tr.ts: const recordingNow =', 'screens/editor.ts: if (stageOn() &&', 'screens/editor.ts: marks marks-inline', "screens/editor.ts: n.id) return '';",
    'recording/live-stage.ts: const r = route(); return !!rec.active', 'recording/live-stage.ts: function rowTr(', 'recording/live-stage.ts: function rowName(', "recording/live-stage.ts: if (!rec.active || rec.noteId !== n.id) return '';*2", 'recording/capture.ts: const recHasTracks =',
    'shell/index.ts: const onRecNote =', 'shell/index.ts: const onNote =',
  ]],
  ['cửa sổ nổi và phát hiện cuộc họp của lần ghi đang chạy; sau khi dừng, companion.ts đi theo media.stopping', [
    'detect/companion.ts: comp.hidden === rec.noteId && rec.micGone', 'detect/companion.ts: const mine = comp.app.id', 'detect/companion.ts: hidden: rec.active &&', 'detect/index.ts: const kept = !det.end', 'detect/index.ts: back.has(a)', 'detect/index.ts: if (kept &&', 'detect/index.ts: askNext(n,',
    'detect/index.ts: if (det.run?.id ===', 'detect/index.ts: const name = (comp.app.id', 'detect/index.ts: det.next.from !== rec.noteId',
  ]],
  ['đang ghi một ghi chú khác', ['screens/editor.ts: const otherRec = rec.active && rec.noteId !== n.id;*3']],
  ['hàm được gọi tự chặn khi đang lưu: recStart, enhance', ["events/keys.ts: t('events.enhance.stopFirst')", "events/keys.ts: recStop('user'); else recStart(id)", 'screens/editor.ts: const isRec =']],
  ['cần n.audio: đang lưu thì chưa có', ['screens/editor.ts: !langDiffers(n)', 'screens/editor.ts: data-part="audio"', 'screens/editor.ts: const can = !!n.audio', 'transcript/wait.ts: !n.whisperQueue || !n.audio', 'transcript/wait.ts: if (!n.audio ||', "transcript/whisper.ts: t('transcript.whisper.stopFirst')"]],
  ['vẽ lại thanh công cụ và dòng nguồn: lúc đang lưu cũng phải vẽ', ["screens/editor.ts: $('.note-crumb > .toolbar')", 'screens/editor.ts: if (!n.transcript.length && !(rec.active']],
  ['chỉ hiện với ghi chú trong thùng rác: ghi chú có lời thoại luôn là cuộc họp (isMeeting)', ['screens/editor.ts: const noAudio =']],
  ['xoá lúc đang lưu: ghi chú vào thùng rác, bản ghi lưu vào đó và hoàn tác được', ['events/trash.ts: const recording =']],
];
const SITE = /rec\.noteId\s*[!=]==|[!=]==\s*rec\.noteId/;
const sources = import.meta.glob('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const lines = Object.entries(sources).flatMap(([f, text]) => text.split('\n').filter(l => SITE.test(l)).map(l => ({ file: f.replace('../../src/', ''), text: l.trim() })));
const sites = OK.flatMap(([, list]) => list).map(s => { const [, file, text, count] = /^(\S+): ([\s\S]*?)(?:\*(\d+))?$/.exec(s)!; return { name: s, file, text: text!, count: Number(count || 1) }; });
const open = lines.filter(l => !/\brecSaving\(/.test(l.text));

it('mọi chỗ so rec.noteId hỏi cả recSaving, hoặc có lý do không cần', () => {
  expect(lines.length).toBeGreaterThan(40);
  expect(open.filter(l => !sites.some(s => s.file === l.file && l.text.includes(s.text))).map(l => `${l.file}: ${l.text.slice(0, 160)}`)).toEqual([]);
});
it('danh sách không có mục thừa, và một mục không che chỗ mới viết giống nó', () => {
  expect(sites.map(s => `${s.name} → ${open.filter(l => l.file === s.file && l.text.includes(s.text)).length}`)).toEqual(sites.map(s => `${s.name} → ${s.count}`));
});
