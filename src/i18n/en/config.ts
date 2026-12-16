/* English UI text, area "config". Add every new key to ../vi/config.ts too (TypeScript checks it). */
export default {
  'consent.default': "We'd like to record this meeting so our notes are accurate. Let us know if you'd rather we didn't.",
  // Default text before #281: only compared with saved text (isDefaultConsent), never shown
  'consent.legacy': "We'd like to record this meeting so our notes are accurate. The file stays on this computer. Let us know if you'd rather we didn't.",
  'stt.browserName': 'Browser',
  'stt.browserDesc': 'Chrome, Edge. Free',
  'stt.deepgramDesc': 'Speaker separation',
  localDesc: 'Works offline',
  'llm.oaiLocalDesc': 'Or llama.cpp, Jan. OpenAI-compatible API',
  'llm.cliDesc': 'Signed-in CLI, no API key',
  'shortcut.noMainKey': 'Add a main key (letter, number or F1–F24) besides the modifier keys.',
  'shortcut.invalidCombo': 'This combination can’t be used. Choose a letter, number or F1–F24 key with a modifier.',
  'shortcut.dupModifier': 'The combination repeats a modifier key.',
  'shortcut.needMainModifier': 'Hold Ctrl, Alt or ⌘ with the main key (Shift alone clashes with typing).',
  'shortcut.badKey': 'This key can’t be used as a shortcut. Choose a letter, number or F1–F24.',
} satisfies Record<string, string>;
