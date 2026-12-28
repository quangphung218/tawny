// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSend, HOOK, PAGE, SOURCE, TOKEN } from '../fake-send';

vi.mock('electron', () => ({ app: { isPackaged: false }, ipcMain: { handle: vi.fn() }, net: { fetch: vi.fn(() => { throw new Error('không được gọi mạng thật'); }) } }));
const { createSender } = await import('../../electron/send');
const { sendNotion, notionBlocks, keep, notionUrl, parseLink } = await import('../../electron/send-notion');
const { slackMessages, webhookUrl } = await import('../../electron/send-slack');
const { parseSendDoc, pieces } = await import('../../electron/send-doc');
type Doc = import('../../electron/send-doc').SendDoc; type Link = import('../../electron/send-notion').NotionLink;

const FAST = { baseMs: 1, capMs: 2000, totalMs: 2000, gapMs: 1, timeoutMs: 2000 };
const target = { id: PAGE, type: 'page' as const, title: 'Team notes' };
const task = (text: string, owner = 'Lan', done = false, due = '24/12') => ({ text, owner, done, due });
const doc = (o: Partial<Doc> = {}): Doc => ({ title: 'Họp tuần', meta: ['Thứ Hai, 28/12/2026', 'Lan, Minh'], people: ['Lan', 'Minh'], when: { start: '2026-12-28T09:00:00', zone: 'Asia/Ho_Chi_Minh' }, sections: [
  { kind: 'text', title: 'Tóm tắt', items: ['Chốt giá.'] }, { kind: 'bullets', title: 'Đã chốt', items: ['Giá 10tr', 'Ký tháng 1'] }, { kind: 'tasks', title: 'Ai làm gì', tasks: [task('Gửi báo giá'), task('Đặt phòng', 'Chưa giao', true, '')] }], ...o });

let fake: FakeSend; let link: Link | null;
beforeEach(() => { fake = new FakeSend(); link = null; });
const push = (d: Doc, o: { link?: Link | null; target?: any } = {}) => sendNotion(TOKEN, { target: o.target ?? target, doc: d, link: o.link === undefined ? link : o.link, onLink: async l => { link = structuredClone(l); return true; } }, fake.fetch as any, FAST);
const body = ['Thứ Hai, 28/12/2026', 'Lan, Minh', 'Tóm tắt', 'Chốt giá.', 'Đã chốt', 'Giá 10tr', 'Ký tháng 1', 'Ai làm gì', 'Gửi báo giá · Lan · 24/12', 'Đặt phòng · Chưa giao'];
const many = (n: number) => doc({ sections: [{ kind: 'bullets', title: 'Chi tiết', items: Array.from({ length: n }, (_, i) => `Ý ${i}`) }] });

describe('Notion: tạo trang', () => {
  it('đủ các mục, việc là to-do kèm người làm, link lưu id trang và id từng khối', async () => {
    expect(await push(doc())).toMatchObject({ ok: true, updated: false, kept: 0 });
    expect(fake.made).toHaveLength(1); expect(fake.lines()).toEqual(body);
    const todos = fake.made[0].kids.map(k => fake.blocks.get(k)!).filter(b => b.type === 'to_do'); expect(todos.map(b => b.body.checked)).toEqual([false, true]);
    expect(link).toMatchObject({ page: fake.made[0].id, title: 'Họp tuần' }); expect(link!.blocks.map(b => b.id)).toEqual(fake.made[0].kids); expect(link!.pending).toBeUndefined();
  });
  it('database: ngày họp vào cột Date, không vào cột Due; người dự vào Attendees', async () => {
    expect((await push(doc({ people: ['Lan', 'Vega, Carlos'] }), { target: { id: SOURCE, type: 'data_source', title: 'Meetings' } })).ok).toBe(true);
    const { props } = fake.made[0]; expect(Object.keys(props).sort()).toEqual(['Attendees', 'Date', 'Name']);
    expect(props.Date.date).toEqual({ start: '2026-12-28T09:00:00', time_zone: 'Asia/Ho_Chi_Minh' }); expect(props.Attendees.multi_select).toEqual([{ name: 'Lan' }, { name: 'Vega Carlos' }]);
  });
  it('trang dài chia lô 100 khối, đúng thứ tự', async () => {
    expect((await push(many(250))).ok).toBe(true);
    const sizes = fake.log.filter(r => r.method === 'PATCH').map(r => r.body.children.length); expect(sizes).toEqual([100, 100, 53]); expect(fake.lines().slice(3)).toEqual(Array.from({ length: 250 }, (_, i) => `Ý ${i}`));
  });
  it('chữ dài hơn 2000 ký tự và lời thoại hai giờ vẫn trong giới hạn, không mất chữ', async () => {
    const long = '🙂đ '.repeat(3000); const lines = Array.from({ length: 1500 }, (_, i) => ({ time: '00:01', who: 'Lan', text: `câu ${i}` }));
    expect((await push(doc({ sections: [{ kind: 'text', title: 'T', items: [long] }, { kind: 'lines', title: 'Lời thoại', lines }] }))).ok).toBe(true);
    const all = fake.lines().join('\n'); expect(all).toContain(long); for (const i of [0, 777, 1499]) expect(all).toContain(`[00:01] Lan: câu ${i}`);
  });
});

describe('Notion: gửi lại', () => {
  it('nội dung không đổi: cùng trang, không ghi gì thêm', async () => {
    await push(doc()); fake.log = [];
    expect(await push(doc())).toMatchObject({ ok: true, updated: true }); expect(fake.made).toHaveLength(1); expect(fake.lines()).toEqual(body); expect(fake.log.every(r => r.method === 'GET')).toBe(true);
  });
  it('giữ chữ người dùng viết thêm ở đầu, giữa và cuối trang; chỉ thay phần của Tawny', async () => {
    await push(doc()); const p = fake.made[0]; fake.write(p, 0, 'đầu của tôi'); fake.write(p, 6, 'giữa của tôi'); fake.write(p, p.kids.length, 'cuối của tôi');
    await push(doc({ sections: [{ kind: 'text', title: 'Tóm tắt', items: ['Chốt giá mới.'] }, { kind: 'bullets', title: 'Đã chốt', items: ['Giá 12tr', 'Ký tháng 1'] }] }));
    expect(fake.lines()).toEqual(['đầu của tôi', 'Thứ Hai, 28/12/2026', 'Lan, Minh', 'Tóm tắt', 'Chốt giá mới.', 'Đã chốt', 'Giá 12tr', 'giữa của tôi', 'Ký tháng 1', 'cuối của tôi']);
  });
  it('khối người dùng đã sửa chữ hay thêm khối con: không bị xoá, báo số đoạn giữ lại', async () => {
    await push(doc()); const p = fake.made[0]; fake.edit(p.kids[5], 'Giá 10tr (đã gồm VAT)'); fake.blocks.get(p.kids[6])!.kids.push('x');
    expect(await push(doc({ sections: [{ kind: 'text', title: 'Tóm tắt', items: ['Mới.'] }] }))).toMatchObject({ ok: true, kept: 2 });
    expect(fake.lines()).toEqual(expect.arrayContaining(['Giá 10tr (đã gồm VAT)', 'Ký tháng 1', 'Mới.'])); expect(fake.lines()).not.toContain('Gửi báo giá · Lan · 24/12');
  });
  it('dấu tick của người dùng còn nguyên; việc xong trong Tawny thì được tick', async () => {
    await push(doc()); const p = fake.made[0]; const [a] = p.kids.filter(k => fake.blocks.get(k)!.type === 'to_do'); fake.blocks.get(a)!.body.checked = true;
    await push(doc()); expect(fake.blocks.get(a)!.body.checked).toBe(true); fake.blocks.get(a)!.body.checked = false;
    const d = doc(); (d.sections[2] as any).tasks[0].done = true; await push(d); expect(fake.blocks.get(a)!.body.checked).toBe(true); expect(fake.lines()).toEqual(body);
  });
  it('đổi tên cuộc họp thì đổi tên trang, trừ khi người dùng đã đặt tên khác', async () => {
    await push(doc()); await push(doc({ title: 'Họp quý' })); expect(fake.made[0].title).toBe('Họp quý');
    fake.made[0].title = 'Tên của tôi'; await push(doc({ title: 'Họp năm' })); expect(fake.made[0].title).toBe('Tên của tôi');
  });
  it('trang bị xoá hay hết chia sẻ: báo page, không tự tạo trang khác', async () => {
    await push(doc()); fake.made[0].trash = true; expect(await push(doc())).toMatchObject({ ok: false, kind: 'page' });
    fake.pages.delete(link!.page); expect(await push(doc())).toMatchObject({ ok: false, kind: 'page', status: 404 }); expect(fake.log.filter(r => r.method === 'POST' && r.path === '/v1/pages')).toHaveLength(1);
  });
});

describe('Notion: lỗi giữa chừng', () => {
  it.each([['từ chối', { status: 500 }, 'server'], ['đã ghi nhưng mất phản hồi', { lost: true }, 'unsure']] as const)('lô thứ hai %s: báo đúng, gửi lại không trùng trang hay khối', async (_n, fault, kind) => {
    fake.faults.push({ method: 'PATCH', path: /children/, skip: 1, ...fault });
    expect(await push(many(250))).toMatchObject({ ok: false, kind, partial: true });
    expect(await push(many(250))).toMatchObject({ ok: true, updated: true }); expect(fake.made).toHaveLength(1); expect(fake.lines().slice(3)).toEqual(Array.from({ length: 250 }, (_, i) => `Ý ${i}`));
  });
  it.each([['trang', target], ['database', { id: SOURCE, type: 'data_source' as const, title: 'Meetings' }]])('mất phản hồi lúc tạo trong %s: lần sau dùng lại trang rỗng đó', async (_n, to) => {
    fake.faults.push({ method: 'POST', path: /pages$/, lost: true });
    expect(await push(doc(), { target: to })).toMatchObject({ ok: false, kind: 'unsure' }); expect(link!.page).toBe(''); expect(fake.made).toHaveLength(1);
    expect(await push(doc(), { target: to })).toMatchObject({ ok: true }); expect(fake.made).toHaveLength(1); expect(fake.lines()).toEqual(body);
  });
  it('trang cùng tên mà người dùng đã viết vào thì không lấy làm trang của biên bản', async () => {
    fake.faults.push({ method: 'POST', path: /pages$/, lost: true }); await push(doc()); const theirs = fake.made[0]; fake.write(theirs, 0, 'trang của tôi');
    expect(await push(doc())).toMatchObject({ ok: true }); expect(fake.made).toHaveLength(2); expect(fake.lines(theirs)).toEqual(['trang của tôi']); expect(fake.lines(fake.made[1])).toEqual(body);
  });
  it('lô mất phản hồi: đoạn người dùng tự gõ giống hệt không bị coi là của Tawny', async () => {
    fake.faults.push({ method: 'PATCH', path: /children/, status: 500 }); await push(doc()); const mine = fake.write(fake.made[0], 0, 'Chốt giá.');
    expect((await push(doc())).ok).toBe(true); expect(link!.blocks.map(b => b.id)).not.toContain(mine); await push(doc({ sections: [] })); expect(fake.lines()).toEqual(['Chốt giá.', ...body.slice(0, 2)]);
  });
  it('chưa có mạng lúc tạo: không để lại link', async () => { fake.faults.push({ method: 'POST', down: true }); expect(await push(doc())).toMatchObject({ ok: false, kind: 'net' }); expect(link).toBeNull(); });
  it.each([[401, 'auth'], [403, 'forbidden'], [404, 'target'], [429, 'rate']])('HTTP %i → %s', async (status, kind) => {
    fake.faults.push({ status, times: 99, headers: { 'Retry-After': '60' } }); expect(await push(doc())).toMatchObject({ ok: false, kind, status }); expect(fake.made).toHaveLength(0);
  });
  it('429 có Retry-After ngắn: chờ rồi gửi tiếp', async () => { fake.faults.push({ status: 429, headers: { 'Retry-After': '1' } }); const at = Date.now(); expect((await push(doc())).ok).toBe(true); expect(Date.now() - at).toBeGreaterThan(900); expect(fake.lines()).toEqual(body); });
  it('link chưa ghi được xuống đĩa thì dừng: chưa tạo trang; trang đã tạo thì còn rỗng để lần sau dùng lại', async () => {
    const run = (ok: number) => { let n = 0; return sendNotion(TOKEN, { target, doc: doc(), link, onLink: async l => { if (n++ >= ok) return false; link = structuredClone(l); return true; } }, fake.fetch as any, FAST); };
    expect(await run(0)).toEqual({ ok: false, kind: 'unsaved' }); expect(fake.made).toHaveLength(0);
    expect(await run(1)).toEqual({ ok: false, kind: 'unsaved' }); expect(fake.made).toHaveLength(1); expect(fake.lines()).toEqual([]);
    expect((await push(doc())).ok).toBe(true); expect(fake.made).toHaveLength(1); expect(fake.lines()).toEqual(body);
  });
  it('họp hai giờ (2.400 câu): gửi lại khi đổi một việc chỉ cần vài yêu cầu, việc đã tick có đúng một dòng', async () => {
    const lines = Array.from({ length: 2400 }, (_, i) => ({ time: '00:01', who: 'Lan', text: `Câu số ${i} của cuộc họp dài hai giờ` })); const d = doc(); d.sections.push({ kind: 'lines', title: 'Lời thoại', lines });
    await push(d); const first = fake.log.length; const [a] = fake.made[0].kids.filter(k => fake.blocks.get(k)!.type === 'to_do'); fake.blocks.get(a)!.body.checked = true;
    (d.sections[2] as any).tasks[1].text = 'Đặt phòng lớn'; fake.log = []; await push(d); await push(d);
    expect(first).toBeLessThan(10); expect(fake.log.filter(r => r.method !== 'GET')).toHaveLength(2); expect(fake.lines().filter(x => x.startsWith('Gửi báo giá'))).toHaveLength(1); expect(fake.blocks.get(a)!.body.checked).toBe(true);
  });
  it('ghi khối mới trước, xoá khối cũ sau', async () => {
    await push(doc()); fake.faults.push({ method: 'PATCH', path: /children/, status: 500 }); const d = doc({ sections: [{ kind: 'text', title: 'Khác', items: ['Khác'] }] });
    expect((await push(d)).ok).toBe(false); expect(fake.lines()).toEqual(body);
  });
});

describe('Slack', () => {
  it('chỉ nhận https://hooks.slack.com/services/…', () => {
    expect(webhookUrl(` ${HOOK} `)).toBe(HOOK);
    for (const x of ['http://hooks.slack.com/services/a/b/c', 'https://hooks.slack.com.evil.com/services/a', 'https://evil.com/services/a', 'https://a@hooks.slack.com/services/a', 'https://hooks.slack.com:8443/services/a', 'https://hooks.slack.com/', 'x', null]) expect(webhookUrl(x)).toBe('');
  });
  it('đủ các mục, có người làm; & < > được escape nên không nhắc tên cả kênh', () => {
    const [m] = slackMessages(doc({ sections: [...doc().sections, { kind: 'text', title: 'Ghi chú', items: ['<!channel> A & B'] }] })); const s = JSON.stringify(m);
    for (const x of ['Họp tuần', 'Lan, Minh', 'Chốt giá.', '• Giá 10tr', '☐ Gửi báo giá · *Lan* · 24/12', '☑ Đặt phòng', '&lt;!channel&gt; A &amp; B']) expect(s).toContain(x); expect(s).not.toContain('<!channel>');
  });
  it('lời thoại dài thành nhiều tin trong giới hạn, không mất câu nào', async () => {
    const lines = Array.from({ length: 1200 }, (_, i) => ({ time: '00:01', who: 'Lan', text: `câu ${i} & ${'x'.repeat(40)}` })); const list = slackMessages(doc({ sections: [{ kind: 'lines', title: 'Lời thoại', lines }] })); expect(list.length).toBeGreaterThan(3);
    for (const m of list) expect(fake.handle({ method: 'POST', host: 'hooks.slack.com', path: '/', body: m, auth: '' }).status).toBe(200);
    const all = JSON.stringify(list); for (let i = 0; i < 1200; i++) expect(all).toContain(`câu ${i} &amp;`);
  });
});

/** Kho bí mật giả: giữ chữ thường để test soi được */
function sender(f: any = fake.fetch, available = true) {
  const kept: Record<string, string> = {};
  const s = createSender({ fetch: f, call: FAST, secrets: { available: () => available, ids: () => Object.keys(kept), read: id => ({ key: kept[id] === 'hỏng' ? '' : kept[id] || '', unreadable: kept[id] === 'hỏng' }), save: (id, v) => { kept[id] = v; }, drop: id => { delete kept[id]; } } });
  return { s, kept };
}
describe('IPC: nối, gửi thử, gửi, ngắt', () => {
  const job = (id: string, o = {}) => ({ id, note: 'n1', doc: doc(), confirm: true, ...o }); const quiet = async () => true;
  it('Slack: nối không gọi mạng, gửi thử, gửi, ngắt thì mất bí mật', async () => {
    const { s, kept } = sender(); const r = s.addSlack(HOOK, ' #chung ') as any; expect(r.ok).toBe(true); expect(fake.log).toHaveLength(0);
    expect(s.addSlack(HOOK, 'x')).toEqual({ ok: false, kind: 'duplicate' }); expect(s.addSlack('https://evil.com/services/a', 'x')).toEqual({ ok: false, kind: 'invalid' });
    expect(await s.test(r.id, doc({ title: 'thử' }))).toEqual({ ok: true }); expect(await s.send(job(r.id), quiet)).toMatchObject({ ok: true }); expect(fake.slack).toHaveLength(2);
    expect(s.remove(r.id)).toBe(true); expect(kept).toEqual({}); expect(await s.send(job(r.id), quiet)).toMatchObject({ ok: false, kind: 'nokey' });
  });
  it('lần đầu tới một nơi: chưa xác nhận thì không gửi', async () => {
    const { s } = sender(); const { id } = s.addSlack(HOOK, 'a') as any;
    expect(await s.send(job(id, { confirm: false }), quiet)).toEqual({ ok: false, kind: 'confirm' }); expect(fake.log).toHaveLength(0);
    await s.send(job(id), quiet); expect(s.state().places[0].confirmed).toBe(true); expect((await s.send(job(id, { confirm: false }), quiet) as any).ok).toBe(true);
  });
  it('Notion: token sai không được lưu; nối, chọn nơi, gửi thử dọn trang thử, đổi nơi thì hỏi lại', async () => {
    const { s, kept } = sender(); expect(await s.connectNotion('ntn_wrong-token')).toMatchObject({ ok: false, kind: 'auth' }); expect(kept).toEqual({});
    expect(await s.connectNotion(TOKEN)).toEqual({ ok: true }); expect(await s.test('send:notion', doc())).toMatchObject({ kind: 'notarget' });
    const r = await s.searchNotion('') as any; expect(r.found.map((x: any) => [x.type, x.title])).toEqual([['page', 'Team notes'], ['data_source', 'Meetings']]); s.setTarget(r.found[0]);
    expect(await s.test('send:notion', doc())).toEqual({ ok: true }); expect(fake.made).toHaveLength(0);
    await s.send(job('send:notion'), quiet); expect(s.state().places[0]).toMatchObject({ confirmed: true, name: 'Acme' }); s.setTarget(r.found[1]); expect(s.state().places[0].confirmed).toBe(false);
  });
  it('ngắt một nơi khi đang gửi tới đó: lần gửi dừng, bí mật mất', async () => {
    let asked = 0; const { s, kept } = sender((_u: any, i: any) => new Promise((_, no) => { asked++; i.signal.addEventListener('abort', () => no(new Error('aborted'))); })); const { id } = s.addSlack(HOOK, 'a') as any;
    const going = s.send(job(id), quiet); await vi.waitFor(() => { expect(asked).toBe(1); }); expect(s.remove(id)).toBe(true); expect(await Promise.race([going, new Promise(r => { setTimeout(r, 500, 'vẫn đang gửi'); })])).toMatchObject({ kind: 'stopped' }); expect(kept).toEqual({});
  });
  it('mọi yêu cầu: không theo chuyển hướng, không cookie, không bộ nhớ đệm', async () => {
    const seen: any[] = []; const { s } = sender((u: any, i: any) => { seen.push(i); return fake.fetch(u, i); }); const { id } = s.addSlack(HOOK, 'a') as any; await s.connectNotion(TOKEN); s.setTarget(target); await s.send(job(id), quiet); await s.send(job('send:notion'), quiet);
    expect(seen.length).toBeGreaterThan(3); for (const i of seen) expect(i).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' });
  });
  it('Xoá toàn bộ khi Notion chưa trả lời lần nối: bí mật không được ghi lại', async () => {
    let open: () => void = () => {}; const gate = new Promise<void>(r => { open = r; }); const { s, kept } = sender(async (u: any, i: any) => { await gate; return fake.fetch(u, i); });
    const going = s.connectNotion(TOKEN); s.reset(); open(); expect(await going).toMatchObject({ kind: 'stopped' }); expect(kept).toEqual({});
  });
  it('không mã hoá được thì không nối; bí mật hỏng thì báo unreadable', async () => {
    expect(sender(fake.fetch, false).s.addSlack(HOOK, 'a')).toEqual({ ok: false, kind: 'nostore' }); expect(await sender(fake.fetch, false).s.connectNotion(TOKEN)).toEqual({ ok: false, kind: 'nostore' }); expect(fake.log).toHaveLength(0);
    const { s, kept } = sender(); kept['send:notion'] = 'hỏng'; kept.openai = 'sk'; expect(s.state().places).toEqual([{ id: 'send:notion', kind: 'notion', name: '', confirmed: false, unreadable: true }]);
  });
  it('Slack dừng ở tin 2: báo đã nhận 1, gửi lại chỉ gửi phần còn thiếu; nội dung khác thì gửi từ đầu', async () => {
    const { s } = sender(); const { id } = s.addSlack(HOOK, 'a') as any; const long = doc({ sections: [{ kind: 'lines', title: 'L', lines: Array.from({ length: 600 }, (_, i) => ({ time: '0', who: 'A', text: `câu ${i} ${'x'.repeat(40)}` })) }] }); const total = slackMessages(long).length;
    fake.faults.push({ status: 500, skip: 1 }); expect(await s.send(job(id, { doc: long }), quiet)).toMatchObject({ ok: false, kind: 'server', done: 1, total, partial: true });
    expect((await s.send(job(id, { doc: long }), quiet) as any).ok).toBe(true); expect(fake.slack).toHaveLength(total);
    fake.slack = []; fake.faults = [{ status: 500, skip: 1 }]; await s.send(job(id, { doc: long }), quiet); fake.slack = []; const other = { ...long, title: 'Họp khác' };
    expect((await s.send(job(id, { doc: other }), quiet) as any).ok).toBe(true); expect(fake.slack).toHaveLength(slackMessages(other).length); expect(JSON.stringify(fake.slack[0])).toContain('Họp khác');
  });
  it('bấm hai lần: chỉ một lần gửi chạy; ngắt giữa chừng thì dừng', async () => {
    let open: () => void = () => {}; const gate = new Promise<void>(r => { open = r; });
    const { s } = sender(async (u: any, i: any) => { await Promise.race([gate, new Promise((_, no) => { i.signal.addEventListener('abort', () => no(new Error('aborted'))); })]); return fake.fetch(u, i); });
    const { id } = s.addSlack(HOOK, 'a') as any; const first = s.send(job(id), quiet); expect(await s.send(job(id), quiet)).toMatchObject({ kind: 'running' }); open(); expect((await first as any).ok).toBe(true); expect(fake.slack).toHaveLength(1);
    const never = sender((_u: any, i: any) => new Promise((_, no) => { i.signal.addEventListener('abort', () => no(new Error('aborted'))); })); const b = (never.s.addSlack(HOOK, 'a') as any).id; const going = never.s.send(job(b), quiet); never.s.reset(); expect(await going).toMatchObject({ kind: 'stopped' }); expect(never.kept).toEqual({});
  });
  it('kết quả, link và trạng thái không bao giờ chứa webhook hay token, ở mọi loại lỗi', async () => {
    const logs = (['log', 'warn', 'error', 'info', 'debug'] as const).map(k => vi.spyOn(console, k)); const { s } = sender(); const { id } = s.addSlack(HOOK, 'a') as any; await s.connectNotion(TOKEN); s.setTarget(target); const seen: unknown[] = [];
    for (const f of [{ status: 401 }, { status: 403 }, { status: 404 }, { status: 429, headers: { 'Retry-After': '99' } }, { status: 500 }, { status: 400 }, { down: true }, { lost: true }]) for (const p of [id, 'send:notion']) { fake.faults = [{ ...f, times: 99 }]; seen.push(await s.send(job(p), async (...a) => { seen.push(a); return true; }), await s.test(p, doc()), await s.searchNotion(''), s.state()); }
    const out = JSON.stringify([seen, logs.map(l => l.mock.calls)]); expect(out).not.toContain('fakefakefake'); expect(out).not.toContain(TOKEN); expect(out).not.toContain('hooks.slack.com'); expect(out).not.toContain('echo'); logs.forEach(l => l.mockRestore());
  });
});

describe('hàm nhỏ', () => {
  it('pieces: ghép lại đúng chữ gốc, không cắt giữa cặp surrogate', () => { const s = 'a🙂 b'.repeat(500); const p = pieces(s, 99); expect(p.join('')).toBe(s); expect(p.every(x => x.length <= 99 && x.isWellFormed())).toBe(true); });
  it('keep: dãy chung dài nhất', () => { expect(keep(['a', 'b', 'c'], ['x', 'b', 'c', 'a'])).toEqual([[1, 1], [2, 2]]); });
  it('link và dữ liệu sai dạng bị từ chối', () => {
    expect(notionUrl('https://www.notion.so/x')).toBe('https://www.notion.so/x'); for (const x of ['javascript:alert(1)', 'http://notion.so/x', 'https://notion.so.evil.com']) expect(notionUrl(x)).toBe('');
    expect(parseLink({ page: '../users', url: '', title: '', target, blocks: [] })).toBeNull(); expect(parseSendDoc({ ...doc(), sections: [{ kind: 'text', title: 1 }] })).toBeNull(); expect(parseSendDoc(doc())).toEqual(doc());
  });
  it('khối rỗng không được tạo', () => { expect(notionBlocks(parseSendDoc(doc({ meta: [' '], sections: [{ kind: 'text', title: 'T', items: ['', 'a'] }] }))!)).toHaveLength(2); });
});
