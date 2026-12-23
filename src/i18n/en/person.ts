/* English UI text, area "person". Add every new key to ../vi/person.ts too (TypeScript checks it). */
export default {
  last: 'Last meeting: {date}',
  tasks: 'Open action items',
  'tasks.empty': 'No open action items.',
  decisions: 'Decisions',
  'decisions.empty': 'No decisions yet.',
  meetings: 'Shared meetings',
  'meetings.empty': 'No shared meetings yet.',
  more: 'Show {count} more',
  shown: '{count, plural, one {# row shown} other {# rows shown}}',
  'notFound.title': 'Person not found',
  'notFound.body': 'No meeting has a person with this name. The name may have changed.',
  open: 'Open {name}’s page',
  group: 'People',
  count: '{count, plural, one {# meeting together} other {# meetings together}}',
} satisfies Record<string, string>;
