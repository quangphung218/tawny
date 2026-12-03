/* English text of the main process (tray, dialogs, errors shown in the app). Source of keys: add every new key to ./vi.ts too.
   The renderer has its own dictionaries in src/i18n/; electron/ cannot import src/ (rootDir). */
export const en = {
  // Menubar icon
  'tray.untitled': 'Untitled',
  'tray.recording': 'Recording: {title}',
  'tray.paused': 'Paused: {title}',
  'tray.idle': 'Not recording',
  'tray.start': 'Start recording',
  'tray.stop': 'Stop recording',
  'tray.open': 'Open Tawny',
  'tray.quit': 'Quit Tawny',

  // Closing the window while recording
  'closeRec.stay': 'Stay',
  'closeRec.close': 'Close anyway',
  'closeRec.message': 'Tawny is recording',
  'closeRec.detail': 'Closing the window now will stop the recording.',

  // Renderer crashed several times
  'crash.reload': 'Reload',
  'crash.quit': 'Quit',
  'crash.message': 'Tawny ran into a problem and needs to reload',
  'crash.detail': 'The Tawny page crashed several times in the last few minutes. Reload to keep working, or quit and reopen the app.',

  // Renderer not responding
  'hang.wait': 'Wait',
  'hang.reload': 'Reload',
  'hang.message': 'Tawny is not responding',
  'hang.detailRecording': 'The page may be busy with heavy work. Reloading stops the recording in progress; the part already saved will be in Recovery.',
  'hang.detail': 'The page may be busy with heavy work, such as a long recording. Wait, or reload the page.',

  // Global shortcut
  'shortcut.invalid': 'Invalid shortcut. Use at least one of Ctrl/Cmd/Alt/Shift with a main key, for example Ctrl+Alt+Shift+R.',
  'shortcut.taken': 'Couldn’t register the shortcut {acc}. Another app may be using it; try a different combination.',
  'shortcut.keeping': 'Still using {acc}.',
  'shortcut.off': 'The shortcut is off.',
  'shortcut.notAllowed': 'The shortcut can’t be changed from this page.',

  // Meeting detection: browser using the mic
  'detect.browserMeet': '{browser} (maybe Google Meet)',
} satisfies Record<string, string>;
