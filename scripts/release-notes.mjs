// Ghi chú cho GitHub Release (.github/workflows/release.yml): mục của phiên bản trong CHANGELOG.md cộng cách cài bản chưa ký.
//   node scripts/release-notes.mjs v0.1.0 > notes.md
// Không có mục "## [0.1.0]" trong CHANGELOG.md thì dừng (exit 1): mỗi bản phát hành phải có ghi chú.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

/** Nội dung mục "## [version]" (hay "## version") đến trước mục "## " kế tiếp; rỗng nếu không có */
export function changelogSection(text, version) {
  const v = version.replace(/^v/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const head = new RegExp(`^## \\[?${v}\\]?(?:\\s.*)?$`, 'm');
  const m = head.exec(text);
  if (!m) return '';
  const rest = text.slice(m.index + m[0].length);
  const next = rest.search(/^## /m);
  return (next < 0 ? rest : rest.slice(0, next)).trim();
}

/** Cách mở bản chưa ký trên từng hệ điều hành (macOS ký ad-hoc, chưa notarize; Windows chưa ký) */
export const INSTALL_NOTES = `## Install

These builds are not signed with a paid certificate yet, so each system warns the first time you open them.

- **macOS (Apple Silicon):** for macOS 13 or later. The app is ad-hoc signed and not notarised, so macOS blocks the first launch. [Hướng dẫn cài bằng tiếng Việt](https://github.com/quangphung218/tawny/blob/main/docs/install.md)
  1. Download \`Tawny-<version>-mac-arm64.dmg\` (\`Tawny-mac-arm64.dmg\` is the same file).
  2. Open the file and drag Tawny to **Applications**.
  3. Open Tawny in **Applications**. macOS shows "“Tawny” Not Opened". Click **Done**, not **Move to Trash**. On macOS 13 and 14, the text is different: close the dialog, then do step 4.
  4. Open **System Settings › Privacy & Security** and scroll down to **Security**. Click **Open Anyway**. In the next dialog, click **Open Anyway** again. Enter your password.
- **Windows (x64):** run \`Tawny-<version>-win-x64.exe\`. The installer is not signed: when SmartScreen shows "Windows protected your PC", click **More info**, then **Run anyway**.
- **Linux (x64):** \`Tawny-<version>-linux-x64.AppImage\` runs without installing (\`chmod +x\` it first) and updates itself. \`Tawny-<version>-linux-x64.deb\` installs with \`sudo apt install ./Tawny-<version>-linux-x64.deb\`; the app tells you when a new version is out.

Check a download against \`SHA256SUMS.txt\`: \`shasum -a 256 -c SHA256SUMS.txt --ignore-missing\` (macOS, Linux) or \`Get-FileHash <file>\` (Windows PowerShell).

Updates: macOS, Windows and AppImage download new versions in the background and ask before restarting (never while recording). The .deb, and a Mac app that cannot replace itself, show a notice with a **Download** button. Turn checking off in Settings › Updates.`;

export function releaseNotes(text, tag) {
  const section = changelogSection(text, tag);
  if (!section) throw new Error(`CHANGELOG.md has no section "## [${tag.replace(/^v/, '')}]"`);
  return `${section}\n\n${INSTALL_NOTES.replaceAll('<version>', tag.replace(/^v/, ''))}\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const tag = process.argv[2] || '';
  if (!/^v\d+\.\d+\.\d+/.test(tag)) { console.error('Usage: node scripts/release-notes.mjs v<version>'); process.exit(1); }
  try { process.stdout.write(releaseNotes(readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'), tag)); }
  catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
}
