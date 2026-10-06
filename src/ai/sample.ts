import { esc } from '../core/dom';
import { fmtDate } from '../core/format';
import { personName } from '../data/query';
import { PEOPLE } from '../data/sample';
import { attachTimes } from '../transcript/times';

/* ---------- Kết quả mẫu khi chưa dùng model thật: tóm tắt và hỏi đáp ---------- */
export function buildEnhanced(n) {
  const lines = n.raw.split('\n').map(s => s.trim()).filter(Boolean);
  const bullets = lines.filter(l => /^[-•*]/.test(l)).map(l => l.replace(/^[-•*]\s*/, '')).filter(Boolean);
  const tText = n.transcript.map(t => t[1]);
  const pick = (re, src) => src.filter(s => re.test(s));
  const decisions = pick(/chốt|quyết định|thống nhất|đồng ý|ưu tiên/i, bullets.concat(tText)).slice(0, 3);
  const actionsSrc = pick(/sẽ|cần|gửi|chuẩn bị|hoàn thành|review|xem lại|viết/i, bullets.concat(tText)).filter(s => !decisions.includes(s)).slice(0, 4);
  const owners = n.attendees.filter(a => a !== 'me'); const guessOwner = (s, i) => { const hit = owners.find(id => s.includes(PEOPLE[id].name.split(' ').pop())); return hit || (owners.length ? owners[i % owners.length] : 'me'); };
  const questions = pick(/\?|có cần|khi nào|bao giờ/i, bullets.concat(tText)).slice(0, 2);
  const people = n.attendees.length;
  const summary = `${n.title} diễn ra ${n.start ? 'lúc ' + n.start + ' ' : ''}${fmtDate(n.date, false)} với ${people} người tham dự${n.duration ? ', kéo dài khoảng ' + n.duration + ' phút' : ''}. ${tText[0] ? 'Mở đầu, ' + personName(n.transcript[0][0]) + ' nêu: “' + tText[0] + '” ' : ''}${bullets.length ? 'Nhóm đi qua ' + bullets.length + ' ý chính và ' : 'Nhóm '}${decisions.length ? 'chốt ' + decisions.length + ' quyết định' : 'chưa chốt quyết định nào'}${actionsSrc.length ? ', để lại ' + actionsSrc.length + ' việc cần theo dõi.' : '.'}`;
  return attachTimes(n, { summary, points: (bullets.length ? bullets : tText).slice(0, 5), decisions, actions: actionsSrc.map((s, i) => ({ text: s.replace(/^(mình|em|tôi)\s+/i, '').replace(/\.$/, ''), owner: guessOwner(s, i), done: false })), questions: questions.map(q => q.replace(/^.*?(có cần|khi nào|bao giờ)/i, (m) => m.charAt(0).toUpperCase() + m.slice(1))) });
}
export function chatAnswer(n, q) {
  const e = n.enhanced; const ql = q.toLowerCase(); const li = arr => `<ul>${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  if (/ai|việc|nhận|phụ trách|giao/.test(ql)) { if (e && e.actions.length) return `Có ${e.actions.length} việc được giao trong cuộc họp:${li(e.actions.map(a => `${personName(a.owner)}: ${a.text}${a.done ? ' (đã xong)' : ''}`))}`; return 'Chưa thấy việc nào được giao. Tóm tắt cuộc họp để gom việc chính xác hơn.'; }
  if (/quyết định|chốt|thống nhất/.test(ql)) { if (e && e.decisions.length) return `Nhóm đã chốt:${li(e.decisions)}`; return 'Cuộc họp chưa chốt quyết định nào.'; }
  if (/tóm tắt|summary|nói gì|nội dung/.test(ql)) { if (e) return esc(e.summary); const first = n.transcript.slice(0, 2).map(t => `${personName(t[0])}: ${t[1]}`); return first.length ? `Dựa trên lời thoại, cuộc họp bắt đầu với:${li(first)}Bấm “Tóm tắt cuộc họp” để có bản đầy đủ.` : 'Chưa có gì để tóm tắt. Ghi âm hoặc gõ vài dòng trước.'; }
  if (/deadline|hạn|khi nào|bao giờ|ngày/.test(ql)) { const hits = n.transcript.map(t => t[1]).concat(n.raw.split('\n')).filter(s => /trước|tuần|tháng|ngày|chiều|sáng|\d{1,2}h|\d{1,2}\/\d{1,2}/i.test(s)); return hits.length ? `Các mốc thời gian được nhắc tới:${li(hits.slice(0, 4))}` : 'Cuộc họp không nhắc mốc thời gian nào.'; }
  if (/câu hỏi|chưa trả lời|mở/.test(ql)) { if (e && e.questions.length) return `Còn ${e.questions.length} câu hỏi chưa có câu trả lời:${li(e.questions)}`; return 'Không còn câu hỏi mở nào.'; }
  const who = Object.keys(PEOPLE).find(id => n.attendees.includes(id) && ql.includes(PEOPLE[id].name.split(' ').pop().toLowerCase()));
  if (who) { const said = n.transcript.filter(t => t[0] === who).map(t => t[1]); return said.length ? `${personName(who)} đã nói:${li(said.slice(0, 3))}` : `${personName(who)} có tham dự nhưng mình chưa ghi được câu nào từ bạn ấy.`; }
  const hit = n.transcript.map(t => t[1]).concat(n.raw.split('\n')).filter(s => ql.split(/\s+/).filter(w => w.length > 2).some(w => s.toLowerCase().includes(w)));
  return hit.length ? `Mình tìm thấy vài đoạn liên quan:${li(hit.slice(0, 3))}` : 'Không tìm thấy nội dung này. Thử hỏi cách khác hoặc chọn một gợi ý.';
}
