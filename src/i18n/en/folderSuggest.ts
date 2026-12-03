/* English UI text, area "folderSuggest". Add every new key to ../vi/folderSuggest.ts too (TypeScript checks it). */
export default {
  newFolder: 'New folder “{name}”',
  by: 'Suggested by {by}',
  label: 'AI suggests:',
  accept: 'Accept',
  dismiss: 'Dismiss',
  dismissLabel: 'Dismiss folder suggestion {name}',
  createdMoved: 'Created folder “{name}” and moved the note into it.',
  moved: 'Moved to folder “{name}”.',
  announce: 'AI suggests folder {name}',
} satisfies Record<string, string>;
