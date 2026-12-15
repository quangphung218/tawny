// @vitest-environment node
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';

/* Windows không có O_NOFOLLOW (#157): mở file sẽ đi theo symlink, nên inbox-core so ino của file vừa mở với lần quét trước. */
vi.mock('node:fs', async orig => { const fs = await orig<typeof import('node:fs')>(); return { ...fs, constants: { ...fs.constants, O_NOFOLLOW: undefined } }; });
import { Inbox, STABLE_MS } from '../../electron/inbox-core';

it('không có O_NOFOLLOW: file bị thay bằng symlink sau lần quét thì không đọc đích của link; file thường vẫn nhập', async () => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'tawny-inbox-win-'))); const dir = path.join(tmp, 'in'); mkdirSync(dir);
  let clock = Date.now(); const box = new Inbox({ storeFile: path.join(tmp, 'inbox.json'), now: () => clock });
  try {
    const out = path.join(tmp, 'out.m4a'); const f = path.join(dir, 'a.m4a'); writeFileSync(out, 'ab'); writeFileSync(f, 'ab'); writeFileSync(path.join(dir, 'b.m4a'), 'cd');
    await box.setDir(dir); await box.scan(); clock += STABLE_MS; await box.scan();
    unlinkSync(f); symlinkSync(out, f);
    expect(await box.next()).toMatchObject({ kind: 'file', name: 'b.m4a' }); expect(await box.next()).toMatchObject({ name: 'b.m4a' });
  } finally { await box.drop(); rmSync(tmp, { recursive: true, force: true }); }
});
