/* English UI text, area "desktop". Add every new key to ../vi/desktop.ts too (TypeScript checks it). */
export default {
  'crash.reloaded': 'Tawny hit an error and reloaded.',
  'crash.recovering': 'Tawny hit an error and reloaded. The recording in progress stopped; what was recorded is kept so you can restore it.',
  'crash.lost': 'Tawny hit an error and reloaded. The recording in progress stopped before any of it was saved.',
  finishOnboarding: 'Finish getting started before recording.',
  quickNote: 'Quick note {time}',
  preparingRec: 'Getting ready to record. One moment.',
  shortcutFailed: 'Couldn’t change the shortcut. The old one still works.',
  'menu.openNoteFirst': 'Open a note first.',
} satisfies Record<string, string>;
