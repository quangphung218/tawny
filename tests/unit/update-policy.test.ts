// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { CHECK_EVERY_MS, createUpdateController, errorKind, FIRST_CHECK_MS, isNewer, releaseUrl, UpdateError, updateMode, type DownloadReport, type UpdateDeps, type UpdateMode, type UpdateState } from '../../electron/update-policy';

/* Cập nhật tự động (electron/updater.ts dùng phần này với electron-updater). Hẹn giờ giả để test lịch 30 giây / 6 giờ. */
function fakeTimers() {
  let now = 0; let seq = 0;
  const jobs = new Map<number, { at: number; every: number; fn: () => void }>();
  return {
    timers: {
      setTimeout: (fn: () => void, ms: number) => { jobs.set(++seq, { at: now + ms, every: 0, fn }); return seq; },
      clearTimeout: (t: unknown) => { jobs.delete(t as number); },
      setInterval: (fn: () => void, ms: number) => { jobs.set(++seq, { at: now + ms, every: ms, fn }); return seq; },
      clearInterval: (t: unknown) => { jobs.delete(t as number); },
    },
    /** Chạy mọi việc tới hạn trong ms tới */
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...jobs.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        const [id, j] = next; now = j.at;
        if (j.every) j.at += j.every; else jobs.delete(id);
        j.fn();
        await flush();
      }
      now = end;
    },
    pending: () => jobs.size,
  };
}
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

function setup(opts: Omit<Partial<UpdateDeps>, 'recording'> & { mode: UpdateMode; remote?: string | null; auto?: boolean; recording?: boolean }) {
  const { remote, auto: auto0, recording, ...o } = opts;
  const t = fakeTimers();
  const states: UpdateState[] = [];
  let auto = auto0 ?? true;
  const deps = {
    current: '0.1.0',
    check: vi.fn(async () => (remote === null ? null : { version: remote ?? '0.2.0' })),
    download: vi.fn(async () => {}),
    install: vi.fn(),
    openUrl: vi.fn(),
    releaseUrl: (v: string) => releaseUrl('o', 'r', v),
    recording: vi.fn(() => !!recording),
    readAuto: () => auto,
    writeAuto: vi.fn((on: boolean) => { auto = on; }),
    emit: (s: UpdateState) => { states.push(s); },
    timers: t.timers,
    ...o,
  };
  const c = createUpdateController(deps as UpdateDeps);
  return { c, deps, t, states };
}

describe('updateMode: cách cập nhật theo bản cài', () => {
  it('Windows NSIS và Linux AppImage tải nền rồi hỏi; macOS và deb chỉ báo', () => {
    expect(updateMode('win32', {})).toBe('install');
    expect(updateMode('linux', { APPIMAGE: '/home/a/Tawny.AppImage' })).toBe('install');
    expect(updateMode('linux', {})).toBe('notify');
    expect(updateMode('darwin', {})).toBe('notify');
    // APPIMAGE chỉ có nghĩa trên Linux
    expect(updateMode('darwin', { APPIMAGE: '/x' })).toBe('notify');
  });
  it('macOS (#198): tự cài khi app thay được bundle của nó (canSelfUpdate); chạy từ DMG hay thư mục chỉ đọc thì chỉ báo', () => {
    expect(updateMode('darwin', {}, true)).toBe('install');
    expect(updateMode('darwin', {}, false)).toBe('notify');
    // Cờ của mac không đổi Linux deb
    expect(updateMode('linux', {}, true)).toBe('notify');
  });
});

describe('isNewer: chỉ nhận bản mới hơn', () => {
  it.each([
    ['0.2.0', '0.1.0', true], ['0.1.1', '0.1.0', true], ['1.0.0', '0.9.9', true], ['v0.2.0', '0.1.0', true],
    ['0.1.0', '0.1.0', false], ['0.0.9', '0.1.0', false], ['0.1.0', '0.2.0', false],
    ['1.0.0', '1.0.0-beta.1', true], ['1.0.0-beta.2', '1.0.0-beta.1', true], ['1.0.0-beta.1', '1.0.0', false],
    ['1.0.0-beta.10', '1.0.0-beta.9', true], ['1.0.0-rc', '1.0.0-beta', true],
    ['hỏng', '0.1.0', false], ['', '0.1.0', false], ['0.2', '0.1.0', false],
  ])('%s so với %s: %s', (remote, current, want) => {
    expect(isNewer(remote, current)).toBe(want);
  });
});

describe('releaseUrl', () => {
  it('trang release HTTPS của đúng tag', () => {
    expect(releaseUrl('quangphung218', 'tawny', '0.2.0')).toBe('https://github.com/quangphung218/tawny/releases/tag/v0.2.0');
    expect(releaseUrl('o', 'r', 'v1.0.0')).toBe('https://github.com/o/r/releases/tag/v1.0.0');
  });
});

describe('lịch kiểm: 30 giây sau khi mở, rồi mỗi 6 giờ', () => {
  it('kiểm lần đầu sau 30 giây, không sớm hơn; rồi mỗi 6 giờ', async () => {
    const { c, deps, t } = setup({ mode: 'notify', remote: null });
    c.start();
    await t.advance(FIRST_CHECK_MS - 1);
    expect(deps.check).not.toHaveBeenCalled();
    await t.advance(1);
    expect(deps.check).toHaveBeenCalledTimes(1);
    await t.advance(CHECK_EVERY_MS - FIRST_CHECK_MS);
    expect(deps.check).toHaveBeenCalledTimes(2);
    await t.advance(CHECK_EVERY_MS);
    expect(deps.check).toHaveBeenCalledTimes(3);
  });

  it('tắt công tắc thì không kiểm, không còn hẹn giờ; bật lại thì kiểm tiếp', async () => {
    const { c, deps, t } = setup({ mode: 'notify', remote: null, auto: false });
    c.start();
    expect(t.pending()).toBe(0);
    await t.advance(CHECK_EVERY_MS * 3);
    expect(deps.check).not.toHaveBeenCalled();
    c.setAuto(true);
    expect(deps.writeAuto).toHaveBeenCalledWith(true);
    await t.advance(FIRST_CHECK_MS);
    expect(deps.check).toHaveBeenCalledTimes(1);
    c.setAuto(false);
    expect(t.pending()).toBe(0);
    await t.advance(CHECK_EVERY_MS * 2);
    expect(deps.check).toHaveBeenCalledTimes(1);
  });

  it('tắt công tắc vẫn bấm Check now được', async () => {
    const { c, deps } = setup({ mode: 'notify', remote: null, auto: false });
    c.start();
    await c.check();
    expect(deps.check).toHaveBeenCalledTimes(1);
    expect(c.state().status).toBe('none');
  });
});

describe('macOS không tự thay được và deb (notify): chỉ báo, nút Release page mở trang release', () => {
  it('có bản mới: báo available, không tải, không cài; Download mở đúng trang release', async () => {
    const { c, deps } = setup({ mode: 'notify', remote: '0.2.0' });
    await c.check();
    expect(c.state()).toMatchObject({ status: 'available', version: '0.2.0', mode: 'notify' });
    expect(deps.download).not.toHaveBeenCalled();
    expect(c.restart()).toBe('not-ready');
    expect(deps.install).not.toHaveBeenCalled();
    expect(c.download()).toBe(true);
    expect(deps.openUrl).toHaveBeenCalledWith('https://github.com/o/r/releases/tag/v0.2.0');
  });
  /* Đã báo 0.2.0 (available), lần tự kiểm sau nguồn trả gì: chỉ bản mới hơn 0.2.0 mới báo lại */
  const shownThen = (next: () => Promise<{ version: string } | null>) => {
    const check = vi.fn().mockResolvedValueOnce({ version: '0.2.0' }).mockImplementation(next);
    return setup({ mode: 'notify', check });
  };
  it('đã báo 0.2.0, nguồn lên 0.3.0: lần tự kiểm sau báo 0.3.0, Download mở trang 0.3.0', async () => {
    const { c, deps, t, states } = shownThen(async () => ({ version: '0.3.0' }));
    c.start();
    await t.advance(FIRST_CHECK_MS);
    expect(c.state()).toMatchObject({ status: 'available', version: '0.2.0' });
    await t.advance(CHECK_EVERY_MS);
    expect(deps.check).toHaveBeenCalledTimes(2);
    expect(c.state()).toMatchObject({ status: 'available', version: '0.3.0' });
    expect(states.map(s => `${s.status}:${s.version ?? ''}`)).toEqual(['idle:', 'available:0.2.0', 'available:0.3.0']);
    expect(c.download()).toBe(true);
    expect(deps.openUrl).toHaveBeenCalledWith('https://github.com/o/r/releases/tag/v0.3.0');
  });
  it.each([
    ['vẫn 0.2.0', async () => ({ version: '0.2.0' })],
    ['bản thấp hơn bản đã báo (0.1.5)', async () => ({ version: '0.1.5' })],
    ['không có bản nào', async () => null],
    ['lỗi mạng', async () => { throw new Error('offline'); }],
  ] as const)('đã báo 0.2.0, tự kiểm sau đó %s: giữ available 0.2.0, không phát lại', async (_n, next) => {
    const { c, deps, t, states } = shownThen(next as () => Promise<{ version: string } | null>);
    c.start();
    await t.advance(FIRST_CHECK_MS + CHECK_EVERY_MS);
    expect(deps.check).toHaveBeenCalledTimes(2);
    expect(c.state()).toMatchObject({ status: 'available', version: '0.2.0' });
    expect(states).toHaveLength(2);
  });
  it.each([
    ['bản mới hơn (0.3.0)', async () => ({ version: '0.3.0' }), { status: 'available', version: '0.3.0' }],
    ['vẫn 0.2.0', async () => ({ version: '0.2.0' }), { status: 'available', version: '0.2.0' }],
    ['không có bản nào', async () => null, { status: 'none', version: '0.2.0' }],
    ['lỗi mạng', async () => { throw new Error('offline'); }, { status: 'error', version: '0.2.0' }],
  ] as const)('đã báo 0.2.0, bấm Check now và nguồn trả %s', async (_n, next, want) => {
    const { c } = shownThen(next as () => Promise<{ version: string } | null>);
    await c.check();
    expect(c.state().status).toBe('available');
    await c.check();
    expect(c.state()).toMatchObject(want);
  });
  it('chưa có bản mới thì Download không mở gì', async () => {
    const { c, deps } = setup({ mode: 'notify', remote: '0.1.0' });
    await c.check();
    expect(c.download()).toBe(false);
    expect(deps.openUrl).not.toHaveBeenCalled();
  });
});

describe('Windows và AppImage (install): tải nền rồi hỏi khởi động lại', () => {
  it('có bản mới: tải nền, xong thì ready; không tự khởi động lại', async () => {
    const { c, deps, t, states } = setup({ mode: 'install', remote: '0.2.0' });
    c.start();
    await t.advance(FIRST_CHECK_MS);
    expect(deps.download).toHaveBeenCalledTimes(1);
    expect(c.state()).toMatchObject({ status: 'ready', version: '0.2.0' });
    expect(states.map(s => s.status)).toEqual(['idle', 'downloading', 'ready']);
    expect(deps.install).not.toHaveBeenCalled();
    // Đã tải xong: lần kiểm định kỳ sau không tải lại
    await t.advance(CHECK_EVERY_MS);
    expect(deps.check).toHaveBeenCalledTimes(1);
  });

  it('bấm Restart to update khi không ghi âm: cài và khởi động lại', async () => {
    const { c, deps } = setup({ mode: 'install', remote: '0.2.0' });
    await c.check();
    expect(c.restart()).toBe('restarting');
    expect(deps.install).toHaveBeenCalledTimes(1);
  });

  it('đang ghi âm: không bao giờ khởi động lại, kể cả khi bấm Restart', async () => {
    const { c, deps } = setup({ mode: 'install', remote: '0.2.0', recording: true });
    await c.check();
    expect(c.state().status).toBe('ready');
    expect(c.restart()).toBe('recording');
    expect(c.restart()).toBe('recording');
    expect(deps.install).not.toHaveBeenCalled();
    // Ghi xong rồi bấm lại thì cài
    deps.recording.mockReturnValue(false);
    expect(c.restart()).toBe('restarting');
    expect(deps.install).toHaveBeenCalledTimes(1);
  });

  it('tải lỗi lúc tự kiểm: báo lỗi kèm phiên bản (Retry, Release page), không ready; lần kiểm sau tải lại', async () => {
    const download = vi.fn().mockRejectedValueOnce(new Error('net::ERR_CONNECTION_RESET')).mockResolvedValue(undefined);
    const { c, t, deps } = setup({ mode: 'install', remote: '0.2.0', download });
    c.start();
    await t.advance(FIRST_CHECK_MS);
    expect(c.state()).toMatchObject({ status: 'error', version: '0.2.0', error: 'network' });
    expect(c.restart()).toBe('not-ready');
    // Release page: đường dự phòng
    expect(c.download()).toBe(true);
    expect(deps.openUrl).toHaveBeenCalledWith('https://github.com/o/r/releases/tag/v0.2.0');
    await t.advance(CHECK_EVERY_MS);
    expect(download).toHaveBeenCalledTimes(2);
    expect(c.state()).toMatchObject({ status: 'ready', version: '0.2.0' });
    expect(c.state().error).toBeUndefined();
  });

  it('Release page chỉ mở khi có bản mới chưa tải hay lỗi; đang tải hay đã sẵn sàng thì không', async () => {
    let finish: () => void = () => {};
    const download = vi.fn(() => new Promise<void>(r => { finish = r; }));
    const { c, deps } = setup({ mode: 'install', remote: '0.2.0', download });
    const p = c.check();
    await flush();
    expect(c.state().status).toBe('downloading');
    expect(c.download()).toBe(false);
    finish(); await p;
    expect(c.state().status).toBe('ready');
    expect(c.download()).toBe(false);
    expect(deps.openUrl).not.toHaveBeenCalled();
  });

  it('Retry (Check now sau lỗi tải): kiểm và tải lại ngay', async () => {
    const download = vi.fn().mockRejectedValueOnce(new UpdateError('network', 'closed early')).mockResolvedValue(undefined);
    const { c } = setup({ mode: 'install', remote: '0.2.0', download });
    await c.check();
    expect(c.state()).toMatchObject({ status: 'error', error: 'network' });
    await c.check();
    expect(download).toHaveBeenCalledTimes(2);
    expect(c.state().status).toBe('ready');
  });
});

describe('tiến độ tải và bước kiểm (#198)', () => {
  it('báo % nguyên, chỉ khi đổi; rồi verifying; rồi ready. progress chỉ có lúc downloading', async () => {
    const download = vi.fn(async (_v: string, report: (r: DownloadReport) => void) => {
      for (const p of [0, 0.4, 1.2, 1.9, 50, 99.99, 100, 100]) report({ percent: p });
      report({ verifying: true });
      // Báo % sau khi đã sang verifying: bỏ qua
      report({ percent: 10 });
    });
    const { c, states } = setup({ mode: 'install', remote: '0.2.0', download });
    await c.check();
    expect(download).toHaveBeenCalledWith('0.2.0', expect.any(Function));
    const dl = states.filter(s => s.status === 'downloading').map(s => s.progress);
    expect(dl).toEqual([undefined, 0, 1, 50, 99, 100]);
    expect(states.map(s => s.status).filter((s, i, a) => a[i - 1] !== s)).toEqual(['checking', 'downloading', 'verifying', 'ready']);
    expect(states.find(s => s.status === 'verifying')!.progress).toBeUndefined();
    expect(c.state().progress).toBeUndefined();
  });
  it('% lạ (NaN, âm, quá 100) bị kẹp hay bỏ', async () => {
    const download = vi.fn(async (_v: string, report: (r: DownloadReport) => void) => { report({ percent: NaN }); report({ percent: -5 }); report({ percent: 250 }); });
    const { c, states } = setup({ mode: 'install', remote: '0.2.0', download });
    await c.check();
    expect(states.filter(s => s.status === 'downloading').map(s => s.progress)).toEqual([undefined, 0, 100]);
  });
  it.each([['verify', 'verify'], ['disk', 'disk'], ['install', 'install'], ['network', 'network'], ['signature', 'signature']] as const)('UpdateError %s: lỗi mang lý do %s', async (kind, want) => {
    const { c } = setup({ mode: 'install', remote: '0.2.0', download: vi.fn().mockRejectedValue(new UpdateError(kind, 'x')) });
    await c.check();
    expect(c.state()).toMatchObject({ status: 'error', version: '0.2.0', error: want });
  });
  it('errorKind: lỗi không rõ lý do tính là network', () => {
    expect(errorKind(new Error('x'))).toBe('network');
    expect(errorKind({ kind: 'rm -rf' })).toBe('network');
    expect(errorKind(null)).toBe('network');
    expect(errorKind(new UpdateError('disk', 'x'))).toBe('disk');
  });
  it('Check now lỗi lúc kiểm: error không lý do (câu chung); chưa biết phiên bản thì không có Release page', async () => {
    const { c } = setup({ mode: 'install', check: vi.fn().mockRejectedValue(new Error('offline')) });
    await c.check();
    expect(c.state().status).toBe('error');
    expect(c.state().error).toBeUndefined();
    expect(c.download()).toBe(false);
  });
  it('sau lỗi tải, Check now lỗi lúc kiểm: bỏ lý do cũ, giữ phiên bản cho Release page', async () => {
    const check = vi.fn().mockResolvedValueOnce({ version: '0.2.0' }).mockRejectedValue(new Error('offline'));
    const { c } = setup({ mode: 'install', check, download: vi.fn().mockRejectedValue(new UpdateError('verify', 'sha')) });
    await c.check();
    expect(c.state()).toMatchObject({ status: 'error', version: '0.2.0', error: 'verify' });
    await c.check();
    expect(c.state()).toMatchObject({ status: 'error', version: '0.2.0' });
    expect(c.state().error).toBeUndefined();
    expect(c.download()).toBe(true);
  });
});

describe('macOS: latest-mac.yml thiếu hay sai chữ ký (lỗi signature)', () => {
  const unsigned = () => vi.fn().mockRejectedValue(new UpdateError('signature', 'missing signature'));
  it('báo lỗi signature kèm phiên bản, Release page mở trang release', async () => {
    const { c, deps } = setup({ mode: 'install', remote: '0.2.0', download: unsigned() });
    await c.check();
    expect(c.state()).toMatchObject({ status: 'error', version: '0.2.0', error: 'signature' });
    expect(c.download()).toBe(true);
    expect(deps.openUrl).toHaveBeenCalledTimes(1);
  });
  it('tự kiểm không tải lại cùng bản (giữ trạng thái báo); Check now thì thử lại', async () => {
    const { c, t, deps } = setup({ mode: 'install', remote: '0.2.0', download: unsigned() });
    c.start();
    await t.advance(FIRST_CHECK_MS);
    expect(deps.download).toHaveBeenCalledTimes(1);
    await t.advance(CHECK_EVERY_MS);
    await t.advance(CHECK_EVERY_MS);
    expect(deps.download).toHaveBeenCalledTimes(1);
    expect(c.state()).toMatchObject({ status: 'error', version: '0.2.0', error: 'signature' });
    await c.check();
    expect(deps.download).toHaveBeenCalledTimes(2);
  });
  it('tự kiểm thấy bản mới hơn bản không có chữ ký: tải bản mới', async () => {
    const remote = { v: '0.2.0' };
    const download = vi.fn().mockRejectedValueOnce(new UpdateError('signature', 'bad signature')).mockResolvedValue(undefined);
    const { c, t } = setup({ mode: 'install', check: vi.fn(async () => ({ version: remote.v })), download });
    c.start();
    await t.advance(FIRST_CHECK_MS);
    expect(c.state()).toMatchObject({ status: 'error', error: 'signature' });
    remote.v = '0.3.0';
    await t.advance(CHECK_EVERY_MS);
    expect(download).toHaveBeenLastCalledWith('0.3.0', expect.any(Function));
    expect(c.state()).toMatchObject({ status: 'ready', version: '0.3.0' });
  });
  it('lỗi khác (network): tự kiểm vẫn tải lại', async () => {
    const download = vi.fn().mockRejectedValue(new UpdateError('network', 'x'));
    const { c, t } = setup({ mode: 'install', remote: '0.2.0', download });
    c.start();
    await t.advance(FIRST_CHECK_MS);
    await t.advance(CHECK_EVERY_MS);
    expect(download).toHaveBeenCalledTimes(2);
  });
});

describe('macOS: lần cài trước bị quay lại (rolledBack)', () => {
  it('mở app: báo lỗi cài với phiên bản đó, có Release page', () => {
    const { c, deps } = setup({ mode: 'install', remote: '0.2.0', rolledBack: '0.2.0' });
    expect(c.state()).toMatchObject({ status: 'error', version: '0.2.0', error: 'install' });
    expect(c.download()).toBe(true);
    expect(deps.openUrl).toHaveBeenCalledTimes(1);
  });
  it('tự kiểm không tải lại đúng bản đó (không cài lại mỗi lần thoát); Check now / Retry thì tải', async () => {
    const { c, t, deps } = setup({ mode: 'install', remote: '0.2.0', rolledBack: '0.2.0' });
    c.start();
    await t.advance(FIRST_CHECK_MS);
    await t.advance(CHECK_EVERY_MS);
    expect(deps.download).not.toHaveBeenCalled();
    expect(c.state()).toMatchObject({ status: 'error', error: 'install' });
    await c.check();
    expect(deps.download).toHaveBeenCalledTimes(1);
    expect(c.state().status).toBe('ready');
  });
  it('tự kiểm thấy bản mới hơn bản bị quay lại: tải bản mới', async () => {
    const { c, t, deps } = setup({ mode: 'install', remote: '0.3.0', rolledBack: '0.2.0' });
    c.start();
    await t.advance(FIRST_CHECK_MS);
    expect(deps.download).toHaveBeenCalledWith('0.3.0', expect.any(Function));
    expect(c.state()).toMatchObject({ status: 'ready', version: '0.3.0' });
  });
  it('rolledBack không mới hơn bản đang chạy (đã cài tay bản đó): bỏ qua', () => {
    const { c } = setup({ mode: 'install', remote: null, rolledBack: '0.1.0' });
    expect(c.state().status).toBe('idle');
  });
});

describe('bản bằng hoặc thấp hơn: bỏ qua', () => {
  it.each(['install', 'notify'] as const)('%s: bản bằng hay thấp hơn không tải, không báo', async mode => {
    for (const remote of ['0.1.0', '0.0.9']) {
      const { c, deps } = setup({ mode, remote });
      await c.check();
      expect(c.state().status).toBe('none');
      expect(c.state().version).toBeUndefined();
      expect(deps.download).not.toHaveBeenCalled();
      expect(c.download()).toBe(false);
    }
  });
});

describe('lỗi mạng: tự kiểm thì im lặng, thử lại lần sau', () => {
  it('tự kiểm lỗi: không phát trạng thái lỗi; lần sau kiểm lại', async () => {
    const check = vi.fn().mockRejectedValueOnce(new Error('net::ERR_INTERNET_DISCONNECTED')).mockResolvedValue({ version: '0.2.0' });
    const { c, t, states } = setup({ mode: 'notify', check });
    c.start();
    await t.advance(FIRST_CHECK_MS);
    expect(states.map(s => s.status)).toEqual(['idle']);
    await t.advance(CHECK_EVERY_MS);
    expect(c.state().status).toBe('available');
  });
  it('bấm Check now mà lỗi: báo error để người dùng biết', async () => {
    const { c } = setup({ mode: 'notify', check: vi.fn().mockRejectedValue(new Error('offline')) });
    await c.check();
    expect(c.state().status).toBe('error');
  });
  it('hai lần kiểm chồng nhau: chỉ gọi nguồn một lần', async () => {
    let release: (v: { version: string }) => void = () => {};
    const check = vi.fn(() => new Promise<{ version: string }>(r => { release = r; }));
    const { c } = setup({ mode: 'notify', check });
    const a = c.check(); const b = c.check();
    release({ version: '0.2.0' });
    await Promise.all([a, b]);
    expect(check).toHaveBeenCalledTimes(1);
  });
});
