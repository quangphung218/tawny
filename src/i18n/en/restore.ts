/* English UI text, area "restore". Add every new key to ../vi/restore.ts too (TypeScript checks it). */
export default {
  busyRec: 'Recording in progress. Stop recording, then restore.',
  busyProc: 'Tawny is processing a note. Wait until it finishes, then restore.',
  readFailed: 'Couldn’t read this file. Your current data is unchanged.',
  title: 'Restore backup?',
  text: 'This backup has {backup, plural, one {# note} other {# notes}}. Your current {count, plural, one {# note} other {# notes}}, folders, templates and settings will be replaced by it.</p><p>Recording files aren’t in the backup: notes whose file is on this computer can still be played.',
  ok: 'Restore',
  failed: 'Couldn’t restore this backup. Your current data is unchanged.',
  done: 'Restored {count, plural, one {# note} other {# notes}}.',
  notSaved: 'Restored but not saved because note storage is full. Delete some recording files, then restore again.',
  mediaFailed: 'Some images or screen recordings from the backup could not be saved on this device.',
} satisfies Record<string, string>;
