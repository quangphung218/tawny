// Font tự đóng gói, thay cho Google Fonts của prototype.
import '@fontsource/baloo-2/500.css';
import '@fontsource/baloo-2/600.css';
import '@fontsource/baloo-2/700.css';
import '@fontsource/quicksand/400.css';
import '@fontsource/quicksand/500.css';
import '@fontsource/quicksand/600.css';
import '@fontsource/quicksand/700.css';

// CSS của prototype, đúng thứ tự gốc trong docs/spec/index.html.
import './styles/layout.css';
import './styles/tokens.css';
import './styles/components.css';
import './styles/screens.css';
import './styles/overrides.css';

import { detectCfg } from './config/detect';
import { privCfg } from './config/privacy';
import { recCfg } from './config/recording';
import { state } from './core/state';
import { initTheme } from './core/theme';
import { PEOPLE } from './data/sample';
import { save } from './data/save';
import { installEvents } from './events';
import './overlays/fields';
import { checkRecovery } from './recording/recovery';
import { listMics, perm } from './recording/devices';
import { purgeOldAudio } from './recording/files';
import { render } from './router';

/* ---------- Khởi động: đúng thứ tự của script prototype ---------- */
initTheme();
PEOPLE.spk2 = { name: 'Người nói 2', short: 'N2', color: '#E9EFF9', role: '' };
PEOPLE.spk3 = { name: 'Người nói 3', short: 'N3', color: '#F8E6EF', role: '' };
installEvents();

/* ---------- BOOT ---------- */
if (!location.hash) location.replace('#/home');
recCfg();
privCfg();
detectCfg();
if (!state.settings.autoV2) { state.settings.autoEnhance = true; state.settings.autoV2 = true; save(); }
if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) listMics().then(() => { perm.known = new Set(perm.devices.map(d => d.deviceId)); });
render();
purgeOldAudio();
if (state.settings.onboarded) setTimeout(checkRecovery, 400);
