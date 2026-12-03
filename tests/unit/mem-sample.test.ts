import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { csvRows, DEFAULT_EVERY, parseArgs, parsePsRss, rendererSamples } from '../../scripts/mem-sample.mjs';

/* Buổi thử họp 60 phút: đo RSS renderer của Tawny.app theo phút (docs/thu-nghiem/hop-60-phut.md). */
const SCRIPT = path.resolve(import.meta.dirname, '../../scripts/mem-sample.mjs');
const APP ='/Applications/Tawny.app/Contents';
const PS = [
  `  100  204800 ${APP}/MacOS/Tawny`,
  `  101   98304 ${APP}/Frameworks/Tawny Helper (GPU).app/Contents/MacOS/Tawny Helper (GPU)`,
  `  102   51200 ${APP}/Frameworks/Tawny Helper.app/Contents/MacOS/Tawny Helper`,
  `  103  524288 ${APP}/Frameworks/Tawny Helper (Renderer).app/Contents/MacOS/Tawny Helper (Renderer)`,
  `  104  131072 ${APP}/Frameworks/Tawny Helper (Renderer).app/Contents/MacOS/Tawny Helper (Renderer)  `,
  `  105  307200 /Applications/Slack.app/Contents/Frameworks/Slack Helper (Renderer).app/Contents/MacOS/Slack Helper (Renderer)`,
  '  200    2048 /bin/zsh',
  '',
].join('\n');

describe('mem-sample: đọc ps', () => {
  it('tách pid, RSS (KB) và đường dẫn có dấu cách', () => {
    const procs = parsePsRss(PS);
    expect(procs).toHaveLength(7);
    expect(procs[3]).toEqual({ pid: 103, rssKb: 524288, comm: `${APP}/Frameworks/Tawny Helper (Renderer).app/Contents/MacOS/Tawny Helper (Renderer)` });
    expect(procs[4].comm.endsWith('(Renderer)')).toBe(true);
  });

  it('chỉ lấy renderer của Tawny, RSS ra MB', () => {
    expect(rendererSamples(PS)).toEqual([{ pid: 103, rssMb: 512 }, { pid: 104, rssMb: 128 }]);
    expect(rendererSamples('  1 1000 /bin/zsh\n')).toEqual([]);
    expect(rendererSamples('')).toEqual([]);
  });

  it('dòng CSV phút,pid,rss_mb', () => {
    expect(csvRows(15, [{ pid: 103, rssMb: 512.4 }])).toEqual(['15,103,512.4']);
  });
});

describe('mem-sample: tham số', () => {
  it('mặc định 60 giây, đổi bằng --every, file bằng --out', () => {
    expect(parseArgs([])).toEqual({ every: DEFAULT_EVERY, out: '', help: false });
    expect(DEFAULT_EVERY).toBe(60);
    expect(parseArgs(['--every', '30', '--out', 'mem.csv'])).toEqual({ every: 30, out: 'mem.csv', help: false });
    expect(parseArgs(['--help']).help).toBe(true);
  });

  it('báo lỗi khi --every sai hay tham số lạ', () => {
    expect(() => parseArgs(['--every', '0'])).toThrow('--every');
    expect(() => parseArgs(['--every', 'x'])).toThrow('--every');
    expect(() => parseArgs(['--foo'])).toThrow('--foo');
  });

  it('--help in hướng dẫn rồi thoát 0; tham số lạ thoát 1', () => {
    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('Tawny Helper (Renderer)');
    expect(help.stdout).toContain('--every');
    expect(help.stdout).toContain('--out');
    const bad = spawnSync(process.execPath, [SCRIPT, '--foo'], { encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('--foo');
  });
});
