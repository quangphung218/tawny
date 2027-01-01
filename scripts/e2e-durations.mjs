/* Update tests/e2e/durations.json, the seconds per spec that balance the e2e shards (tests/e2e/groups.ts), from the log of a CI run:
     gh run view <run id> --log | node scripts/e2e-durations.mjs
   Use a green run. Specs that are not in the log keep their old number; specs that no longer exist are removed. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const E2E = path.resolve(import.meta.dirname, '../tests/e2e');
const UNIT = { ms: 0.001, s: 1, m: 60 };

/** Lines of the Playwright list reporter in the jobs "e2e-web (1/3)" and "e2e-electron (1/3)". The macOS job is not used. */
export function readLog(log) {
  const out = { web: {}, electron: {} };
  for (const raw of log.split('\n')) {
    const l = raw.replace(/\x1b\[[0-9;]*m/g, '');
    const suite = /^e2e-(web|electron) \(\d+\/\d+\)\t/.exec(l)?.[1];
    const m = suite && /\s✓\s+\d+ \[chromium\] › (?:tests\/e2e\/)?(\S+\.spec\.ts):\d+:\d+ › .* \((\d+(?:\.\d+)?)(ms|s|m)\)\s*$/.exec(l);
    if (m) out[suite][m[1]] = (out[suite][m[1]] || 0) + m[2] * UNIT[m[3]];
  }
  return out;
}

/** exists: whether a spec is still in the repository */
export function merge(old, now, exists) {
  return Object.fromEntries(['web', 'electron'].map(s => [s, Object.fromEntries(Object.entries({ ...old[s], ...now[s] })
    .filter(([f]) => exists(f)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([f, t]) => [f, Math.round(t * 10) / 10]))]));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const now = readLog(readFileSync(0, 'utf8'));
  const n = [Object.keys(now.web).length, Object.keys(now.electron).length];
  if (!n[0] || !n[1]) { console.error(`no test results in the log (web ${n[0]}, electron ${n[1]} specs): give the log of a CI run`); process.exit(1); }
  const file = path.join(E2E, 'durations.json');
  writeFileSync(file, JSON.stringify(merge(JSON.parse(readFileSync(file, 'utf8')), now, f => existsSync(path.join(E2E, f))), null, 2) + '\n');
  console.log(`durations.json: ${n[0]} web specs, ${n[1]} Electron specs`);
}
