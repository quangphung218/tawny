/* Chữ của Cài đặt › Updates (src/desktop/updates.ts). Viết tiếng Anh, gom một chỗ để bước i18n dịch sau.
   Không đặt chữ giao diện của phần cập nhật ở file khác. */
export const UPDATES_TEXT = {
  nav: 'Updates',
  title: 'Updates',
  autoLabel: 'Check for updates automatically',
  autoHint: 'Checks GitHub Releases 30 seconds after launch and every 6 hours. Nothing else is sent.',
  checkNow: 'Check now',
  version: (v: string) => `Version ${v}`,
  status: {
    disabled: 'Updates are not available in this build',
    idle: '',
    checking: 'Checking for updates…',
    none: 'You have the latest version',
    available: (v: string) => `Version ${v} is available`,
    downloading: (v: string) => `Downloading version ${v}…`,
    ready: (v: string) => `Version ${v} is ready to install`,
    error: "Couldn't check for updates. Try again later.",
  },
  restart: 'Restart to update',
  download: 'Download',
  recordingBlocked: 'Stop recording first, then restart to update.',
  notifyHint: {
    darwin: 'Open the release page, download the DMG and drag Tawny to Applications.',
    linux: 'Open the release page and install the new .deb package.',
  },
  readyToast: (v: string) => `Version ${v} is ready. Restart Tawny to update.`,
};
