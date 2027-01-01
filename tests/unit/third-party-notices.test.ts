// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundled, productionPackages, renderNotices, withoutLockedVersions } from '../../scripts/third-party-notices.mjs';

/* Licence files for going public (#60, #94): the project's own LICENSE, and THIRD_PARTY_NOTICES.md kept in step with
   package-lock.json and with what the fetch scripts download. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
const notices = read('THIRD_PARTY_NOTICES.md');

/** Scripts that download something the packaged app ships. */
const FETCH_SCRIPTS = ['scripts/fetch-whisper.sh', 'scripts/fetch-llama.sh', 'scripts/fetch-diarize.mjs', 'scripts/whisper-dev.mjs', 'scripts/whisper-dev-env.mjs'];

/** Download URLs in a script, cut before the first shell or template variable (`${…}`, `$VAR`). */
export function downloadUrls(src: string): string[] {
  return [...src.matchAll(/https:\/\/(?:huggingface\.co|github\.com|modelscope\.cn)\/[^\s'"`)]+/g)]
    .map(m => m[0].split('$')[0]);
}
/** A URL cut at a variable must still name the org and repo (https://host/org/repo/), or it matches every entry of that host. */
export const tooShort = (u: string) => !/^https:\/\/[^/]+\/[^/]+\/[^/$]+/.test(u);
/** File names of models and archives in a script: ggml-*.bin, *.onnx, *.tar.bz2. */
function artefacts(src: string): string[] {
  return [...new Set([...src.matchAll(/[\w.-]+\.(?:onnx|tar\.bz2)|ggml-[\w.-]+\.bin/g)].map(m => m[0]))];
}

describe('LICENSE', () => {
  it('is the Apache License 2.0 with the project copyright', () => {
    const t = read('LICENSE');
    expect(t).toMatch(/^\s+Apache License\n\s+Version 2\.0, January 2004\n/);
    expect(t).toContain('END OF TERMS AND CONDITIONS');
    expect(t).toContain('Copyright 2026 Quang Phung');
    expect(t).not.toContain('\r');
  });

  it('package.json says the same licence', () => {
    expect(JSON.parse(read('package.json')).license).toBe('Apache-2.0');
  });

  it('NOTICE names the project and its copyright', () => {
    const t = read('NOTICE');
    expect(t).toMatch(/^Tawny\nCopyright 2026 Quang Phung\n/);
    expect(t).toContain('THIRD_PARTY_NOTICES.md');
  });
});

describe('THIRD_PARTY_NOTICES.md', () => {
  it('is what npm run notices writes now, apart from locked versions (re-run it after adding a dependency or changing fetch scripts)', () => {
    expect(withoutLockedVersions(notices)).toBe(withoutLockedVersions(renderNotices()));
  });

  it('a version bump of an npm package or Electron does not count; a package, a licence or a hand-kept version does', () => {
    const now = renderNotices(); const same = (t: string) => withoutLockedVersions(t) === withoutLockedVersions(now);
    const edit = (from: string | RegExp, to: string) => { const t = now.replace(from, to); expect(t, String(from)).not.toBe(now); return t; };
    const electron = JSON.parse(read('package-lock.json')).packages['node_modules/electron'].version as string;
    expect(same(now.replaceAll(electron, '99.0.0'))).toBe(true);
    for (const p of productionPackages()) {
      const bumped = edit(`### ${p.name}@${p.version}`, `### ${p.name}@99.1.0-beta.2`).replace(`| npm: \`${p.name}\` | ${p.version} |`, `| npm: \`${p.name}\` | 99.1.0-beta.2 |`);
      expect(same(bumped), p.name).toBe(true);
    }
    const first = productionPackages()[0]!;
    expect(same(edit(`### ${first.name}@`, '### other-package@'))).toBe(false);
    expect(same(edit(`| ${first.version} | ${first.license} |`, `| ${first.version} | GPL-3.0 |`))).toBe(false);
    expect(same(edit('Copyright (c) Electron contributors', 'Copyright (c) Someone'))).toBe(false);
    for (const c of bundled().filter(c => !c.name.startsWith('Electron'))) expect(same(edit(`| ${c.name} | ${c.version} |`, `| ${c.name} | v0 |`)), c.name).toBe(false);
  });

  it('every path to a package writes the notices first: electron:build runs npm run notices, and dist:* and the workflows run electron:build before electron-builder', () => {
    const scripts: Record<string, string> = JSON.parse(read('package.json')).scripts;
    expect(scripts['electron:build']).toMatch(/^npm run notices && /);
    const paths = [...Object.keys(scripts).filter(k => k.startsWith('dist:')).map(k => [k, scripts[k]!] as const), ...['ci.yml', 'release.yml'].map(f => [f, read(`.github/workflows/${f}`).replace(/^\s*#.*$/gm, '')] as const)];
    expect(paths.length).toBe(5);
    for (const [name, text] of paths) {
      const pack = text.search(/electron-builder (?:--|\$)/); const build = text.indexOf('npm run electron:build');
      expect(pack, name).toBeGreaterThan(0); expect(build, name).toBeGreaterThan(0); expect(build, name).toBeLessThan(pack);
    }
  });

  it('lists every production package of package-lock.json with its version and licence', () => {
    const lock = JSON.parse(read('package-lock.json'));
    const pkgs = productionPackages(lock);
    expect(pkgs.map(p => p.name)).toEqual(expect.arrayContaining(Object.keys(JSON.parse(read('package.json')).dependencies)));
    // The packed file (check-packaged-launch.mjs compares it with this text) has the versions; the committed copy has every package and licence
    const packed = renderNotices();
    for (const p of pkgs) {
      expect(packed).toContain(`### ${p.name}@${p.version}`);
      expect(packed).toContain(`| npm: \`${p.name}\` | ${p.version} | ${p.license} |`);
      expect(withoutLockedVersions(notices)).toContain(`### ${p.name}@*`);
      expect(withoutLockedVersions(notices)).toContain(`| npm: \`${p.name}\` | * | ${p.license} |`);
    }
  });

  it('leaves dev packages out', () => {
    const lock = JSON.parse(read('package-lock.json'));
    const names = productionPackages(lock).map(p => p.name);
    expect(names).not.toContain('electron');
    expect(names).not.toContain('vitest');
  });

  for (const script of FETCH_SCRIPTS) {
    it(`covers every model, archive and download URL in ${script}`, () => {
      const src = read(script);
      const urls = downloadUrls(src);
      const files = artefacts(src);
      expect(urls.length + files.length).toBeGreaterThan(0);
      const covered = bundled().flatMap(c => [...c.urls, ...c.files, c.source]);
      for (const u of urls) {
        expect(tooShort(u), `${script}: ${u} is built from variables; add the full URL to BUNDLED.urls by hand`).toBe(false);
        expect(covered.some(c => c.startsWith(u) || u.startsWith(c)), `${script}: ${u} is not in BUNDLED`).toBe(true);
      }
      // Every whisper model the scripts know is a ggml conversion from the same MIT repository: one entry covers them.
      for (const f of files.filter(f => !/^ggml-(tiny|base|small|medium|large)/.test(f))) {
        expect(notices, `${script}: ${f} is not in THIRD_PARTY_NOTICES.md`).toContain(f);
      }
    });
  }

  it('the URL scanner finds URLs, cuts at variables and flags host-only prefixes', () => {
    expect(downloadUrls('curl -o x "https://huggingface.co/ggml-org/whisper-vad/resolve/main/$VAD_MODEL"')).toEqual(['https://huggingface.co/ggml-org/whisper-vad/resolve/main/']);
    expect(downloadUrls('url: `https://github.com/k2-fsa/sherpa-onnx/releases/download/${v}/x.tar.bz2`')).toEqual(['https://github.com/k2-fsa/sherpa-onnx/releases/download/']);
    expect(tooShort('https://huggingface.co/')).toBe(true);
    expect(tooShort('https://huggingface.co/ggml-org/whisper-vad/')).toBe(false);
    expect(tooShort('https://github.com/ggml-org/whisper.cpp.git')).toBe(false);
    expect(tooShort('https://huggingface.co/ggml-org/')).toBe(true);
    expect(artefacts("a ggml-small-q5_1.bin b model.onnx c sherpa.tar.bz2")).toEqual(['ggml-small-q5_1.bin', 'model.onnx', 'sherpa.tar.bz2']);
  });

  it('covers every whisper model the app can download (#56: none ship in the installer)', () => {
    const catalog = [...readFileSync(path.join(ROOT, 'electron/whisper-models.ts'), 'utf8').matchAll(/'(ggml-[\w.-]+\.bin)'/g)].map(m => m[1]);
    expect(catalog.length).toBeGreaterThanOrEqual(6);
    for (const f of catalog) expect(notices, f).toContain(`\`${f}\``);
    expect(notices).toContain('Release builds ship no speech model.');
  });

  it('covers the translation model the app can download (#287)', () => {
    const src = read('electron/whisper-models.ts'); const url = /https:\/\/huggingface\.co\/tencent\/[^\s'"`]+/.exec(src)![0];
    const entry = bundled().find(c => c.name.startsWith('Hy-MT3'))!; expect(url.startsWith(entry.urls[0]!)).toBe(true); expect(src).toContain(entry.files[0]!); expect(notices).toContain(entry.files[0]!);
  });

  it('carries the licence texts the listed licences ask for', () => {
    expect(notices).toContain('Permission is hereby granted, free of charge');
    expect(notices).toContain('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION');
    expect(notices).toContain('SIL OPEN FONT LICENSE Version 1.1');
    expect(notices).toContain('Zero-Clause BSD');
    for (const c of bundled()) expect(c.copyright.length, c.name).toBeGreaterThan(0);
  });

  it('every bundled component uses a permissive licence', () => {
    // Python-2.0 (PSF License, OSI-approved permissive): argparse 2 via electron-updater → js-yaml 4.
    // PSF-2.0 (the PSF section of Python-2.0 on its own, permissive): argparse 3 via js-yaml 5.
    // BlueOak-1.0.0 (Blue Oak Model License, permissive): sax via electron-updater → builder-util-runtime.
    // Unlicense (public-domain dedication, permissive): robust-predicates via mermaid → d3-delaunay.
    const PERMISSIVE = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'ISC', 'OFL-1.1', 'Python-2.0', 'PSF-2.0', 'BlueOak-1.0.0', 'Unlicense'];
    // SPDX "A OR B": the app takes the permissive option, e.g. dompurify (MPL-2.0 OR Apache-2.0) via mermaid is used under Apache-2.0.
    const ok = (l: string) => l.replace(/^\(|\)$/g, '').split(' OR ').some(x => PERMISSIVE.includes(x.trim()));
    for (const c of bundled()) expect(ok(c.license), `${c.name}: ${c.license}`).toBe(true);
    for (const p of productionPackages(JSON.parse(read('package-lock.json')))) expect(ok(p.license), `${p.name}: ${p.license}`).toBe(true);
  });
});
