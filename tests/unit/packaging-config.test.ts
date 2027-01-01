// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Arch, getArtifactArchName } from 'builder-util';
import * as yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { defaultApp, executableOf, resourcesDir } from '../../scripts/app-layout.mjs';
import { changelogSection, INSTALL_NOTES, releaseNotes } from '../../scripts/release-notes.mjs';

/* Đóng gói 3 OS, release tự động và cập nhật (brief cross-platform-update). Đọc cấu hình thật trong repo. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
const builder: any = yaml.load(read('electron-builder.yml'));
const release: any = yaml.load(read('.github/workflows/release.yml'));
const ci: any = yaml.load(read('.github/workflows/ci.yml'));
const pkg = JSON.parse(read('package.json'));
const targets = (os: any) => (os.target as any[]).map(t => `${t.target}:${(t.arch || []).join(',')}`);

describe('electron-builder.yml: danh tính Tawny và đích 3 OS', () => {
  it('productName Tawny, appId app.tawny.desktop, tên file Tawny-<version>-<os>-<arch>.<ext>', () => {
    expect(builder.productName).toBe('Tawny');
    expect(builder.appId).toBe('app.tawny.desktop');
    expect(builder.artifactName).toBe('Tawny-${version}-${os}-${arch}.${ext}');
    // dmg/nsis không đặt tên file riêng đè lên artifactName chung
    expect(builder.dmg?.artifactName).toBeUndefined();
    expect(builder.nsis?.artifactName).toBeUndefined();
    expect(builder.mac.extendInfo.CFBundleDisplayName).toBe('Tawny');
  });
  it('bản đóng gói giữ tiếng Việt và tiếng Anh: macOS chọn ngôn ngữ của app theo *.lproj trong bundle (#318)', () => {
    for (const c of [builder, builder.mac, builder.win, builder.linux]) if (c?.electronLanguages) expect(c.electronLanguages).toEqual(expect.arrayContaining(['vi', 'en']));
  });
  it('tên file cài của từng đích (dmg, exe, AppImage, deb) khớp đúng tên ghi trong INSTALL_NOTES', () => {
    /* Tên electron-builder 26 sinh ra: artifactName của đích > của OS > chung (platformPackager artifactPatternConfig);
       ${arch} theo getArtifactArchName của builder-util: x64 thành x86_64 ở AppImage, amd64 ở deb. */
    const EXT: Record<string, string> = { dmg: 'dmg', nsis: 'exe', AppImage: 'AppImage', deb: 'deb' };
    const files = (['mac', 'win', 'linux'] as const).flatMap(os => (builder[os].target as any[])
      .filter(t => EXT[t.target])
      .map(t => {
        const ext = EXT[t.target];
        const pattern: string = builder[t.target.charAt(0).toLowerCase() + t.target.slice(1)]?.artifactName || builder[os].artifactName || builder.artifactName;
        const arch = getArtifactArchName(Arch[t.arch[0] as keyof typeof Arch], ext);
        return pattern.replace('${version}', '<version>').replace('${os}', os).replace('${arch}', arch).replace('${ext}', ext);
      }));
    expect(files).toHaveLength(4);
    const noted = [...new Set([...INSTALL_NOTES.matchAll(/`(Tawny-<version>-[^`\s]+)`/g)].map(m => m[1]))];
    expect(files.sort()).toEqual(noted.sort());
    expect(noted).toContain('Tawny-<version>-linux-x64.AppImage');
    // release.yml dừng nếu thiếu đúng các tên này
    const check = release.jobs.publish.steps.find((s: any) => /latest-mac\.yml/.test(s.run || '')).run as string;
    for (const f of files) expect(check).toContain(`'${f.replace('<version>', '*')}'`);
    // Lệnh cài trong README (Tawny-*.AppImage, ./Tawny-*.deb…) phải khớp ít nhất một tên file thật
    const globs = [...read('README.md').matchAll(/\b([Tt]awny[-_][^`\s]*\*[^`\s]*\.(?:AppImage|deb|dmg|exe))\b/g)].map(m => m[1]);
    expect(globs.length).toBeGreaterThanOrEqual(2);
    const real = files.map(f => f.replace('<version>', '0.2.0'));
    for (const g of globs) {
      const re = new RegExp(`^${g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
      expect(real.some(f => re.test(f)), g).toBe(true);
    }
  });
  it('mac.extendInfo: tên hiển thị Tawny, câu xin quyền tiếng Anh nói rõ dùng mic/lịch để làm gì, không còn chữ có dấu tiếng Việt', () => {
    const info = builder.mac.extendInfo as Record<string, string>;
    expect(info.CFBundleDisplayName).toBe('Tawny');
    for (const k of ['NSMicrophoneUsageDescription', 'NSCalendarsUsageDescription', 'NSCalendarsFullAccessUsageDescription', 'NSRemindersUsageDescription', 'NSRemindersFullAccessUsageDescription', 'NSAudioCaptureUsageDescription']) {
      expect(info[k], k).toMatch(/^Tawny /);
    }
    expect(info.NSMicrophoneUsageDescription).toMatch(/record your meetings/);
    expect(info.NSCalendarsUsageDescription).toMatch(/remind you to record upcoming meetings/);
    // Chữ có dấu tiếng Việt: ký tự Latin có dấu (U+00C0–U+024F, U+1E00–U+1EFF) hoặc dấu kết hợp (NFD)
    for (const [k, v] of Object.entries(info)) expect(String(v).normalize('NFD'), k).not.toMatch(/[\u0300-\u036f\u00c0-\u024f\u1e00-\u1eff]/);
  });
  it('package.json: name tawny, productName Tawny, version bằng bản mới nhất trong CHANGELOG, có dist:linux và dist:win', () => {
    expect(pkg.name).toBe('tawny');
    expect(pkg.productName).toBe('Tawny');
    const latest = readFileSync(path.join(process.cwd(), 'CHANGELOG.md'), 'utf8').match(/^## \[(\d+\.\d+\.\d+)\]/m)?.[1];
    expect(pkg.version).toBe(latest);
    expect(pkg.scripts['dist:linux']).toContain('electron-builder --linux --x64 --publish never');
    expect(pkg.scripts['dist:win']).toContain('electron-builder --win --x64 --publish never');
    expect(pkg.dependencies['electron-updater']).toBeTruthy();
  });
  it('Linux: AppImage và deb x64; Windows: nsis x64; macOS: dmg (và zip để có latest-mac.yml) arm64', () => {
    expect(targets(builder.linux)).toEqual(['AppImage:x64', 'deb:x64']);
    expect(builder.linux.executableName).toBe('tawny');
    expect(targets(builder.win)).toEqual(['nsis:x64']);
    expect(targets(builder.mac)).toEqual(['dmg:arm64', 'zip:arm64']);
    // Không đổi cách ký (CLAUDE.md)
    expect(builder.mac.identity).toBe('-');
    expect(builder.mac.notarize).toBe(false);
  });
  it('bản cài không có model whisper hay model tách người nói (#56): chỉ binary và model VAD', () => {
    const byFrom = (f: string) => (builder.extraResources as any[]).find(r => r.from === f);
    expect(byFrom('resources/whisper-bundle')).toMatchObject({ to: 'whisper', filter: ['bin/**/*', 'vad/*.bin'] });
    expect(byFrom('resources/diarize')).toMatchObject({ to: 'diarize', filter: ['bin/**/*'] });
    expect(byFrom('resources/llama-bundle')).toMatchObject({ to: 'llama', filter: ['bin/**/*'] });
    expect(JSON.stringify(builder)).not.toMatch(/models\/|\.onnx|\.gguf/);
  });
  it('extraResources có LICENSE và THIRD_PARTY_NOTICES.md (#94); helper macOS chỉ ở bản mac', () => {
    const top = (builder.extraResources as any[]).map(r => (typeof r === 'string' ? r : r.from));
    expect(top).toContain('LICENSE');
    expect(top).toContain('THIRD_PARTY_NOTICES.md');
    for (const r of builder.extraResources as any[]) if (r.from === 'LICENSE' || r.from === 'THIRD_PARTY_NOTICES.md') expect(r.to).toBe(r.from);
    expect(top).not.toContain('resources/native');
    expect((builder.mac.extraResources as any[]).map(r => r.from)).toEqual(['resources/native']);
    // Hai file phải có ở gốc repo để electron-builder chép
    expect(read('LICENSE').length).toBeGreaterThan(0);
    expect(read('THIRD_PARTY_NOTICES.md').length).toBeGreaterThan(0);
  });
  it('publish: GitHub Releases của repo này (electron-updater đọc), không có nguồn nào khác', () => {
    expect(builder.publish).toEqual({ provider: 'github', owner: 'quangphung218', repo: 'tawny', releaseType: 'draft' });
    expect(read('electron/updater.ts')).toContain("export const REPO = { owner: 'quangphung218', repo: 'tawny' };");
  });
});

describe('scripts/app-layout.mjs: đường dẫn bản đóng gói theo OS', () => {
  it('macOS Tawny.app, Linux linux-unpacked/tawny, Windows win-unpacked/Tawny.exe', () => {
    expect(defaultApp('darwin', '/r')).toBe(path.join('/r', 'release', 'mac-arm64', 'Tawny.app'));
    expect(defaultApp('linux', '/r')).toBe(path.join('/r', 'release', 'linux-unpacked'));
    expect(defaultApp('win32', '/r')).toBe(path.join('/r', 'release', 'win-unpacked'));
    expect(resourcesDir('/a/Tawny.app', 'darwin')).toBe(path.join('/a/Tawny.app', 'Contents', 'Resources'));
    expect(resourcesDir('/a/linux-unpacked', 'linux')).toBe(path.join('/a/linux-unpacked', 'resources'));
    expect(executableOf('/a/linux-unpacked', 'linux')).toBe(path.join('/a/linux-unpacked', 'tawny'));
    expect(executableOf('/a/win-unpacked', 'win32')).toBe(path.join('/a/win-unpacked', 'Tawny.exe'));
  });
});

const ACTION_SHA = /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/;
const usesOf = (wf: any) => Object.values(wf.jobs).flatMap((j: any) => (j.steps || []).map((s: any) => s.uses).filter(Boolean));

describe('release.yml: tag v* → 3 OS song song → GitHub Release draft', () => {
  it('chạy khi push tag v* hay bấm Run workflow (build thử); không chạy trên push branch hay PR', () => {
    expect(Object.keys(release.on).sort()).toEqual(['push', 'workflow_dispatch']);
    expect(release.on.push).toEqual({ tags: ['v*'] });
  });
  it('build thử (Run workflow) không publish: job publish và bước so tag chỉ chạy khi có tag', () => {
    expect(release.jobs.publish.if).toBe("github.ref_type == 'tag'");
    const tagCheck = release.jobs.build.steps.find((s: any) => s.name === 'Tag matches package.json version');
    expect(tagCheck.if).toBe("github.ref_type == 'tag'");
  });
  it('kiểm AppImage không mang package-type=deb (electron-updater sẽ chọn sai DebUpdater)', () => {
    const step = release.jobs.build.steps.find((s: any) => /appimage-extract/.test(s.run || ''));
    expect(step.if).toBe("runner.os == 'Linux'");
    expect(step.run).toContain('package-type');
  });
  it('quyền tối thiểu: mặc định không có quyền, contents: write chỉ ở job publish', () => {
    expect(release.permissions).toEqual({});
    for (const [name, job] of Object.entries<any>(release.jobs)) {
      if (name === 'publish') expect(job.permissions).toEqual({ 'contents': 'write' });
      else expect(JSON.stringify(job.permissions || {})).not.toMatch(/write/);
    }
  });
  it('mọi action ghim theo SHA commit', () => {
    const uses = usesOf(release);
    expect(uses.length).toBeGreaterThan(3);
    for (const u of uses) expect(u, u).toMatch(ACTION_SHA);
  });
  it('build song song trên macOS, Linux, Windows; publish chờ cả ba', () => {
    const oses = release.jobs.build.strategy.matrix.include.map((m: any) => m.os);
    expect(oses).toHaveLength(3);
    expect(oses.some((o: string) => o.startsWith('macos'))).toBe(true);
    expect(oses).toContain('ubuntu-22.04');
    expect(oses).toContain('windows-latest');
    expect(release.jobs.publish.needs).toBe('build');
  });
  it('tạo release draft; secret duy nhất ngoài GITHUB_TOKEN là khoá ký latest-mac.yml, chỉ ở env của bước ký', () => {
    const text = read('.github/workflows/release.yml');
    const create = release.jobs.publish.steps.find((s: any) => /gh release create/.test(s.run || ''));
    expect(create.run).toContain('--draft');
    expect(create.env).toEqual({ GH_TOKEN: '${{ github.token }}' });
    expect(text.match(/secrets\.[A-Za-z_]+/g)).toEqual(['secrets.TAWNY_UPDATE_SIGNING_KEY']);
    const steps = release.jobs.publish.steps;
    const signIdx = steps.findIndex((s: any) => s.name === 'Sign latest-mac.yml');
    expect(steps[signIdx].env).toEqual({ TAWNY_UPDATE_SIGNING_KEY: '${{ secrets.TAWNY_UPDATE_SIGNING_KEY }}' });
    expect(steps[signIdx].run).toBe('node scripts/sign-update-feed.mjs dist/latest-mac.yml');
    // Không ở env của workflow hay job: bước khác (Demo video, gh release create) không thấy khoá
    expect(JSON.stringify(release.env || {})).not.toMatch(/secrets/);
    for (const job of Object.values<any>(release.jobs)) expect(JSON.stringify(job.env || {})).not.toMatch(/secrets/);
    // Ký sau khi kiểm đủ file, trước SHA256SUMS.txt và trước khi tạo release (để .sig được tải lên)
    const idx = (re: RegExp) => steps.findIndex((s: any) => re.test(s.run || ''));
    expect(signIdx).toBeGreaterThan(idx(/latest-mac\.yml latest-linux\.yml/));
    expect(signIdx).toBeLessThan(idx(/sha256sum/));
    expect(signIdx).toBeLessThan(idx(/gh release create/));
    // electron-builder không tự publish (sẽ cần token và bỏ qua bước draft của workflow)
    expect(text).toMatch(/electron-builder \$\{\{ matrix\.builder \}\} --publish never/);
  });
  it('đính kèm DMG, AppImage, deb, exe, latest*.yml, .blockmap và SHA256SUMS.txt', () => {
    const upload = release.jobs.build.steps.find((s: any) => /upload-artifact/.test(s.uses || ''));
    const paths = upload.with.path.trim().split('\n').map((l: string) => l.trim());
    for (const p of ['release/*.dmg', 'release/*.AppImage', 'release/*.deb', 'release/*.exe', 'release/*.blockmap', 'release/latest*.yml']) expect(paths).toContain(p);
    const check = release.jobs.publish.steps.find((s: any) => /latest-mac\.yml/.test(s.run || ''));
    for (const f of ['latest.yml', 'latest-mac.yml', 'latest-linux.yml', '*.blockmap']) expect(check.run).toContain(f);
    const steps = release.jobs.publish.steps.map((s: any) => s.run || '').join('\n');
    expect(steps).toMatch(/sha256sum -- \* > SHA256SUMS\.txt/);
    expect(steps).toMatch(/gh release create "\$GITHUB_REF_NAME" dist\/\*/);
  });
  it('ghi chú lấy từ CHANGELOG.md mục của phiên bản; tag phải khớp version trong package.json', () => {
    const runs = release.jobs.build.steps.map((s: any) => s.run || '').join('\n');
    expect(runs).toContain('node scripts/release-notes.mjs "$tag"');
    expect(runs).toContain('tag="$GITHUB_REF_NAME"');
    expect(runs).toContain("require('./package.json').version");
    expect(release.jobs.publish.steps.map((s: any) => s.run || '').join('\n')).toContain('--notes-file notes.md');
  });
  it('whisper.cpp build từ mã nguồn, không tải model whisper trên OS nào (#56), kiểm bản đóng gói trước khi tải lên', () => {
    expect(release.env.WHISPER_MODEL).toBe('none');
    expect(read('scripts/fetch-whisper.sh')).toMatch(/if \[ "\$WHISPER_MODEL" = none \]; then/);
    const runs = release.jobs.build.steps.map((s: any) => s.run || '').join('\n');
    for (const c of ['bash scripts/fetch-whisper.sh', 'bash scripts/fetch-llama.sh', 'node scripts/whisper-bundle.mjs', 'node scripts/fetch-diarize.mjs', 'node scripts/whisper-bundle.mjs --check-app', 'node scripts/fetch-diarize.mjs --check-app', 'check-packaged-launch.mjs']) expect(runs).toContain(c);
    expect(read('scripts/fetch-whisper.sh')).toContain('WHISPER_TAG="${WHISPER_TAG:-v1.7.6}"');
  });
  it('whisper.cpp không tối ưu theo CPU máy build trên OS nào (bản cài chạy trên máy khác; macos-15 còn lỗi i8mm)', () => {
    const sh = read('scripts/fetch-whisper.sh');
    const mac = sh.slice(sh.indexOf('if [ "$OS" = mac ]'), sh.indexOf('\nelse', sh.indexOf('if [ "$OS" = mac ]')));
    expect(mac).toContain('-DGGML_NATIVE=OFF');
    expect(mac).toMatch(/-DGGML_CPU_ARM_ARCH=armv8\.2-a\+dotprod/);
    const other = sh.slice(sh.indexOf('\nelse', sh.indexOf('if [ "$OS" = mac ]')));
    expect(other).toContain('-DGGML_NATIVE=OFF');
  });
});

describe('#322: link tải cố định Tawny-mac-arm64.dmg và một chuỗi bước cài ở mọi nơi', () => {
  const FIXED = 'Tawny-mac-arm64.dmg';
  const url = `https://github.com/${builder.publish.owner}/${builder.publish.repo}/releases/latest/download/${FIXED}`;
  const steps: any[] = release.jobs.publish.steps;
  const at = (re: RegExp) => steps.findIndex(s => re.test(s.run || ''));
  const copy = at(/^cp /), sums = at(/sha256sum/);
  /** Chạy đúng lệnh trong workflow bằng bash -e như runner; máy không có sha256sum thì dùng shasum (cùng định dạng) */
  const run = (dir: string, i: number) => execFileSync('bash', ['-e', '-c', `command -v sha256sum > /dev/null || sha256sum() { shasum -a 256 "$@"; }\n${steps[i].run}`], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  const inDist = (files: Record<string, string>, fn: (dir: string) => void) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tawny-dist-'));
    try { for (const [f, body] of Object.entries(files)) writeFileSync(path.join(dir, f), body); fn(dir); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const DIST = { 'Tawny-9.8.7-mac-arm64.dmg': 'dmg bytes', 'Tawny-9.8.7-mac-arm64.dmg.blockmap': 'map', 'Tawny-9.8.7-mac-arm64.zip': 'zip bytes', 'latest-mac.yml': 'path: Tawny-9.8.7-mac-arm64.zip\n' };

  it('bản phát hành có file tên cố định, cùng byte với DMG có phiên bản, có dòng trong SHA256SUMS.txt; file cũ không đổi', () => {
    expect(copy).toBeGreaterThan(at(/latest-mac\.yml latest-linux\.yml/));
    expect(copy).toBeLessThan(sums);
    expect(sums).toBeLessThan(at(/gh release create "\$GITHUB_REF_NAME" dist\/\*/));
    for (const i of [copy, sums]) { expect(steps[i]['working-directory']).toBe('dist'); expect(steps[i].if).toBeUndefined(); expect(steps[i]['continue-on-error']).toBeUndefined(); }
    inDist(DIST, dir => {
      run(dir, copy);
      run(dir, sums);
      expect(readdirSync(dir).sort()).toEqual([...Object.keys(DIST), FIXED, 'SHA256SUMS.txt'].sort());
      expect(readFileSync(path.join(dir, FIXED), 'utf8')).toBe('dmg bytes');
      for (const [f, body] of Object.entries(DIST)) expect(readFileSync(path.join(dir, f), 'utf8'), f).toBe(body);
      const hash = new Map(readFileSync(path.join(dir, 'SHA256SUMS.txt'), 'utf8').trim().split('\n').map(l => l.split(/\s+\*?/).reverse() as [string, string]));
      expect(hash.get(FIXED)).toMatch(/^[0-9a-f]{64}$/);
      expect(hash.get(FIXED)).toBe(hash.get('Tawny-9.8.7-mac-arm64.dmg'));
    });
  });
  it('thiếu DMG hay có hai DMG: bước chép báo lỗi, không tạo release', () => {
    inDist({ 'latest-mac.yml': 'x' }, dir => expect(() => run(dir, copy)).toThrow());
    inDist({ ...DIST, 'Tawny-9.8.6-mac-arm64.dmg': 'old' }, dir => expect(() => run(dir, copy)).toThrow());
  });

  /** Phần nói cách cài trên macOS, bỏ dấu ** và ` để so chữ */
  const part = (text: string, from: string, to: string) => {
    const a = text.indexOf(from), b = text.indexOf(to, a + from.length);
    expect(a, from).toBeGreaterThan(-1);
    expect(b, to).toBeGreaterThan(a);
    return text.slice(a, b).replace(/[*`]/g, '');
  };
  const inOrder = (text: string, words: string[]) => {
    let i = 0;
    for (const w of words) { const n = text.indexOf(w, i); expect(n, w).toBeGreaterThan(-1); i = n + w.length; }
  };
  const EN = [FIXED, 'drag Tawny to Applications', '“Tawny” Not Opened', 'Click Done, not Move to Trash', 'System Settings › Privacy & Security', 'Security', 'Open Anyway', 'Open Anyway', 'password'];
  const VI = [FIXED, 'kéo', 'Ứng dụng', '“Tawny” chưa được mở', 'Xong', 'Chuyển vào Thùng rác', 'Cài đặt hệ thống', 'Quyền riêng tư & Bảo mật', 'Bảo mật', 'Vẫn mở', 'Vẫn mở', 'mật khẩu'];
  const PLACES: [string, string, string[]][] = [
    ['README.md', part(read('README.md'), '### macOS', '\n### '), EN],
    ['docs/user-guide.md', part(read('docs/user-guide.md'), '\n## Install\n', '\n## '), EN],
    ['INSTALL_NOTES', part(INSTALL_NOTES, '- **macOS', '\n- **Windows'), EN],
    ['docs/install.md', part(read('docs/install.md'), '\n## Cài và mở Tawny\n', '\n## '), VI],
    ['docs/huong-dan-su-dung.md', part(read('docs/huong-dan-su-dung.md'), '\n## Cài app\n', '\n## '), VI],
  ];
  it.each(PLACES)('%s: đủ các bước, đúng thứ tự, đúng tên nút macOS; không chỉ cách chuột phải › Open (macOS 15 đã bỏ)', (_f, text, words) => {
    inOrder(text, words);
    expect(text).not.toMatch(/right-click|control-click|chuột phải/i);
  });
  it('README, hai hướng dẫn và trang cài đặt dùng đúng link tải; README và ghi chú phát hành dẫn tới trang cài đặt', () => {
    for (const f of ['README.md', 'docs/user-guide.md', 'docs/huong-dan-su-dung.md', 'docs/install.md']) expect(read(f), f).toContain(`](${url})`);
    // Link tới trang cài đặt nằm trước đoạn đầu của README
    expect(read('README.md').split('\n').slice(0, 4).join('\n')).toContain('](docs/install.md)');
    expect(INSTALL_NOTES).toContain(`https://github.com/${builder.publish.owner}/${builder.publish.repo}/blob/main/docs/install.md`);
  });
});

describe('release-notes.mjs', () => {
  const CHANGELOG = '# Changelog\n\n## [Unreleased]\n\n- x\n\n## [0.2.0]\n\n### Added\n\n- Linux\n\n## [0.1.0]\n\n- first\n';
  it('lấy đúng mục của phiên bản, dừng ở mục kế tiếp', () => {
    expect(changelogSection(CHANGELOG, 'v0.2.0')).toBe('### Added\n\n- Linux');
    expect(changelogSection(CHANGELOG, '0.1.0')).toBe('- first');
    expect(changelogSection(CHANGELOG, 'v0.3.0')).toBe('');
    expect(changelogSection(CHANGELOG, 'v0.2')).toBe('');
  });
  it('thêm cách mở bản chưa ký trên macOS và Windows; thiếu mục thì báo lỗi', () => {
    const notes = releaseNotes(CHANGELOG, 'v0.2.0');
    expect(notes).toContain('- Linux');
    expect(notes).toContain('ad-hoc signed and not notarised');
    expect(notes).toContain('More info');
    expect(notes).toContain('Tawny-0.2.0-win-x64.exe');
    expect(() => releaseNotes(CHANGELOG, 'v9.9.9')).toThrow(/no section/);
  });
  it('CHANGELOG.md thật có mục cho version trong package.json', () => {
    expect(changelogSection(read('CHANGELOG.md'), pkg.version)).not.toBe('');
  });
  it('mục của version hiện tại nói đúng bản sắp phát hành: tên Tawny, đủ 3 OS (review #111: ghi chú cũ nói "chỉ Mac, tên Tawny")', () => {
    const sec = changelogSection(read('CHANGELOG.md'), pkg.version);
    for (const w of ['Tawny', 'macOS', 'Windows', 'Linux']) expect(sec, w).toContain(w);
    // CHANGELOG nằm ngoài guard tên cũ (mục cũ giữ nguyên), nên mục của bản sắp phát hành tự kiểm; chuỗi ghép từ mảnh
    expect(sec).not.toMatch(new RegExp('C' + 'ú Nốt'));
  });
});

describe('ci.yml: package-smoke trên 3 OS', () => {
  const job = ci.jobs['package-smoke'];
  it('ma trận macOS, ubuntu-22.04, windows-latest; build --dir rồi chạy check-packaged-launch', () => {
    expect(job.strategy.matrix.os).toHaveLength(3);
    expect(job.strategy.matrix.os).toEqual(expect.arrayContaining(['ubuntu-22.04', 'windows-latest']));
    expect(job.strategy.matrix.os.some((o: string) => o.startsWith('macos'))).toBe(true);
    const runs = job.steps.map((s: any) => s.run || '').join('\n');
    expect(runs).toContain('npx electron-builder --dir $target --publish never');
    expect(runs).toContain('xvfb-run -a node scripts/check-packaged-launch.mjs');
    for (const u of job.steps.map((s: any) => s.uses).filter(Boolean)) expect(u).toMatch(ACTION_SHA);
  });
  it('chạy khi push main hoặc PR đổi electron/**, scripts/**, electron-builder.yml, package*.json', () => {
    expect(job.needs).toBe('changes');
    expect(job.if).toBe("needs.changes.outputs.package == 'true'");
    const out = ci.jobs.changes.outputs.package;
    expect(out).toContain("github.event_name != 'pull_request'");
    const filter = ci.jobs.changes.steps.find((s: any) => s.id === 'package');
    const paths = yaml.load(filter.with.filters) as any;
    expect(paths.package).toEqual(['electron/**', 'scripts/**', 'electron-builder.yml', 'package.json', 'package-lock.json']);
    expect(ci.on.push.branches).toEqual(['main']);
  });
});

describe('preload: API cần tawny-helper chỉ có trên macOS', () => {
  it('sysAudio, calendar, meetingDetect nằm sau IS_MAC; diarize, updates có trên mọi OS', () => {
    const pre = read('electron/preload.ts');
    expect(pre).toContain("const IS_MAC = process.platform === 'darwin';");
    for (const api of ['sysAudio', 'calendar', 'meetingDetect']) expect(pre, api).toMatch(new RegExp(`\\.\\.\\.\\(IS_MAC \\? \\{ ${api}: \\{`));
    for (const api of ['diarize', 'updates']) expect(pre, api).toMatch(new RegExp(`\\n  ${api}: \\{`));
  });
});

describe('chữ UI của phần cập nhật gom ở src/i18n', () => {
  it('src/desktop/updates.ts không có chữ hiển thị viết tay', () => {
    const src = read('src/desktop/updates.ts');
    // Chữ nằm ở vùng "updates" của từ điển (src/i18n/en/updates.ts, src/i18n/vi/updates.ts), gọi qua t('updates.…')
    expect(src).not.toMatch(/>(Restart|Download|Check now|Updates)</);
    expect(src).not.toMatch(/['"`](Restart to update|Check now|Download)['"`]/);
    expect(src).toMatch(/t\('updates\.checkNow'\)/);
    for (const l of ['en', 'vi']) expect(readdirSync(path.join(ROOT, 'src', 'i18n', l)), l).toContain('updates.ts');
  });
});
