// Writes THIRD_PARTY_NOTICES.md: every third-party component the packaged app ships, with licence, source and copyright,
// plus the licence texts those licences ask us to pass on.
//   npm run notices            regenerate THIRD_PARTY_NOTICES.md
//   npm run notices -- --check exit 1 if THIRD_PARTY_NOTICES.md is out of date
// `npm run electron:build` runs it before electron-builder packs the file, and scripts/check-packaged-launch.mjs compares the packed
// copy with a fresh one: every release carries the exact versions. tests/unit/third-party-notices.test.ts compares the committed copy
// without the versions of npm packages and Electron, so a Dependabot PR that only changes versions stays green. A new package, a
// removed one or a changed licence text still makes the test fail.
// Two parts:
//   - npm packages: the main-process tree of `dependencies` and the renderer tree of what src/ imports (Vite bundles it), read
//     from package-lock.json (productionPackages), and their LICENSE files in node_modules.
//     Adding a dependency without re-running this script makes the unit test fail.
//   - binaries and models downloaded by scripts/fetch-whisper.sh, scripts/fetch-llama.sh, scripts/whisper-dev*.mjs and scripts/fetch-diarize.mjs, and
//     Electron itself: kept by hand in BUNDLED below. Licences checked at the source on 2026-12-03 (see each `checked` field).
//     The unit test fails when a fetch script names a model, archive or download URL that BUNDLED does not mention.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MODELS, SHERPA } from './fetch-diarize.mjs';
import { lockTree, rendererPackages } from './shipped-packages.mjs';
import { DEFAULT_DEV_MODEL, VAD_MODEL } from './whisper-dev-env.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const OUT = path.join(ROOT, 'THIRD_PARTY_NOTICES.md');

/** Revision of the translation model, as in TRANSLATE_MODEL (electron/whisper-models.ts) */
const TRANSLATE_REV = '02969629feae5b30a9c084179517a5de188f8862';

const read = file => readFileSync(path.join(ROOT, file), 'utf8');
const lock = () => JSON.parse(read('package-lock.json'));

/** whisper.cpp tag pinned in scripts/fetch-whisper.sh (whisper:dev builds the same tag). */
export function whisperTag() {
  const m = read('scripts/fetch-whisper.sh').match(/WHISPER_TAG="\$\{WHISPER_TAG:-([^}]+)\}"/);
  if (!m) throw new Error('WHISPER_TAG not found in scripts/fetch-whisper.sh');
  return m[1];
}

/** llama.cpp tag pinned in scripts/fetch-llama.sh. */
export function llamaTag() {
  const m = read('scripts/fetch-llama.sh').match(/^LLAMA_TAG="?(?:\$\{LLAMA_TAG:-)?(v[\d.]+)/m);
  if (!m) throw new Error('LLAMA_TAG not found in scripts/fetch-llama.sh');
  return m[1];
}

/** Version of a package as locked in package-lock.json (dev or not). */
function lockedVersion(name) {
  const v = lock().packages[`node_modules/${name}`]?.version;
  if (!v) throw new Error(`${name} is not in package-lock.json`);
  return v;
}

const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

/**
 * Components the packaged app ships that are not npm production packages. `files` and `urls` must cover what the fetch
 * scripts download (checked by the unit test). `where` is the path inside the macOS app bundle.
 */
export function bundled() {
  const tag = whisperTag();
  const llama = llamaTag();
  const electron = lockedVersion('electron');
  const segmentation = MODELS.find(m => m.file.startsWith('pyannote'));
  const embedding = MODELS.find(m => m.file.startsWith('3dspeaker'));
  if (!segmentation || !embedding) throw new Error('scripts/fetch-diarize.mjs MODELS changed: update BUNDLED in scripts/third-party-notices.mjs');
  return [
    {
      name: 'Electron (includes Chromium, Node.js and their third-party code)',
      version: electron,
      license: 'MIT',
      copyright: ['Copyright (c) Electron contributors', 'Copyright (c) 2013-2020 GitHub Inc.'],
      source: 'https://github.com/electron/electron',
      where: 'the whole application bundle (Electron Framework)',
      files: [],
      urls: [],
      checked: 'node_modules/electron/dist/LICENSE',
      note: 'Chromium and the libraries it bundles (including FFmpeg parts under LGPL-2.1, used as the dynamically loaded library that Electron ships) carry their own notices in `LICENSES.chromium.html`, which Electron distributes next to the app (`node_modules/electron/dist/LICENSES.chromium.html` in a source checkout).',
    },
    {
      name: 'whisper.cpp / ggml (`whisper-server`)',
      version: tag,
      license: 'MIT',
      copyright: ['Copyright (c) 2023-2024 The ggml authors'],
      source: 'https://github.com/ggml-org/whisper.cpp',
      where: 'Contents/Resources/whisper/bin/whisper-server',
      files: [],
      urls: ['https://github.com/ggml-org/whisper.cpp'],
      checked: `https://github.com/ggml-org/whisper.cpp/blob/${tag}/LICENSE`,
      note: '`whisper-server` is built from source and statically links code that whisper.cpp vendors: cpp-httplib (MIT, Copyright (c) 2025 Yuji Hirose), JSON for Modern C++ (MIT, Copyright (c) 2013-2022 Niels Lohmann), miniaudio (public domain or MIT-0, David Reid) and stb_vorbis (public domain or MIT, Copyright (c) 2017 Sean Barrett). The MIT notices of these libraries are the MIT text below with the copyright lines given here.',
    },
    {
      name: 'Whisper speech recognition models, ggml format',
      version: 'ggml conversion on huggingface.co/ggerganov/whisper.cpp',
      license: 'MIT',
      copyright: ['Copyright (c) 2022 OpenAI'],
      source: 'https://huggingface.co/ggerganov/whisper.cpp',
      where: 'not in the installer: downloaded in the app into <app data>/models/whisper/',
      // Danh mục model tải trong app (CATALOG ở electron/whisper-models.ts; tests/unit/third-party-notices.test.ts so)
      files: ['ggml-tiny.bin', 'ggml-base-q5_1.bin', DEFAULT_DEV_MODEL, 'ggml-medium-q5_0.bin', 'ggml-large-v3-turbo-q5_0.bin', 'ggml-large-v3-turbo.bin'],
      urls: ['https://huggingface.co/ggerganov/whisper.cpp/resolve/main/'],
      checked: 'https://huggingface.co/ggerganov/whisper.cpp (license: mit), https://github.com/openai/whisper/blob/main/LICENSE',
      note: `Release builds ship no speech model. The user picks one under AI models › Speech to text (\`${DEFAULT_DEV_MODEL}\` is recommended) and Tawny downloads it from the URL above, checked against a SHA-256 list.`,
    },
    {
      name: 'Silero VAD, ggml format',
      version: VAD_MODEL.replace(/^ggml-silero-(v[\d.]+)\.bin$/, '$1'),
      license: 'MIT',
      copyright: ['Copyright (c) 2020-present Silero Team'],
      source: 'https://huggingface.co/ggml-org/whisper-vad',
      where: `Contents/Resources/whisper/vad/${VAD_MODEL}`,
      files: [VAD_MODEL],
      urls: ['https://huggingface.co/ggml-org/whisper-vad/resolve/main/'],
      checked: 'https://huggingface.co/ggml-org/whisper-vad (license: mit), https://github.com/snakers4/silero-vad/blob/master/LICENSE',
    },
    {
      name: 'llama.cpp / ggml (`llama-server`)',
      version: llama,
      license: 'MIT',
      copyright: ['Copyright (c) 2023-2026 The ggml authors'],
      source: 'https://github.com/ggml-org/llama.cpp',
      where: 'Contents/Resources/llama/bin/llama-server',
      files: [],
      urls: ['https://github.com/ggml-org/llama.cpp'],
      checked: `https://github.com/ggml-org/llama.cpp/blob/${llama}/LICENSE`,
      note: '`llama-server` is built from source and statically links code that llama.cpp vendors: cpp-httplib (MIT, Copyright (c) 2017 yhirose), JSON for Modern C++ (MIT, Copyright (c) 2013-2025 Niels Lohmann), Wuffs (MIT or Apache-2.0, Copyright 2023 The Wuffs Authors), rotate-bits (MIT, Copyright (c) 2021 William Casarin), miniaudio (public domain or MIT-0, David Reid), and public domain SHA-1 (Steve Reid) and SHA-256 (Igor Pavlov) code. The MIT notices of these libraries are the MIT text below with the copyright lines given here.',
    },
    {
      name: 'Hy-MT3 1.8B translation model, GGUF format',
      version: `commit ${TRANSLATE_REV.slice(0, 7)}`,
      license: 'Apache-2.0',
      copyright: ['Copyright (C) Tencent'],
      source: 'https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF',
      where: 'not in the installer: downloaded in the app into <app data>/models/translate/',
      // TRANSLATE_MODEL ở electron/whisper-models.ts; tests/unit/third-party-notices.test.ts so
      files: ['Hy-MT3-1.8B-Q4_K_M.gguf'],
      urls: [`https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/resolve/${TRANSLATE_REV}/`],
      checked: 'https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF (license: apache-2.0)',
      note: 'Used unmodified. The user downloads it when they turn on live translation, checked against a SHA-256 list.',
    },
    {
      name: 'sherpa-onnx (`sherpa-onnx-offline-speaker-diarization` and its libraries)',
      version: SHERPA.version,
      license: 'Apache-2.0',
      copyright: ['Copyright the sherpa-onnx authors (k2-fsa)'],
      source: 'https://github.com/k2-fsa/sherpa-onnx',
      where: 'Contents/Resources/diarize/bin/',
      files: [SHERPA.file],
      urls: [SHERPA.url],
      checked: 'https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE (no NOTICE file in the repository)',
      note: 'Used unmodified, as published on the project\'s GitHub release. The release archive has no NOTICE file. `voice-embed` in the same folder is Tawny code linked with the sherpa-onnx C API library.',
    },
    {
      name: 'ONNX Runtime (`libonnxruntime.dylib`, shipped inside the sherpa-onnx release)',
      version: `as bundled with sherpa-onnx ${SHERPA.version}`,
      license: 'MIT',
      copyright: ['Copyright (c) Microsoft Corporation'],
      source: 'https://github.com/microsoft/onnxruntime',
      where: 'Contents/Resources/diarize/bin/libonnxruntime.dylib',
      files: ['libonnxruntime.dylib'],
      urls: [],
      checked: 'https://github.com/microsoft/onnxruntime/blob/main/LICENSE',
    },
    {
      name: 'pyannote segmentation-3.0 (sherpa-onnx export)',
      version: `commit ${segmentation.url.match(/resolve\/([0-9a-f]{7})/)?.[1]}`,
      license: 'MIT',
      copyright: ['Copyright (c) 2022 CNRS'],
      source: 'https://huggingface.co/pyannote/segmentation-3.0',
      where: `not in the installer: downloaded in the app into <app data>/models/diarize/${segmentation.file}`,
      files: [segmentation.file],
      urls: [segmentation.url],
      checked: 'https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/blob/main/LICENSE, https://huggingface.co/pyannote/segmentation-3.0 (license: mit)',
    },
    {
      name: '3D-Speaker CAM++ speaker embedding (speech_campplus_sv_en_voxceleb_16k, sherpa-onnx export)',
      version: `commit ${embedding.url.match(/resolve\/([0-9a-f]{7})/)?.[1]}`,
      license: 'Apache-2.0',
      copyright: ['Copyright the 3D-Speaker authors (modelscope/3D-Speaker)'],
      source: 'https://modelscope.cn/models/iic/speech_campplus_sv_en_voxceleb_16k',
      where: `not in the installer: downloaded in the app into <app data>/models/diarize/${embedding.file}`,
      files: [embedding.file],
      urls: [embedding.url],
      checked: 'ModelScope API for iic/speech_campplus_sv_en_voxceleb_16k (License: Apache License 2.0), https://github.com/modelscope/3D-Speaker/blob/main/LICENSE',
      note: 'The mirror on huggingface.co/csukuangfj/speaker-embedding-models states no licence; the licence above is the one of the original model on ModelScope.',
    },
  ];
}

/** Packages whose package.json declares no licence (so package-lock.json has none): the licence of their LICENSE file. */
const LICENSE_OF = {
  // mermaid dependency; node_modules/khroma/license is the MIT License text
  'node_modules/khroma': 'MIT',
};

/**
 * npm packages the app ships (scripts/shipped-packages.mjs, #141): the dependency tree of package.json `dependencies`, which
 * electron-builder copies into app.asar/node_modules for the main process, plus the tree of every package src/ imports, which
 * Vite bundles into dist/assets (these are devDependencies, so the lockfile marks them dev). The root project is excluded.
 */
export function productionPackages(lockJson = lock(), dependencies = Object.keys(JSON.parse(read('package.json')).dependencies || {}), renderer = rendererPackages()) {
  const main = new Set(lockTree(lockJson, dependencies));
  const bundle = new Set(lockTree(lockJson, renderer));
  return [...new Set([...main, ...bundle])]
    .filter(key => !lockJson.packages[key].link)
    .map(key => {
      const p = lockJson.packages[key];
      const where = main.has(key) && bundle.has(key) ? 'main process (`app.asar/node_modules`) and renderer bundle'
        : main.has(key) ? 'main process (`app.asar/node_modules`)' : 'renderer bundle (`dist/assets` in `app.asar`)';
      return { name: key.replace(/^.*node_modules\//, ''), version: p.version, license: p.license || LICENSE_OF[key] || 'UNKNOWN', dir: key, where };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Packages published without a LICENSE file: the licence their package.json declares, with the author as copyright holder. */
const MIT_TERMS = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const MANUAL_LICENSES = {
  // electron-updater dependency; package.json: "license": "MIT", "author": "Vladimir Krivosheev"
  'node_modules/lazy-val': `MIT License\n\nCopyright (c) Vladimir Krivosheev\n\n${MIT_TERMS}`,
  // mermaid dependency; package.json: "license": "MIT", "author": "Wilson Page"
  'node_modules/fastdom': `MIT License\n\nCopyright (c) Wilson Page\n\n${MIT_TERMS}`,
  // fastdom dependency; package.json: "license": "MIT", "author": "Wilson Page"
  'node_modules/strictdom': `MIT License\n\nCopyright (c) Wilson Page\n\n${MIT_TERMS}`,
};

function licenseFile(dir) {
  const abs = path.join(ROOT, dir);
  if (!existsSync(abs)) throw new Error(`${dir} is missing: run npm install before npm run notices`);
  if (MANUAL_LICENSES[dir]) return MANUAL_LICENSES[dir];
  const f = readdirSync(abs).filter(n => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(n)).sort()[0];
  if (!f) throw new Error(`${dir} has no LICENSE file: add its licence text to scripts/third-party-notices.mjs by hand`);
  return readFileSync(path.join(abs, f), 'utf8').replace(/\r\n/g, '\n').trim();
}

function repoOf(dir) {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, dir, 'package.json'), 'utf8'));
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || pkg.homepage || '';
  return repo.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://');
}

/** Apache-2.0 terms (without the appendix) from the project's own LICENSE file. */
function apacheText() {
  const t = read('LICENSE');
  const end = t.indexOf('END OF TERMS AND CONDITIONS');
  if (!t.includes('Apache License') || end < 0) throw new Error('LICENSE is not the Apache-2.0 text');
  return t.slice(0, end + 'END OF TERMS AND CONDITIONS'.length).trim();
}

/** The notices without the versions that package-lock.json sets: npm packages and Electron. The hand-kept binaries and models keep theirs. */
export const withoutLockedVersions = text => text
  .replace(/^(\| npm: `[^`\n]+` \| )[^|\n]+( \|)/gm, '$1*$2')
  .replace(/^(### (?:@[^/@\s]+\/)?[^/@\s]+@)\d\S*$/gm, '$1*')
  .replace(/^(\| Electron \([^|\n]+\| )[^|\n]+( \|)/m, '$1*$2')
  .replace(/^(### Electron \([^\n]+\n\n- Version: )\S+$/m, '$1*');

const fence = text => '```text\n' + text + '\n```';

export function renderNotices() {
  const parts = bundled();
  const npm = productionPackages().map(p => ({ ...p, repo: repoOf(p.dir), text: licenseFile(p.dir) }));
  const out = [];
  out.push(`<!-- Generated by scripts/third-party-notices.mjs (npm run notices). Do not edit by hand. -->

# Third-party notices

Tawny is licensed under the Apache License 2.0 (see [LICENSE](LICENSE) and [NOTICE](NOTICE)). The packaged app also ships the third-party components below. Each keeps its own licence; the full licence texts follow the list.

The native helper \`tawny-helper\` (\`native/tawny-helper/\`) is part of this project and only links Apple system frameworks.

## Summary

| Component | Version | Licence | Where in the app |
| --- | --- | --- | --- |`);
  for (const c of parts) out.push(`| ${c.name} | ${c.version} | ${c.license} | ${c.where} |`);
  for (const p of npm) out.push(`| npm: \`${p.name}\` | ${p.version} | ${p.license} | ${p.where} |`);

  out.push('\n## Binaries, models and Electron\n');
  for (const c of parts) {
    out.push(`### ${c.name}\n`);
    out.push(`- Version: ${c.version}`);
    out.push(`- Licence: ${c.license}`);
    out.push(`- Source: ${c.source}`);
    for (const u of c.urls) out.push(`- Downloaded from: ${u}`);
    for (const f of c.files) out.push(`- File: \`${f}\``);
    out.push(`- Licence checked at: ${c.checked}`);
    for (const line of c.copyright) out.push(`- ${line}`);
    if (c.note) out.push(`\n${c.note}`);
    out.push('');
  }

  out.push('## npm production packages\n');
  out.push('Generated from `package-lock.json`: the dependency tree of `dependencies` (main process, in `app.asar/node_modules`) and of every package `src/` imports (bundled by Vite into `dist/assets`). Licence text copied from each package.\n');
  for (const p of npm) {
    out.push(`### ${p.name}@${p.version}\n`);
    out.push(`- Licence: ${p.license}`);
    if (p.repo) out.push(`- Source: ${p.repo}`);
    out.push('');
    out.push(fence(p.text));
    out.push('');
  }

  out.push('## Licence texts\n');
  out.push('### MIT License\n');
  out.push('Applies to the components above marked MIT, each with its own copyright lines as listed:\n');
  for (const c of parts.filter(c => c.license === 'MIT')) out.push(`- ${c.name}: ${c.copyright.join('; ')}`);
  out.push('');
  out.push(fence(MIT_TEXT));
  out.push('');
  out.push('### Apache License 2.0\n');
  out.push('Applies to the components above marked Apache-2.0:\n');
  for (const c of parts.filter(c => c.license === 'Apache-2.0')) out.push(`- ${c.name}: ${c.copyright.join('; ')}`);
  out.push('');
  out.push(fence(apacheText()));
  out.push('');
  return out.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const text = renderNotices();
  if (process.argv.includes('--check')) {
    const cur = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
    if (cur !== text) {
      console.error('✗ THIRD_PARTY_NOTICES.md is out of date. Run: npm run notices');
      process.exit(1);
    }
    console.log('✓ THIRD_PARTY_NOTICES.md is up to date');
  } else {
    writeFileSync(OUT, text);
    console.log(`✓ wrote ${path.relative(ROOT, OUT)}`);
  }
}
