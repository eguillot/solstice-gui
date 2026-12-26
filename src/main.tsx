import { mount } from './app/mount';
import { ALL_BUTTONS } from './app/options';
import { isFollowTyping } from './app/follow';
import { isThemeChoice } from './app/theme';
import { EXAMPLES } from './ui/examples';
import './ui/app.css';
import './ui/standalone.css';

// The standalone app is the embedded editor with its buttons and examples (ADR 0006).
const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

const THEME_KEY = 'solstice-gui:theme';
const FOLLOW_KEY = 'solstice-gui:follow-typing';

/** The choice made last time; `otherwise` when none was, or when the browser keeps nothing. */
function stored<T>(key: string, valid: (v: unknown) => v is T, otherwise: T): T {
  try {
    const value = localStorage.getItem(key);
    return valid(value) ? value : otherwise;
  } catch {
    return otherwise;
  }
}

const store = (key: string) => (value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
};

mount(root, {
  toolbar: ALL_BUTTONS,
  examples: EXAMPLES,
  theme: stored(THEME_KEY, isThemeChoice, 'system'),
  onThemeChange: store(THEME_KEY),
  followTyping: stored(FOLLOW_KEY, isFollowTyping, 'auto'),
  onFollowTypingChange: store(FOLLOW_KEY),
});
