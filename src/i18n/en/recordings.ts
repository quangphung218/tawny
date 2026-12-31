/* English UI text, area "recordings". Add every new key to ../vi/recordings.ts too (TypeScript checks it). */
export default {
  upload: 'Upload file',
  newRec: 'New recording',
  policy: 'Transcribed files are deleted automatically after {count, plural, one {# day} other {# days}}. <a href="#/settings#privacy">Change in Settings</a>',
  delete: 'Delete recording',
  'empty.title': 'No recordings yet',
  'empty.body': 'Make a new recording, or upload an .mp3, .m4a, .wav, .webm, .ogg, .mp4 or .mov file, or a .vtt, .srt or .txt transcript.',
} satisfies Record<string, string>;
