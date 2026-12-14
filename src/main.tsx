import { mount } from './app/mount';
import { ALL_BUTTONS } from './app/options';
import './ui/app.css';
import './ui/standalone.css';

// The standalone app is the embedded editor with its file buttons on (ADR 0006).
const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');
mount(root, { toolbar: ALL_BUTTONS });
