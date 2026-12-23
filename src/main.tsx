import { mount } from './app/mount';
import { ALL_BUTTONS } from './app/options';
import { EXAMPLES } from './ui/examples';
import './ui/app.css';
import './ui/standalone.css';

// The standalone app is the embedded editor with its buttons and examples (ADR 0006).
const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');
mount(root, { toolbar: ALL_BUTTONS, examples: EXAMPLES });
