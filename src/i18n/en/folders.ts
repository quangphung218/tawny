/* English UI text, area "folders". Add every new key to ../vi/folders.ts too (TypeScript checks it). */
export default {
  section: 'Folders',
  empty: 'Group notes by project, client or topic.',
  newFolder: 'New folder',
  renameHint: 'Double-click to rename',
  moreLabel: 'Options for folder {name}',
  menuLabel: 'Folder {name}',
  placeholder: 'Folder name',
  renameLabel: 'New name for the folder',
  newLabel: 'New folder name',
  delete: 'Delete folder',
  noFolder: 'No folder',
  renamed: 'Renamed folder to “{name}”.',
  created: 'Created folder “{name}”.',
  createdMoved: 'Created folder “{name}” and moved the note into it.',
  deleted: 'Deleted folder “{name}”.',
  deletedMoved: 'Deleted folder “{name}”. {count, plural, one {# note is} other {# notes are}} now in no folder.',
} satisfies Record<string, string>;
