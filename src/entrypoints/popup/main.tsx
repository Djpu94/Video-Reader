import { render } from 'preact';
import '@/lib/ui/base.css';
import './popup.css';
import { App } from './App';

const root = document.getElementById('app');
if (root) render(<App />, root);
