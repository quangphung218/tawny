// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as yaml from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/* Gia cố CI và release (#241, #242, #247). Đọc workflow thật trong .github/. */
const ROOT = path.resolve(import.meta.dirname, '../..');
const WF = path.join(ROOT, '.github', 'workflows');
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
const files = readdirSync(WF).filter(f => /\.ya?ml$/.test(f));
const parsed = Object.fromEntries(files.map(f => [f, yaml.load(readFileSync(path.join(WF, f), 'utf8')) as any]));
const ci = parsed['ci.yml'];
const release = parsed['release.yml'];

/** Mọi giá trị `uses` theo YAML: bước của job và job gọi workflow khác (jobs.<id>.uses) */
function usesFromYaml(wf: any): string[] {
  return Object.values<any>(wf.jobs).flatMap(j => [j.uses, ...(j.steps || []).map((s: any) => s.uses)]).filter(Boolean);
}

/** Mọi dòng có khoá `uses:` theo chữ, kể cả viết trong nháy hay trong mapping `{ uses: … }` */
function usesLines(text: string) {
  const out: { line: number; ref: string; comment: string }[] = [];
  text.split('\n').forEach((l, i) => {
    if (/^\s*#/.test(l)) return;
    const m = /(?:^|[\s{,-])['"]?uses['"]?\s*:\s*['"]?([^\s'",}#]+)['"]?[^#]*(#.*)?$/.exec(l);
    if (m) out.push({ line: i + 1, ref: m[1], comment: (m[2] || '').trim() });
  });
  return out;
}

describe('#241: mọi action ghim theo SHA commit 40 ký tự, kèm comment tag', () => {
  it('có workflow để kiểm (thiếu thư mục là FAIL, không phải pass)', () => {
    expect(files.sort()).toEqual(expect.arrayContaining(['ci.yml', 'release.yml']));
  });
  for (const f of files) {
    it(`${f}: mọi uses: là owner/repo@<40 hex> # v…; action local ./ được bỏ qua; docker:// cần digest sha256`, () => {
      const text = readFileSync(path.join(WF, f), 'utf8');
      const lines = usesLines(text);
      // Bộ đọc theo chữ phải thấy đủ mọi uses mà YAML thấy: cách viết lạ không lọt qua guard
      expect(lines.map(l => l.ref).sort()).toEqual(usesFromYaml(parsed[f]).sort());
      const bad = lines.filter(({ ref, comment }) => {
        if (ref.startsWith('./')) return false;
        if (ref.startsWith('docker://')) return !/@sha256:[0-9a-f]{64}$/.test(ref);
        return !/^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/.test(ref) || !/^# v\d+(\.\d+)*$/.test(comment);
      }).map(l => `${f}:${l.line} ${l.ref} ${l.comment}`);
      expect(bad).toEqual([]);
    });
  }
  it('bộ đọc theo chữ bắt được tag, nhánh, SHA ngắn, thiếu comment và cách viết trong nháy', () => {
    const t = [
      '      - uses: actions/checkout@v4',
      '      - uses: "actions/cache@main"',
      "        uses: 'dorny/paths-filter@de90cc6' # v3.0.2",
      '      - { uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 }',
      '    uses: owner/repo/.github/workflows/x.yml@11bd71901bbe5b1630ceea73d27597364c9af683 # v1',
    ].join('\n');
    expect(usesLines(t).map(l => l.ref)).toEqual([
      'actions/checkout@v4', 'actions/cache@main', 'dorny/paths-filter@de90cc6',
      'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020', 'owner/repo/.github/workflows/x.yml@11bd71901bbe5b1630ceea73d27597364c9af683',
    ]);
    expect(usesLines(t)[3].comment).toBe('');
    expect(usesLines(t)[4].comment).toBe('# v1');
  });
  it('mọi actions/checkout có persist-credentials: false (token không nằm lại trong .git/config)', () => {
    for (const f of files) {
      for (const [name, job] of Object.entries<any>(parsed[f].jobs)) {
        for (const s of job.steps || []) {
          if (/^actions\/checkout@/.test(s.uses || '')) expect(s.with?.['persist-credentials'], `${f} ${name}`).toBe(false);
        }
      }
    }
  });
  it('không workflow nào chạy trên pull_request_target (PR từ fork sẽ có token ghi và secret)', () => {
    for (const f of files) expect(Object.keys(parsed[f].on), f).not.toContain('pull_request_target');
  });
  it('ci.yml chỉ có quyền đọc', () => {
    expect(JSON.stringify(ci.permissions)).not.toMatch(/write/);
    for (const [name, job] of Object.entries<any>(ci.jobs)) expect(JSON.stringify(job.permissions || {}), name).not.toMatch(/write/);
  });
});

describe('#241: file tải về trong workflow được kiểm SHA-256 trước khi chạy', () => {
  const runs = files.flatMap(f => Object.entries<any>(parsed[f].jobs).flatMap(([job, j]) =>
    (j.steps || []).filter((s: any) => /\b(curl|wget)\b/.test(s.run || '')).map((s: any) => ({ where: `${f} ${job} ${s.name || ''}`, run: s.run as string }))));
  it('gitleaks: tải ra file, sha256sum -c đúng file đó, rồi mới giải nén và chạy', () => {
    const step = ci.jobs.secrets.steps.find((s: any) => s.name === 'gitleaks');
    const run: string = step.run;
    const dl = /curl --retry \d+ --retry-all-errors -sSfLo (\S+) (https:\/\/github\.com\/gitleaks\/gitleaks\/releases\/download\/v([\d.]+)\/gitleaks_([\d.]+)_linux_x64\.tar\.gz)/.exec(run);
    expect(dl, run).not.toBeNull();
    const [, file, , v1, v2] = dl!;
    expect(v1).toBe(v2);
    const sum = new RegExp(`echo "([0-9a-f]{64})  ${file.replace('.', '\\.')}" \\| sha256sum -c -`).exec(run);
    expect(sum, run).not.toBeNull();
    const at = (s: string) => run.indexOf(s);
    expect(at('curl')).toBeLessThan(at('sha256sum -c'));
    expect(at('sha256sum -c')).toBeLessThan(at('tar -xzf'));
    expect(at('tar -xzf')).toBeLessThan(at('/gitleaks" dir .'));
    // Chạy trong run mặc định (bash -e): sha256sum sai thì dừng bước, không chạy tiếp
    expect(step.shell).toBeUndefined();
  });
  it('không bước nào đổ curl/wget thẳng vào tar hay shell; mọi bước có curl/wget đều có sha256sum -c', () => {
    expect(runs.length).toBeGreaterThan(0);
    for (const { where, run } of runs) {
      expect(run, where).not.toMatch(/\b(curl|wget)\b[^\n]*\|\s*(tar|sh|bash)\b/);
      expect(run, where).toContain('sha256sum -c');
    }
  });
});

describe('#241: Dependabot', () => {
  const dep: any = yaml.load(read('.github/dependabot.yml'));
  it('version 2; github-actions và npm ở thư mục gốc, hằng tuần, có nhóm để không ra quá nhiều PR', () => {
    expect(dep.version).toBe(2);
    const by = Object.fromEntries(dep.updates.map((u: any) => [u['package-ecosystem'], u]));
    expect(Object.keys(by).sort()).toEqual(['github-actions', 'npm']);
    for (const u of dep.updates) {
      expect(u.directory).toBe('/');
      expect(u.schedule.interval).toBe('weekly');
      expect(Object.keys(u.groups || {}).length, u['package-ecosystem']).toBeGreaterThan(0);
      // Commit message theo Angular (feat:, ci:, build:…) như các commit khác của repo
      expect(['ci', 'build']).toContain(u['commit-message'].prefix);
    }
    expect(by.npm['open-pull-requests-limit']).toBeLessThanOrEqual(5);
    expect(by['github-actions'].groups.actions.patterns).toEqual(['*']);
  });
  it('bỏ qua các bản major chủ repo đã chọn không nâng: mermaid ≥ 12 (elkjs EPL/GPL, #256), @types/node ≥ 25 (Electron 45 chạy Node 24, #258)', () => {
    const npm = dep.updates.find((u: any) => u['package-ecosystem'] === 'npm');
    expect(npm.ignore).toEqual(expect.arrayContaining([
      { 'dependency-name': 'mermaid', versions: ['>=12'] },
      { 'dependency-name': '@types/node', versions: ['>=25'] },
    ]));
  });
});

describe('#247: spec Electron chạy mọi PR trừ PR chỉ đổi docs', () => {
  it('e2e-electron và e2e-electron-macos dùng cùng điều kiện với e2e-web; không còn bộ lọc electron', () => {
    for (const j of ['e2e-electron', 'e2e-electron-macos']) {
      expect(ci.jobs[j].needs, j).toBe('changes');
      expect(ci.jobs[j].if, j).toBe(ci.jobs['e2e-web'].if);
    }
    expect(ci.jobs['e2e-web'].if).toBe("needs.changes.outputs.e2e == 'true'");
    expect(Object.keys(ci.jobs.changes.outputs).sort()).toEqual(['e2e', 'package']);
    expect(ci.jobs.changes.steps.map((s: any) => s.id).filter(Boolean)).toEqual(['code', 'spec', 'package']);
    expect(read('.github/workflows/ci.yml')).not.toMatch(/private repo/);
  });
  it('bộ lọc e2e: PR đổi src/ thì chạy, PR chỉ đổi docs/** hay *.md thì không; docs/spec/** vẫn chạy', () => {
    const out: string = ci.jobs.changes.outputs.e2e;
    expect(out).toBe("${{ github.event_name != 'pull_request' || steps.code.outputs.code == 'true' || steps.spec.outputs.spec == 'true' }}");
    const code = ci.jobs.changes.steps.find((s: any) => s.id === 'code');
    expect(code.with['predicate-quantifier']).toBe('every');
    expect((yaml.load(code.with.filters) as any).code).toEqual(['**', '!docs/**', '!**/*.md']);
    const spec = ci.jobs.changes.steps.find((s: any) => s.id === 'spec');
    expect((yaml.load(spec.with.filters) as any).spec).toEqual(['docs/spec/**']);
  });
});

describe('CI của PR không chờ máy macOS, main vẫn chạy đủ bộ', () => {
  const steps = (job: string): any[] => ci.jobs[job].steps.filter((s: any) => /test:e2e/.test(s.run || ''));
  const step = (job: string) => steps(job)[0];
  it('tên các check bắt buộc của ruleset main giữ nguyên', () => {
    expect(Object.keys(ci.jobs)).toEqual(expect.arrayContaining(['check', 'secrets']));
    for (const j of ['check', 'secrets']) expect(ci.jobs[j].name, j).toBeUndefined();
    expect(ci.jobs['e2e-web'].name).toBe('e2e-web (${{ matrix.shard }}/3)');
    expect(ci.jobs['e2e-web'].strategy.matrix.shard).toEqual([1, 2, 3]);
  });
  it('check xanh chỉ khi static và mọi shard của unit xanh; job bị bỏ qua hay bị huỷ cũng là đỏ', () => {
    const job = ci.jobs.check;
    expect([...job.needs].sort()).toEqual(['static', 'unit']); expect(job.if).toBe('always()'); expect(job.steps).toHaveLength(1);
    expect(job.steps[0].env).toEqual({ STATIC: '${{ needs.static.result }}', UNIT: '${{ needs.unit.result }}' });
    const green = (STATIC: string, UNIT: string) => spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', job.steps[0].run], { env: { PATH: process.env.PATH, STATIC, UNIT } }).status === 0;
    expect(green('success', 'success')).toBe(true);
    for (const bad of ['failure', 'cancelled', 'skipped', '']) { expect(green(bad, 'success'), `static ${bad}`).toBe(false); expect(green('success', bad), `unit ${bad}`).toBe(false); }
  });
  it('unit chạy đủ bộ: số shard trong --shard bằng số shard của ma trận; không job nào được đỏ mà vẫn tính là xanh', () => {
    const runs = (j: string) => ci.jobs[j].steps.map((s: any) => s.run || '').join('\n');
    expect(runs('unit')).toMatch(new RegExp(`^npm test -- --shard=\\$\\{\\{ matrix\\.shard \\}\\}/${ci.jobs.unit.strategy.matrix.shard.length}$`, 'm'));
    expect(ci.jobs.unit.strategy.matrix.shard).toEqual(ci.jobs.unit.strategy.matrix.shard.map((_: number, i: number) => i + 1));
    expect(runs('static')).toContain('npm test -- tests/unit/e2e- tests/unit/ci-workflows.test.ts');
    for (const c of ['typecheck', 'typecheck:strict', 'typecheck:electron']) expect(runs('static')).toMatch(new RegExp(`^npm run ${c}$`, 'm'));
    for (const j of ['static', 'unit']) { expect(ci.jobs[j].if, j).toBeUndefined(); expect(JSON.stringify(ci.jobs[j]), j).not.toContain('continue-on-error'); }
  });
  it('e2e-web và e2e-electron chạy Linux; số shard trong E2E_SHARD bằng số shard của ma trận', () => {
    for (const j of ['e2e-web', 'e2e-electron']) {
      expect(ci.jobs[j]['runs-on'], j).toMatch(/^ubuntu-/);
      expect(step(j).env.E2E_SHARD, j).toBe(`\${{ matrix.shard }}/${ci.jobs[j].strategy.matrix.shard.length}`);
    }
    expect(step('e2e-electron').env.E2E_GROUP).toBe('linux');
    expect(step('e2e-electron').run).toContain('scripts/e2e-linux.sh');
  });
  it('macOS: PR một job, chạy đúng hai nhóm macos-rest và macos-front (1 worker), nhóm sau chạy cả khi nhóm trước đỏ; push main chia đủ bộ cho hai job', () => {
    const job = ci.jobs['e2e-electron-macos'];
    expect(job['runs-on']).toMatch(/^macos-/);
    // Shard của push main phủ hết 1/n … n/n; PR không chia vì hai nhóm của nó không đọc E2E_SHARD
    const [pr, main] = [...job.strategy.matrix.shard.matchAll(/'(\[.*?\])'/g)].map(m => JSON.parse(m[1]));
    expect(job.strategy.matrix.shard).toContain("github.event_name == 'pull_request' &&"); expect(pr).toEqual(['1/1']);
    expect(main).toEqual(main.map((_: string, i: number) => `${i + 1}/${main.length}`)); expect(main).toHaveLength(2);
    expect(job.strategy['fail-fast']).toBe(false);
    const [all, rest, front, ...more] = steps('e2e-electron-macos');
    expect(more).toEqual([]);
    expect(all.if).toBe("github.event_name != 'pull_request'"); expect(all.env).toEqual({ E2E_SHARD: '${{ matrix.shard }}' });
    expect(rest.if).toBe("github.event_name == 'pull_request'"); expect(rest.env.E2E_GROUP).toBe('macos-rest');
    expect(front.if).toBe("github.event_name == 'pull_request' && !cancelled()"); expect(front.env.E2E_GROUP).toBe('macos-front');
    expect(front.run).toContain(' --workers=1 ');
  });
  it('binary của Electron có sẵn trước khi test chạy: hai worker cùng tải lần đầu thì một worker gặp bản cài dở', () => {
    for (const j of ['e2e-electron', 'e2e-electron-macos']) {
      const runs = ci.jobs[j].steps.map((s: any) => s.run || ''); const at = runs.findIndex((r: string) => r.includes('node node_modules/electron/install.js'));
      expect(at, j).toBeGreaterThan(-1); expect(at, j).toBeLessThan(runs.findIndex((r: string) => /test:e2e/.test(r)));
    }
  });
  it('ci.yml bỏ qua @perf ở PR và main (release cần lượt main xanh), mọi job e2e dùng chung bộ lọc đó', () => {
    expect(ci.env.PERF_FILTER).toBe('--grep-invert=@perf');
    for (const j of ['e2e-web', 'e2e-electron', 'e2e-electron-macos']) for (const s of steps(j)) expect(s.run, j).toMatch(/ \$PERF_FILTER$/);
  });
});

describe('perf.yml: test @perf chạy hằng đêm và khi có tag release, đỏ thì có issue', () => {
  const perf = parsed['perf.yml'];
  it('lịch hằng đêm và tag v*; chạy đúng tag @perf', () => {
    expect(perf.on.schedule).toHaveLength(1);
    expect(perf.on.push).toEqual({ tags: ['v*'] });
    expect(perf.jobs.perf.steps.map((s: any) => s.run || '').join('\n')).toContain('--grep=@perf');
  });
  it('có ít nhất một test gắn @perf', () => {
    const dir = path.join(ROOT, 'tests/e2e');
    const specs = readdirSync(dir, { recursive: true }).map(String).filter(f => f.endsWith('.spec.ts') && !f.startsWith('qa'));
    expect(specs.filter(f => /@perf\b/.test(readFileSync(path.join(dir, f), 'utf8'))).length).toBeGreaterThan(0);
  });
  it('chỉ job report có quyền ghi, chỉ ghi issue, và job đó không checkout hay chạy mã của repo', () => {
    expect(perf.permissions).toEqual({});
    expect(perf.jobs.perf.permissions).toEqual({ contents: 'read' });
    expect(perf.jobs.report.permissions).toEqual({ issues: 'write' });
    expect(usesFromYaml({ jobs: { report: perf.jobs.report } })).toEqual([]);
    expect(perf.jobs.report.needs).toBe('perf');
    expect(perf.jobs.report.if).toBe('always()');
  });

  /* Chạy đúng script của bước với một `gh` giả: trả số issue đang mở cho lệnh list, ghi lại các lệnh khác. Như gh thật, lệnh list chỉ thấy issue
     do bot mở khi --author là github-actions[bot]; app/github-actions (tên gh in ra) không khớp issue nào. */
  const run = (result: string, open: string) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tawny-perf-'));
    try {
      writeFileSync(path.join(dir, 'gh'), `#!/bin/bash
if [ "$2" != list ]; then echo "$2 $3" >> "$FAKE_LOG"; exit; fi
while [ $# -gt 0 ]; do if [ "$1" = --author ] && [ "$2" = 'github-actions[bot]' ]; then echo "$FAKE_OPEN"; fi; shift; done
`);
      chmodSync(path.join(dir, 'gh'), 0o755); writeFileSync(path.join(dir, 'log'), '');
      const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', perf.jobs.report.steps[0].run], {
        encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, FAKE_LOG: path.join(dir, 'log'), FAKE_OPEN: open, RESULT: result, TITLE: 't', RUN_URL: 'u',
          GITHUB_REPOSITORY: 'o/r', GITHUB_REF_NAME: 'main', GITHUB_SHA: 'a' } });
      expect(r.status, r.stderr).toBe(0);
      return readFileSync(path.join(dir, 'log'), 'utf8').trim();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  it('đỏ, bị huỷ hay không có máy: mở issue, đã có issue thì thêm bình luận; xanh thì đóng', () => {
    for (const r of ['failure', 'cancelled', 'skipped']) { expect(run(r, ''), r).toBe('create --repo'); expect(run(r, '7'), r).toBe('comment 7'); }
    expect(run('success', '7')).toBe('close 7');
    expect(run('success', '')).toBe('');
  });
});

describe('#242: release.yml dừng sớm khi commit của tag chưa có CI xanh trên main', () => {
  const job = release.jobs['ci-green'];
  it('job ci-green: quyền chỉ đọc; build cần ci-green, không có if nào cho build chạy khi ci-green đỏ; publish cần build', () => {
    expect(job.permissions).toEqual({ actions: 'read', contents: 'read' });
    expect(job['timeout-minutes']).toBeLessThanOrEqual(10);
    expect(release.jobs.build.needs).toBe('ci-green');
    expect(release.jobs.build.if).toBeUndefined();
    expect(release.jobs.publish.needs).toBe('build');
    // Không có đường bỏ qua: không input nào cho Run workflow, script không đọc inputs hay biến tự đặt
    expect(release.on.workflow_dispatch).toBeNull();
    expect(read('.github/workflows/release.yml')).not.toMatch(/inputs\./);
  });
  it('bước kiểm chạy với mọi tag (push tag hay Run workflow trên tag); chỉ bỏ qua khi chạy thử trên branch', () => {
    expect(job.steps).toHaveLength(1);
    expect(job.steps[0].if).toBe("github.ref_type == 'tag'");
    expect(job.steps[0].shell).toBe('bash');
    expect(job.steps[0].env).toEqual({ GH_TOKEN: '${{ github.token }}' });
  });

  /* Chạy đúng script của bước với một `gh` giả trên PATH. gh giả trả kết quả đã qua --jq như gh thật. */
  describe('script của bước, chạy với gh giả', () => {
    let dir: string;
    const GREEN = 'a'.repeat(40);
    const TAGOBJ = 'b'.repeat(40);
    beforeEach(() => {
      dir = mkdtempSync(path.join(tmpdir(), 'tawny-ci-green-'));
      writeFileSync(path.join(dir, 'gh'), `#!/bin/bash
echo "$*" >> "$FAKE_LOG"
[ "$1" = api ] || exit 2
p="$2"
case "$p" in
  */git/ref/tags/*) [ -n "\${FAKE_REF_FAIL:-}" ] && { echo "HTTP 404" >&2; exit 1; }; echo "$FAKE_REF" ;;
  */git/tags/*) echo "$FAKE_TAG_TARGET" ;;
  "repos/o/r/actions/workflows/ci.yml/runs?head_sha=$FAKE_MAIN_GREEN&branch=main&event=push&status=success") echo 1 ;;
  "repos/o/r/actions/workflows/ci.yml/runs?head_sha=&"*) echo 61 ;;
  */actions/workflows/*/runs*) echo 0 ;;
  *) echo "unexpected $p" >&2; exit 3 ;;
esac
`);
      chmodSync(path.join(dir, 'gh'), 0o755);
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));
    const run = (env: Record<string, string>) => {
      const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', job.steps[0].run], {
        encoding: 'utf8',
        env: { PATH: `${dir}:${process.env.PATH}`, FAKE_LOG: path.join(dir, 'log'), GITHUB_REPOSITORY: 'o/r', GITHUB_REF_NAME: 'v1.2.3',
          GITHUB_SHA: GREEN, FAKE_REF: `commit ${GREEN}`, FAKE_MAIN_GREEN: GREEN, ...env },
      });
      let log = '';
      try { log = readFileSync(path.join(dir, 'log'), 'utf8'); } catch { /* gh chưa được gọi */ }
      return { status: r.status, out: r.stdout + r.stderr, log };
    };

    it('tag nhẹ trỏ vào commit có CI xanh khi push main: thoát 0; hỏi đúng ci.yml, head_sha, branch=main, event=push, status=success', () => {
      const r = run({});
      expect(r.status, r.out).toBe(0);
      expect(r.log).toContain('api repos/o/r/git/ref/tags/v1.2.3');
      expect(r.log).toContain(`api repos/o/r/actions/workflows/ci.yml/runs?head_sha=${GREEN}&branch=main&event=push&status=success --jq .total_count`);
    });
    it('tag annotated: đổi object tag ra commit rồi mới hỏi CI', () => {
      const r = run({ FAKE_REF: `tag ${TAGOBJ}`, FAKE_TAG_TARGET: GREEN });
      expect(r.status, r.out).toBe(0);
      expect(r.log).toContain(`api repos/o/r/git/tags/${TAGOBJ}`);
      expect(r.log).not.toContain(`head_sha=${TAGOBJ}`);
    });
    it('commit chưa có lần chạy CI xanh trên main (chỉ có CI của PR, hay CI đỏ, hay chưa xong): ::error::, thoát 1', () => {
      const other = 'c'.repeat(40);
      const r = run({ FAKE_REF: `commit ${other}`, GITHUB_SHA: other });
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/::error::no successful CI run \(ci\.yml, push to main\) for commit c{40} of tag v1\.2\.3/);
    });
    it('không đổi được tag ra commit (gh lỗi, kết quả rỗng hay không phải SHA): thoát khác 0, không hỏi CI với head_sha rỗng', () => {
      expect(run({ FAKE_REF_FAIL: '1' }).status).not.toBe(0);
      for (const ref of ['', 'commit ', 'commit abc', 'tag ']) {
        const r = run({ FAKE_REF: ref, FAKE_TAG_TARGET: '' });
        expect(r.status, `${JSON.stringify(ref)} ${r.out}`).toBe(1);
        expect(r.out).toContain('::error::cannot resolve tag v1.2.3');
        expect(r.log).not.toContain('head_sha=&');
        rmSync(path.join(dir, 'log'), { force: true });
      }
    });
    it('tag đã bị dời sau khi push (commit của tag khác GITHUB_SHA mà build sẽ build): ::error::, thoát 1', () => {
      const r = run({ GITHUB_SHA: 'd'.repeat(40) });
      expect(r.status).toBe(1);
      expect(r.out).toContain(`::error::tag v1.2.3 points to ${GREEN}, this run builds ${'d'.repeat(40)}`);
    });
  });
});
