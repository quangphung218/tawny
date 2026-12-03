/* English UI text, area "updates": Settings › Updates of the desktop app (src/desktop/updates.ts).
   Add every new key to ../vi/updates.ts too (TypeScript checks it). */
export default {
  nav: 'Updates',
  title: 'Updates',
  autoLabel: 'Check for updates automatically',
  autoHint: 'Checks GitHub Releases 30 seconds after launch and every 6 hours. Nothing else is sent.',
  checkNow: 'Check now',
  version: 'Version {version}',
  'status.disabled': 'Updates are not available in this build',
  'status.checking': 'Checking for updates…',
  'status.none': 'You have the latest version',
  'status.available': 'Version {version} is available',
  'status.downloading': 'Downloading version {version}…',
  'status.ready': 'Version {version} is ready to install',
  'status.error': 'Couldn’t check for updates. Try again later.',
  restart: 'Restart to update',
  download: 'Download',
  recordingBlocked: 'Stop recording first, then restart to update.',
  'notifyHint.darwin': 'Open the release page, download the DMG and drag Tawny to Applications.',
  'notifyHint.linux': 'Open the release page and install the new .deb package.',
  readyToast: 'Version {version} is ready. Restart Tawny to update.',
} satisfies Record<string, string>;
