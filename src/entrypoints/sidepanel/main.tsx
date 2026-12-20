import { render } from 'preact';
import '@/lib/ui/base.css';
import './sidepanel.css';
import { t, UI_LOCALE } from '@/lib/i18n';
import { App } from './App';

document.documentElement.lang = UI_LOCALE;
document.title = `${t('app.name')} · ${t('panel.title')}`;
const root = document.getElementById('app');
if (root) render(<App />, root);
