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

/* Mỗi trường ghi lúc tạo trang × gửi lại: đổi nội dung, ẩn tên, người dùng đã sửa trên Notion */
describe('Notion: gửi lại, từng trường', () => {
  const db = { id: SOURCE, type: 'data_source' as const, title: 'Meetings' }; const first = () => doc({ title: 'Họp với Lan', sections: [{ kind: 'text', title: 'Tóm tắt', items: ['Lan chốt giá.'] }, { kind: 'tasks', title: 'Ai làm gì', tasks: [task('Gửi báo giá')] }] });
  const changed = () => doc({ title: 'Họp quý với Lan', people: ['Lan', 'Hoa'], when: { start: '2026-12-29T10:00:00', zone: 'Asia/Ho_Chi_Minh' }, sections: [{ kind: 'text', title: 'Tóm tắt', items: ['Lan chốt giá mới.'] }, { kind: 'tasks', title: 'Ai làm gì', tasks: [task('Gửi báo giá', 'Lan', false, '25/12')] }] });
  const hidden = () => doc({ title: 'Họp với Người 1', meta: ['Thứ Hai, 28/12/2026', 'Người 1, Người 2'], people: ['Người 1', 'Người 2'], sections: [{ kind: 'text', title: 'Tóm tắt', items: ['Người 1 chốt giá.'] }, { kind: 'tasks', title: 'Ai làm gì', tasks: [task('Gửi báo giá', 'Người 1')] }] });
  const page = () => fake.made[0]; const day = () => page().props.Date?.date?.start; const people = () => page().props.Attendees.multi_select.map((x: any) => x.name); const todo = () => { const b = fake.find('Gửi báo giá')!; return [fake.text(b.id), b.body.checked]; };
  const tick = () => { fake.touch(fake.find('Gửi báo giá')!.id, { checked: true }); };
  it.each<[string, () => void, () => unknown, unknown, unknown, unknown, number]>([
    // trường, người dùng sửa, đọc, sau khi đổi nội dung, sau khi ẩn tên, người dùng đã sửa rồi gửi bản ẩn tên, số phần giữ lại
    ['tiêu đề', () => { page().title = 'Tên của tôi'; }, () => page().title, 'Họp quý với Lan', 'Họp với Người 1', 'Tên của tôi', 1],
    ['cột ngày', () => { page().props.Date = { date: { start: '2027-01-01' } }; }, day, '2026-12-29T10:00:00', '2026-12-28T09:00:00', '2027-01-01', 0],
    ['cột người dự', () => { page().props.Attendees.multi_select.push({ name: 'Khách' }); }, people, ['Lan', 'Hoa'], ['Người 1', 'Người 2'], ['Lan', 'Minh', 'Khách'], 1],
    ['thân', () => { fake.edit(fake.find('Lan chốt giá')!.id, 'Lan chốt giá miệng.'); }, () => fake.lines().filter(x => x.includes('chốt')), ['Lan chốt giá mới.'], ['Người 1 chốt giá.'], ['Người 1 chốt giá.', 'Lan chốt giá miệng.'], 1],
    ['việc và dấu tick', tick, todo, ['Gửi báo giá · Lan · 25/12', false], ['Gửi báo giá · Người 1 · 24/12', false], ['Gửi báo giá · Người 1 · 24/12', true], 0],
  ])('%s', async (_n, edit, read, afterChange, afterHide, afterEdit, kept) => {
    const start = async () => { fake = new FakeSend(); link = null; expect(await push(first(), { target: db })).toMatchObject({ ok: true }); };
    await start(); expect(await push(changed())).toMatchObject({ ok: true, updated: true, kept: 0 }); expect(read()).toEqual(afterChange);
    await start(); expect(await push(hidden())).toMatchObject({ ok: true, kept: 0 }); expect(read()).toEqual(afterHide);
    expect(JSON.stringify([page(), fake.lines()])).not.toMatch(/Lan|\bMinh/); // ẩn tên: không trường nào còn tên thật
    await start(); edit(); expect(await push(hidden())).toMatchObject({ ok: true, kept }); expect(read()).toEqual(afterEdit);
  });
  it('cột ngày người dùng đã sửa, ngày họp đổi trong Tawny: giữ và báo; gửi lại không đổi gì thì không ghi', async () => {
    await push(first(), { target: db }); page().props.Date = { date: { start: '2027-01-01' } }; expect(await push(changed())).toMatchObject({ ok: true, kept: 1 }); expect(day()).toBe('2027-01-01');
    fake.log = []; await push(changed()); expect(fake.log.filter(r => r.method !== 'GET')).toEqual([]);
  });
  it('người dùng đổi tên cột: vẫn ẩn tên đúng cột đó; cột người dùng tự thêm và đã điền thì không đụng', async () => {
    await push(first(), { target: db }); const { Attendees, ...rest } = fake.schema; fake.schema = { ...rest, 'Ai dự': { ...Attendees, id: 'id-Attendees', was: 'Attendees' }, Participants: { type: 'rich_text' } }; page().props.Participants = { rich_text: [{ text: { content: 'Sếp' } }] };
    expect(await push(hidden())).toMatchObject({ ok: true, kept: 0 }); expect(people()).toEqual(['Người 1', 'Người 2']); expect(page().props.Participants.rich_text[0].text.content).toBe('Sếp');
  });
  it('bỏ hết người dự và ngày: hai cột thành trống', async () => { await push(first(), { target: db }); expect(await push(doc({ people: [], when: null }))).toMatchObject({ ok: true }); expect(people()).toEqual([]); expect(day()).toBeUndefined(); });
  it('mất phản hồi khi ghi cột: gửi lại không coi giá trị của Tawny là của người dùng', async () => {
    await push(first(), { target: db }); fake.faults.push({ method: 'PATCH', path: /pages/, lost: true, times: 9 }); expect(await push(hidden())).toMatchObject({ ok: false }); fake.faults = [];
    expect(await push(hidden())).toMatchObject({ ok: true, kept: 0 }); expect(await push(changed())).toMatchObject({ ok: true, kept: 0 }); expect(people()).toEqual(['Lan', 'Hoa']); expect(page().title).toBe('Họp quý với Lan');
  });
  it('trang tạo mất phản hồi, gửi lại không đổi gì, rồi Ẩn tên: cột cũng được ẩn', async () => {
    fake.faults.push({ method: 'POST', path: /pages$/, lost: true }); await push(first(), { target: db }); await push(first(), { target: db }); expect(fake.made).toHaveLength(1); expect(people()).toEqual(['Lan', 'Minh']);
    expect(await push(hidden())).toMatchObject({ ok: true, kept: 0 }); expect(people()).toEqual(['Người 1', 'Người 2']); expect(page().title).toBe('Họp với Người 1');
  });
  it.each([['Notion đã ghi', { lost: true }], ['Notion chưa ghi', { status: 500 }]])('bản có tên mất phản hồi (%s), gửi lại bản ẩn tên: cột và tên trang được ẩn', async (_n, fault) => {
    await push(hidden(), { target: db }); fake.faults.push({ method: 'PATCH', path: /pages/, times: 9, ...fault }); expect(await push(first())).toMatchObject({ ok: false }); fake.faults = []; link = parseLink(JSON.parse(JSON.stringify(link)));
    expect(await push(hidden())).toMatchObject({ ok: true, kept: 0 }); expect(people()).toEqual(['Người 1', 'Người 2']); expect(page().title).toBe('Họp với Người 1'); expect(JSON.stringify(link)).not.toMatch(/"p"|naming/);
  });
  it('cột người dùng sửa sau lần ghi mất phản hồi: vẫn là của người dùng', async () => {
    await push(hidden(), { target: db }); fake.faults.push({ method: 'PATCH', path: /pages/, lost: true, times: 9 }); await push(first()); fake.faults = []; page().props.Attendees = { multi_select: [{ name: 'Khách' }] };
    expect(await push(changed())).toMatchObject({ ok: true, kept: 1 }); expect(people()).toEqual(['Khách']);
  });
  it('trang tạo mất phản hồi rồi gửi lại với Ẩn tên: cột cũng được ẩn', async () => {
    fake.faults.push({ method: 'POST', path: /pages$/, lost: true }); await push(doc(), { target: db }); expect(people()).toEqual(['Lan', 'Minh']); expect(await push({ ...hidden(), title: 'Họp tuần' })).toMatchObject({ ok: true }); expect(fake.made).toHaveLength(1); expect(people()).toEqual(['Người 1', 'Người 2']);
  });

  const inFlight = (act: () => void) => { const real = fake.handle.bind(fake); let done = false; fake.handle = q => { const r = real(q); if (!done && q.method === 'PATCH' && /children/.test(q.path)) { done = true; act(); } return r; }; };
  it('người dùng sửa chữ sau khi lần gửi lại đã ghi lô đầu: đoạn đó không bị xoá', async () => {
    await push(first()); const id = fake.find('Lan chốt giá')!.id; inFlight(() => { fake.edit(id, 'Lan chốt giá, khách đã đồng ý miệng'); });
    expect(await push(changed())).toMatchObject({ ok: true, kept: 1 }); expect(fake.lines()).toContain('Lan chốt giá, khách đã đồng ý miệng');
  });
  it('người dùng tick sau khi lần gửi lại đã ghi lô đầu: dấu tick sang việc mới', async () => { await push(first()); inFlight(tick); expect(await push(changed())).toMatchObject({ ok: true, kept: 0 }); expect(todo()).toEqual(['Gửi báo giá · Lan · 25/12', true]); expect(fake.lines().filter(x => x.startsWith('Gửi'))).toHaveLength(1); });
  it('khối người dùng tô màu: giữ và tính vào kept; việc vừa tick vừa tô màu cũng vậy', async () => {
    await push(first()); fake.touch(fake.find('Lan chốt giá')!.id, { color: 'red_background' }); fake.touch(fake.find('Gửi báo giá')!.id, { checked: true, color: 'red_background' });
    expect(await push(changed())).toMatchObject({ ok: true, kept: 2 }); expect(fake.lines()).toEqual(expect.arrayContaining(['Lan chốt giá.', 'Lan chốt giá mới.', 'Gửi báo giá · Lan · 24/12', 'Gửi báo giá · Lan · 25/12']));
  });
  it('đã nối lại bằng kết nối khác: khối của kết nối cũ vẫn là của Tawny, dòng mất phản hồi không ghi hai lần', async () => {
    await push(first()); fake.bot = '55555555-5555-4555-8555-555555555555'; expect(await push(changed())).toMatchObject({ ok: true, kept: 0 }); expect(fake.lines()).toHaveLength(6);
    fake.faults.push({ method: 'PATCH', path: /children/, lost: true }); await push(hidden()); expect(await push(hidden())).toMatchObject({ ok: true, kept: 0 }); expect(new Set(fake.lines()).size).toBe(fake.lines().length); expect(fake.lines()).toHaveLength(6);
    fake.bot = '66666666-6666-4666-8666-666666666666'; expect(await push(changed())).toMatchObject({ ok: true, kept: 0 }); expect(fake.lines()).toHaveLength(6);
  });
  it('dừng giữa lúc xoá khối cũ: gửi lại vẫn chuyển dấu tick, không để việc trùng', async () => {
    await push(first()); tick(); fake.faults.push({ method: 'DELETE', status: 400 }); expect(await push(hidden())).toMatchObject({ ok: false, partial: true }); link = parseLink(JSON.parse(JSON.stringify(link)));
    expect(await push(hidden())).toMatchObject({ ok: true, kept: 0 }); expect(todo()).toEqual(['Gửi báo giá · Người 1 · 24/12', true]); expect(fake.lines().filter(x => x.startsWith('Gửi'))).toHaveLength(1); expect(JSON.stringify(link)).not.toContain('"r"');
  });
  const tasks = (...list: any[]) => doc({ sections: [{ kind: 'tasks', title: 'Ai làm gì', tasks: list }] }); const state = () => fake.made[0].kids.map(k => fake.blocks.get(k)!).filter(b => b.type === 'to_do').map(b => `${b.body.checked ? 'x' : '-'} ${fake.text(b.id)}`);
  it('dấu tick chỉ sang đúng việc: tên trong chữ việc bị ẩn thì vẫn nhận ra; việc khác hẳn thì giữ việc cũ', async () => {
    const as = (same: string, text: string, who = 'Người 1') => ({ ...task(text, who), same }); await push(tasks(as('a', 'Gọi Lan', 'Minh'), as('b', 'Gửi hợp đồng cho Lan', 'Minh'))); fake.touch(fake.find('Gọi Lan')!.id, { checked: true });
    expect(await push(tasks(as('a', 'Gọi Người 2'), as('b', 'Gửi hợp đồng cho Người 2')))).toMatchObject({ kept: 0 }); expect(state()).toEqual(['x Gọi Người 2 · Người 1 · 24/12', '- Gửi hợp đồng cho Người 2 · Người 1 · 24/12']);
    expect(await push(tasks(task('Thuê hội trường', 'Người 1')))).toMatchObject({ kept: 1 }); expect(state()).toEqual(expect.arrayContaining(['- Thuê hội trường · Người 1 · 24/12', 'x Gọi Người 2 · Người 1 · 24/12'])); expect(state()).toHaveLength(2);
  });
  it.each([['Gửi báo giá cho khách A', 'Gửi báo giá cho khách B'], ['Đặt phòng họp tầng 3', 'Huỷ phòng họp tầng 3'], ['Chuẩn bị báo cáo tháng 11', 'Chuẩn bị báo cáo tháng 12'], ['Gửi báo giá', 'Không gửi báo giá'], ['Send the contract to Acme', 'Send the contract to Globex'], ['Gọi Lan', 'Gọi Người 2']])('"%s" đã tick, đổi thành "%s": việc mới chưa xong, việc cũ còn nguyên', async (was, now) => {
    await push(tasks(task(was))); fake.touch(fake.find(was)!.id, { checked: true });
    expect(await push(tasks(task(now)))).toMatchObject({ ok: true, kept: 1 }); expect(state().sort()).toEqual([`- ${now} · Lan · 24/12`, `x ${was} · Lan · 24/12`]);
  });
  it('việc vừa được tick vừa được sửa chữ trên Notion: giữ và báo', async () => {
    await push(tasks(task('Gọi khách'))); const { id } = fake.find('Gọi khách')!; fake.edit(id, 'Gọi khách lúc 9h'); fake.touch(id, { checked: true });
    expect(await push(tasks(task('Gọi khách', 'Hoa')))).toMatchObject({ kept: 1 }); expect(state().sort()).toEqual(['- Gọi khách · Hoa · 24/12', 'x Gọi khách lúc 9h']);
  });
  it('lô mất phản hồi: gửi lại vẫn nhớ việc nào, nên dấu tick theo đúng việc', async () => {
    fake.faults.push({ method: 'PATCH', path: /children/, lost: true }); expect(await push(tasks(task('Gọi khách')))).toMatchObject({ ok: false }); link = parseLink(JSON.parse(JSON.stringify(link))); await push(tasks(task('Gọi khách')));
    fake.touch(fake.find('Gọi khách')!.id, { checked: true }); expect(await push(tasks(task('Gọi khách', 'Hoa')))).toMatchObject({ kept: 0 }); expect(state()).toEqual(['x Gọi khách · Hoa · 24/12']);
  });
  /** Người dùng dời khối vào một toggle ở cuối trang */
  const moveIn = (id: string) => { const p = fake.made[0]; const box = fake.write(p, p.kids.length, 'Toggle'); p.kids = p.kids.filter(k => k !== id); fake.blocks.get(box)!.kids.push(id); };
  it('khối dời vào toggle: nội dung không đổi thì không ghi thêm bản nữa; đổi thì giữ khối đó và báo', async () => {
    await push(first()); const { id } = fake.find('Gửi báo giá')!; moveIn(id); fake.log = []; const before = fake.lines();
    expect(await push(first())).toMatchObject({ ok: true, kept: 0 }); expect(fake.lines()).toEqual(before); expect(fake.log.filter(r => r.method !== 'GET')).toEqual([]);
    expect(await push(hidden())).toMatchObject({ ok: true, kept: 1 }); expect(fake.text(id)).toBe('Gửi báo giá · Lan · 24/12'); expect(fake.lines()).toContain('Gửi báo giá · Người 1 · 24/12');
  });
  it('khối người dùng đã xoá: gửi lại thì ghi lại, không báo giữ', async () => {
    await push(first()); const { id } = fake.find('Gửi báo giá')!; fake.blocks.get(id)!.trash = true; fake.made[0].kids = fake.made[0].kids.filter(k => k !== id);
    expect(await push(first())).toMatchObject({ ok: true, kept: 0 }); expect(fake.lines().filter(x => x.startsWith('Gửi báo giá'))).toHaveLength(1);
  });
  it('việc khác mà trùng vài từ: không nhận dấu tick của việc cũ', async () => {
    await push(tasks(task('Gửi hợp đồng cho Lan'))); fake.touch(fake.find('Gửi hợp đồng')!.id, { checked: true });
    expect(await push(tasks(task('Gửi báo giá cho Minh')))).toMatchObject({ kept: 1 }); expect(state().sort()).toEqual(['- Gửi báo giá cho Minh · Lan · 24/12', 'x Gửi hợp đồng cho Lan · Lan · 24/12']);
  });
  it('hai việc cùng chữ, khác người: việc đã tick bị bỏ thì không tick sang việc của người kia', async () => {
    await push(tasks(task('Gửi báo cáo', 'Lan'), task('Gửi báo cáo', 'Minh'))); fake.touch(fake.find('Gửi báo cáo · Lan')!.id, { checked: true });
    expect(await push(tasks(task('Gửi báo cáo', 'Minh', false, '25/12')))).toMatchObject({ kept: 1 }); expect(state().sort()).toEqual(['- Gửi báo cáo · Minh · 25/12', 'x Gửi báo cáo · Lan · 24/12']);
  });
  it('việc đổi trạng thái trong Tawny thì theo Tawny; người dùng bỏ tick thì việc mới cũng bỏ tick', async () => {
    await push(tasks(task('A b c', 'Lan', false), task('D e f', 'Lan', true))); fake.touch(fake.find('A b c')!.id, { checked: true }); fake.touch(fake.find('D e f')!.id, { checked: false });
    expect(await push(tasks(task('A b c', 'Hoa', true), task('D e f', 'Hoa', true)))).toMatchObject({ kept: 0 }); expect(state()).toEqual(['x A b c · Hoa · 24/12', '- D e f · Hoa · 24/12']);
  });
});

describe('Notion: lỗi giữa chừng', () => {
  it('trang rỗng cùng tên do người dùng tạo không bị lấy làm trang của biên bản', async () => {
    const theirs = fake.own('Họp tuần'); fake.faults.push({ method: 'POST', path: /pages$/, down: true }); link = { page: '', url: '', title: 'Họp tuần', target, blocks: [] }; fake.faults = [];
    expect(await push(doc())).toMatchObject({ ok: true }); expect(theirs.kids).toEqual([]); expect(fake.made).toHaveLength(2);
  });
  it('lô chưa ghi được có đoạn trùng chữ với đoạn đã có: gửi lại vẫn đủ hai đoạn', async () => {
    const two = (n: number) => doc({ sections: [{ kind: 'bullets', title: 'Đã chốt', items: Array.from({ length: n }, () => 'Giá 10tr') }] }); await push(two(1)); fake.faults.push({ method: 'PATCH', path: /children/, status: 500 }); await push(two(2));
    expect((await push(two(2))).ok).toBe(true); expect(fake.lines().filter(x => x === 'Giá 10tr')).toHaveLength(2);
  });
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

/** Ổ đĩa đầy */ let full = false; /** Mục mà ổ đĩa không cho xoá */ const stuck = new Set<string>();
/** Kho bí mật giả: giữ chữ thường để test soi được */
function sender(f: any = fake.fetch, available = true) {
  const kept: Record<string, string> = {};
  const s = createSender({ fetch: f, call: FAST, secrets: { available: () => available, ids: () => Object.keys(kept), read: id => ({ key: kept[id] === 'hỏng' ? '' : kept[id] || '', unreadable: kept[id] === 'hỏng' }), save: (id, v) => { if (full) throw new Error('ENOSPC'); kept[id] = v; }, drop: id => { if (stuck.has(id)) throw new Error('EACCES'); delete kept[id]; } } });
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
  it('ổ đĩa không ghi được lúc xác nhận lần đầu: vẫn gửi Slack, không báo sai là Slack chưa trả lời', async () => {
    const { s } = sender(); const { id } = s.addSlack(HOOK, 'a') as any; full = true; try { expect(await s.send(job(id), quiet)).toMatchObject({ ok: true }); } finally { full = false; } expect(fake.slack).toHaveLength(1); expect(s.state().places[0].confirmed).toBe(false);
  });
  it('ổ đĩa không ghi được: ngắt và Xoá toàn bộ trả false, vẫn xoá các mục còn lại', async () => {
    const { s, kept } = sender(); const { id } = s.addSlack(HOOK, 'a') as any; const { id: b } = s.addSlack(`${HOOK}2`, 'b') as any; stuck.add(id);
    expect(s.remove(id)).toBe(false); expect(s.state().places).toHaveLength(2); expect(s.reset()).toBe(false); expect(Object.keys(kept)).toEqual([id]); expect(b).not.toBe(id); stuck.clear(); expect(s.reset()).toBe(true); expect(kept).toEqual({});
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
  it('id trong link phải đúng dạng của Notion: id được ghép vào đường dẫn API, file sao lưu sửa được', () => {
    const ok = { page: PAGE, url: '', title: 'x', target, blocks: [{ id: PAGE, k: 'k', r: '../users' }] }; expect(parseLink(ok)!.blocks).toEqual([{ id: PAGE, k: 'k' }]);
    for (const id of ['../users', `${PAGE}/children`, `${PAGE}?x=1`, '', 7]) { expect(parseLink({ ...ok, target: { ...target, id } })).toBeNull(); expect(parseLink({ ...ok, blocks: [{ id, k: 'k' }] })!.blocks).toEqual([]); if (id !== '') expect(parseLink({ ...ok, page: id })).toBeNull(); }
  });
  it('link và dữ liệu sai dạng bị từ chối', () => {
    expect(notionUrl('https://www.notion.so/x')).toBe('https://www.notion.so/x'); for (const x of ['javascript:alert(1)', 'http://notion.so/x', 'https://notion.so.evil.com']) expect(notionUrl(x)).toBe('');
    expect(parseLink({ page: '../users', url: '', title: '', target, blocks: [] })).toBeNull(); expect(parseSendDoc({ ...doc(), sections: [{ kind: 'text', title: 1 }] })).toBeNull(); expect(parseSendDoc(doc())).toEqual(doc());
  });
  it('khối rỗng không được tạo', () => { expect(notionBlocks(parseSendDoc(doc({ meta: [' '], sections: [{ kind: 'text', title: 'T', items: ['', 'a'] }] }))!)).toHaveLength(2); });
});
