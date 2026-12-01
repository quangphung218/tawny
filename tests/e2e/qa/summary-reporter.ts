import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';

/* Tổng kết bộ QA theo ba nhóm: pass, knownBug (lỗi sản phẩm đã biết, test giữ đỏ), fail lạ (test hỏng hoặc lỗi mới).
   knownBug mà lại pass nghĩa là lỗi có thể đã được sửa: bỏ knownBug ở test đó. */
export default class SummaryReporter implements Reporter {
  private rows: { title: string; group: string; bug: string; why: string }[] = [];

  onTestEnd(test: TestCase, result: TestResult) {
    if (result.retry < test.retries && result.status !== 'passed') return;
    const bug = test.annotations.filter(a => a.type === 'knownBug').map(a => a.description).join(', ');
    let group: string;
    if (result.status === 'skipped') group = 'bỏ qua';
    // test.fail(): đỏ đúng dự kiến là outcome 'expected'; xanh trở lại là 'unexpected'
    else if (bug) group = test.outcome() === 'expected' ? 'knownBug' : 'knownBug đã hết lỗi?';
    else group = result.status === 'passed' ? 'pass' : 'fail lạ';
    // Dòng đầu của lỗi: để thấy test đỏ đúng lý do của lỗi sản phẩm, không phải test hỏng
    const why = (result.error?.message || '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').filter(Boolean).slice(0, 2).join(' | ').slice(0, 220);
    this.rows.push({ title: test.titlePath().slice(2).join(' › '), group, bug, why });
  }

  onEnd(_: FullResult) {
    const count = (g: string) => this.rows.filter(r => r.group === g).length;
    const groups = ['pass', 'knownBug', 'knownBug đã hết lỗi?', 'fail lạ', 'bỏ qua'];
    console.log('\n=== Tổng kết bộ QA ===');
    console.log(groups.map(g => `${g}: ${count(g)}`).join(' · '));
    for (const g of groups.slice(1, 4)) for (const r of this.rows.filter(x => x.group === g)) { console.log(`[${g}${r.bug ? ' ' + r.bug : ''}] ${r.title}`); if (r.why) console.log(`    ↳ ${r.why}`); }
  }
}
