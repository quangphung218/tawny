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

// Toàn bộ script của prototype (IIFE), giữ nguyên logic.
import './legacy/app.js';
