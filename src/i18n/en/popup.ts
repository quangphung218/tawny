/* English UI text, area "popup". Add every new key to ../vi/popup.ts too (TypeScript checks it). */
export default {
  'card.calendar': 'From the calendar at {time}',
  'card.people': '{count, plural, one {# person} other {# people}}',
  'card.joining': 'Looks like you are joining a meeting',
  'always': 'Always record {app}',
  'dismiss': 'Dismiss',
  'record': 'Record',
  'stop': 'Stop recording',
  'bar.onlyYou': 'Only your voice',
  'bar.collapse': 'Collapse',
  'bar.expand': 'Expand',
  'notice.body': 'Record this meeting?',
  'end.title': 'Did the meeting end?',
  'end.sub': '{app} turned off the microphone.',
  'end.keep': 'Keep recording',
} satisfies Record<string, string>;
