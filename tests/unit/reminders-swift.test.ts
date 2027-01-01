// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

/* Luật "chỉ đụng lời nhắc của Tawny" của helper thật (native/tawny-helper/RemindersRules.swift), biên dịch cùng một kho lời nhắc trong
   bộ nhớ. File này không import EventKit nên không chạm Lời nhắc của máy. Máy không có swiftc (CI Linux) thì bỏ qua. */
const SRC = path.resolve(import.meta.dirname, '../../native/tawny-helper/RemindersRules.swift');
const hasSwift = process.platform === 'darwin' && spawnSync('xcrun', ['--find', 'swiftc']).status === 0;

const MAIN = `
import Foundation
final class Item: ReminderRecord {
  var markURL: URL?; var createdAt: Date?; var title: String; var due: DateComponents?; var done = false
  init(_ url: String?, _ title: String, _ at: Double = 0) { markURL = url.flatMap { URL(string: $0) }; self.title = title; createdAt = Date(timeIntervalSince1970: at) }
  func change(title: String?, due: ReminderOp.Due, done: Bool?) {
    if let title { self.title = title }
    switch due { case .keep: break; case .clear: self.due = nil; case .day(let d): self.due = d }
    if let done { self.done = done }
  }
}
final class Memory: ReminderBackend {
  var items: [Item]
  init(_ items: [Item]) { self.items = items }
  func create(list: String, url: URL, notes: String) throws -> Item { if list == "gone" { throw ReminderListMissing() }; return Item(url.absoluteString, "", 99) }
  func save(_ r: Item) throws { if !items.contains(where: { $0 === r }) { items.append(r) } }
  func remove(_ r: Item) throws { items.removeAll { $0 === r } }
}
let k = "r" + String(repeating: "a", count: 32), k2 = "r" + String(repeating: "b", count: 32)
let m = Memory([Item(nil, "Mua sữa"), Item("https://x.vn/?task=\\(k)", "web"), Item("tawny://other/n1?task=\\(k)", "host"), Item("tawny://note/n1?task=x", "key"),
  Item("tawny://note/n1?task=\\(k2)", "copy", 20), Item("tawny://note/n1?task=\\(k2)", "mine", 10), Item("tawny://note/n1?task=\\(k2)", "copy2", 30)])
func run(_ json: String) -> String {
  guard let req = ReminderRequest(json.data(using: .utf8)!) else { return "bad" }
  return ReminderRules.apply(req, all: m.items, backend: m).map { "\\($0["ok"] as! Bool)\\(($0["existed"] as? Bool) == true ? ":existed" : "")\\(($0["kind"] as? String).map { ":" + $0 } ?? "")" }.joined(separator: ",")
}
let dump = { m.items.map { "\\($0.title)|\\(ReminderDay.text($0.due))|\\($0.done)" }.joined(separator: " ; ") }
print(ReminderRules.owned(m.items).keys.sorted().joined(separator: ","))
for json in CommandLine.arguments.dropFirst() { print(run(json).replacingOccurrences(of: "\\n", with: " ")); print(dump()) }
`;

it.skipIf(!hasSwift)('helper chỉ tìm, sửa, xoá lời nhắc có đúng dấu của Tawny', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tawny-swift-'));
  try {
    writeFileSync(path.join(dir, 'main.swift'), MAIN);
    execFileSync('xcrun', ['swiftc', '-o', path.join(dir, 'rules'), SRC, path.join(dir, 'main.swift')], { stdio: 'pipe' });
    const k = 'r' + 'a'.repeat(32), k2 = 'r' + 'b'.repeat(32);
    const reqs = [
      { list: '', ops: [{ op: 'update', key: k, title: 'HACK' }, { op: 'remove', key: k }] },
      { list: '', ops: [{ op: 'update', key: k2, done: true, due: '2026-12-10' }] },
      { list: '', ops: [{ op: 'update', key: k2, title: 'mine2', due: '' }] },
      { list: 'gone', ops: [{ op: 'add', key: k, note: 'n1', title: 'new' }] },
      { list: '', ops: [{ op: 'add', key: k, note: 'n1', title: 'new', due: '2026-12-31', done: false }, { op: 'add', key: k, note: 'n1', title: 'again' }] },
      { list: '', ops: [{ op: 'remove', key: k2 }] },
      ...[{ op: 'remove', key: 'x' }, { op: 'remove', key: k + '\n' }, { op: 'add', key: k, note: 'a/b', title: 't' }, { op: 'update', key: k, due: '2026-02-30' }, { op: 'all', key: k }].map(o => ({ list: '', ops: [o] })),
      { list: '', ops: [{ op: 'remove', key: 'x' }, { op: 'add', key: k2, note: 'n1', title: 'good' }] },
      { list: '', ops: 'x' },
    ];
    const all = execFileSync(path.join(dir, 'rules'), reqs.map(r => JSON.stringify(r)), { encoding: 'utf8' }).trim().split('\n');
    const others = 'Mua sữa||false ; web||false ; host||false ; key||false ; copy||false';
    const out = all.slice(1);
    expect(all[0]).toBe(k2); // khoá sai dạng trong url thì không phải của Tawny
    expect(out.slice(0, 12)).toEqual([
      'false:missing,false:missing', `${others} ; mine||false ; copy2||false`,
      'true', `${others} ; mine|2026-12-10|true ; copy2||false`,
      'true', `${others} ; mine2||true ; copy2||false`,
      'false:list', `${others} ; mine2||true ; copy2||false`,
      'true,true:existed', `${others} ; mine2||true ; copy2||false ; new|2026-12-31|false`,
      'true', `${others} ; copy2||false ; new|2026-12-31|false`,
    ]);
    expect(out.slice(12).filter((_, i) => i % 2 === 0)).toEqual([...Array(5).fill('false:error'), expect.stringMatching(/^false:error,true/), 'bad']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 120_000);
