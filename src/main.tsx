import { mount } from './app/mount';
import { ALL_BUTTONS } from './app/options';
import { isThemeChoice, type ThemeChoice } from './app/theme';
import { EXAMPLES } from './ui/examples';
import './ui/app.css';
import './ui/standalone.css';

// The standalone app is the embedded editor with its buttons and examples (ADR 0006).
const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

const THEME_KEY = 'solstice-gui:theme';
/** The theme chosen last time; the system's when none was, or when the browser keeps nothing. */
function storedTheme(): ThemeChoice {
  try {
    const theme = localStorage.getItem(THEME_KEY);
    return isThemeChoice(theme) ? theme : 'system';
  } catch {
    return 'system';
  }
}

mount(root, {
  toolbar: ALL_BUTTONS,
  examples: EXAMPLES,
  theme: storedTheme(),
  onThemeChange: (theme) => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Storage blocked: the choice lasts until the page is closed.
    }
  },
});
