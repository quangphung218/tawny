# Contributing to Tawny

Thanks for helping. This page is for people who change the code or the docs of Tawny. It covers setup, the project rules, the checks, and the steps to get a pull request merged. By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs and ideas:** open an issue with the bug or feature template. Search existing issues first.
- **Security problems:** do not open an issue; follow [SECURITY.md](SECURITY.md).
- **Larger changes:** open an issue first to agree on the approach. The interface and behaviour follow the original spec in `docs/spec/` (prototype `docs/spec/index.html`). Discuss a feature outside the spec before you write code.

## Setup

Before you begin, install these tools:

- Node.js 22.12 or later 22.x, or 24.
- For the desktop app on macOS: Xcode Command Line Tools (`xcode-select --install`) and cmake (`brew install cmake`).

Then run these commands:

```bash
npm install
npx playwright install chromium
npm run whisper:dev     # once, for the desktop app: builds whisper.cpp and downloads a small model
npm run electron:dev    # desktop app with DevTools and live reload
npm run dev             # web build only, http://localhost:5173
```

Do not commit `resources/`, `release/`, `dist/`, `dist-electron/`, models, or downloaded binaries. Scripts make these files.

## Project rules

- **Prototype CSS stays verbatim.** `src/styles/{layout,tokens,components,screens,overrides}.css` are copied from `docs/spec/index.html`, and `tests/unit/prototype-source.test.ts` compares them. Put interface changes in `src/styles/states.css` or a new CSS file.
- **Do not edit `docs/spec/`.** It is the source of truth. Where the desktop app deliberately differs from the browser-based spec, document it in `docs/desktop.md`.
- **Record intentional differences from the prototype.** Add them to the ignore lists in `tests/e2e/parity.spec.ts`, with a reason. Do not change the app to match the prototype.
- **Never run `npm run extract:prototype`** on an existing checkout. It overwrites `index.html` and `src/styles/*.css`.
- **API keys never touch disk in plain text, logs or tests.** Keys live in the OS keychain; Electron specs use a fake keychain and a temporary `TAWNY_USER_DATA` folder.
- **Do not change the signing and publishing settings** in `electron-builder.yml` (`identity: '-'`, `notarize: false`) in feature PRs.
- **New dependencies or bundled binaries/models:** run `npm run notices` and commit the updated `THIRD_PARTY_NOTICES.md`. A pull request that only changes npm or Electron versions does not need this: `npm run electron:build` writes the exact versions into the packaged app. Only permissive licences (MIT, Apache-2.0, BSD, ISC, 0BSD, OFL-1.1) can ship. If a licence is not on this list, `tests/unit/third-party-notices.test.ts` fails.

## Checks

| Command | What it runs |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` with TypeScript 7 (`node node_modules/typescript/bin/tsc`). Do not run bare `tsc` or `npx tsc`: `@typescript/typescript6` (the TypeScript 6 JS API for AST tests) can own `node_modules/.bin/tsc`. `tests/unit/tsc-version.test.ts` checks this |
| `npm run typecheck:electron` | `tsc -p electron --noEmit` with TypeScript 7 |
| `npm run typecheck:strict` | Counts renderer `tsc --strict` errors per folder against `scripts/ts-strict-baseline.json`; fails when any count grows. After fixing errors, `-- --update` records the lower count |
| `npm run lint:sync-io` | Counts blocking `fs` and `child_process` calls (`readFileSync`, `execSync` and others) in each `electron/` file against `scripts/main-sync-io-baseline.json` (#245). `npm test` runs the same check. Fails when a count grows or shrinks. After you remove calls, run `-- --update` |
| `npm run lint:e2e` | Counts fixed waits (`waitForTimeout`, `setTimeout` in a `Promise`) in each `tests/e2e/` file against `scripts/e2e-waits-baseline.json`. `npm test` runs the same check. Fails only when a count grows. After you remove calls, run `-- --update`. When you rename or split a file, move its number to the new name |
| `npm test` | Vitest unit tests in `tests/unit/` (jsdom) |
| `npm run test:e2e` | All Playwright specs in `tests/e2e/` (builds, then serves on port 4173) |
| `npm run test:e2e -- <path/to/spec>` | One spec |
| `npm run test:parity` | Screenshot comparison of the prototype and the build |
| `npm run test:e2e:offline` | Playwright with every non-localhost request going to an unreachable proxy |
| `npm run test:e2e:electron` | Electron specs. On Linux without a desktop: `E2E_GROUP=linux bash scripts/e2e-linux.sh npm run test:e2e:electron` |

Before every push, run `npm run typecheck && npm test`. Also run the e2e specs for the screens you changed.

CI runs typecheck, unit tests, the web e2e suite, and the Electron suite. Pull requests run the Electron specs on Linux. Only the specs in the `MACOS` list of `tests/e2e/groups.ts` run on macOS. Pushes to `main` run the full Electron suite on macOS. Tests tagged `@perf` run only in `perf.yml`, every night and on release tags. Some evidence specs skip themselves when their inputs are missing. The table of inputs is in [docs/phat-trien.md](docs/phat-trien.md#kiểm-thử).

In e2e specs, find Electron windows by URL, not by index. Put millisecond limits and timeouts under 5 seconds only in tests tagged `@perf`, and count work in the pull request test (`tests/e2e/work.ts`). `tests/unit/e2e-timing.test.ts` checks these rules.

Every behaviour change needs a test that fails on the old code. When you fix a bug, look for the same mistake in other places (same API, same pattern). Fix those places, or list them in the PR.

## Branches and commits

- Branch from `main`: `<type>/<short-description>`, for example `fix/whisper-port-reuse` or `docs/architecture`.
- Write commits in English and follow [Conventional Commits](https://www.conventionalcommits.org/) in the Angular style: `feat:`, `fix:`, `docs:`, `test(e2e):`, `build:`, `chore:`, and others. A scope is optional, for example `fix(shortcut): …`.
- Add a line under **Unreleased** in [CHANGELOG.md](CHANGELOG.md) for user-visible changes.

## Pull requests

1. Fill in the pull request template: what changed, why, how you tested it, screenshots for interface changes.
2. Link the issue (`Fixes #123`).
3. Make sure CI is green. A maintainer reviews the PR. Changes are merged into `main` only after approval.
4. Keep PRs focused: one fix or feature per PR, no unrelated refactoring.

## Documentation

- English: [README.md](README.md), [docs/user-guide.md](docs/user-guide.md), [docs/architecture.md](docs/architecture.md).
- Vietnamese: [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md) (user guide), [docs/desktop.md](docs/desktop.md) (desktop reference), [docs/phat-trien.md](docs/phat-trien.md) (developer guide).
- `CLAUDE.md` holds the same rules for AI coding agents, in Vietnamese.

When you change behaviour that a guide describes, update both user guides.

Write docs in the style that [docs/writing-style.md](docs/writing-style.md) describes. Before you push a doc change, run `python3 scripts/check-doc-sentences.py <file>`.
