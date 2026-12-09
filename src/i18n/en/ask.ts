/* English UI text, area "ask": ask across meetings on Home and in a folder or tag view (#64, src/screens/ask.ts).
   Add every new key to ../vi/ask.ts too (TypeScript checks it). */
export default {
  title: 'Ask across meetings',
  screenTitle: 'Ask Tawny',
  'noNotes.title': 'No notes to ask about yet',
  'noNotes.body': 'Record or import a meeting first. Then ask what was decided, who owns what, and what is still open.',
  scopeAll: '{count, plural, one {Searches your # meeting} other {Searches your # meetings}}',
  scopeView: '{name} · {count, plural, one {# meeting} other {# meetings}}',
  placeholder: 'For example: what did we decide about the launch date?',
  label: 'Question about your meetings',
  send: 'Ask',
  typing: 'Answering',
  clear: 'Clear questions',
  suggestLabel: 'Suggested questions',
  suggest1: 'What did I miss this week?',
  suggest2: 'What decisions were made?',
  suggest3: 'Which action items are still open?',
  searched: '{count, plural, one {Searched # of {total} meeting} other {Searched # of {total} meetings}}: the rest did not fit in the model\'s context.',
  sources: 'Meetings used:',
  deleted: '(deleted)',
  /** Từ phổ biến bỏ qua khi tìm cuộc họp (src/ai/ask.ts), cách nhau bằng dấu cách; không hiện ra giao diện */
  stopwords: 'the a an and or of to in on for with about what which who whom when where why how did do does is are was were be been this that these those i we you me my our your it its any all from at by as have has had will would can could should',
  busy: 'Still answering your last question. Your question is still in the box: send it when the answer is done.',
  noReply: '(the model returned no answer)',
};
