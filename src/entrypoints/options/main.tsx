import { render } from 'preact';
import '@/lib/ui/base.css';
import './options.css';
import { t, UI_LOCALE } from '@/lib/i18n';
import { OptionsApp } from './App';

document.documentElement.lang = UI_LOCALE;
document.title = `${t('app.name')} · ${t('options.title')}`;
const root = document.getElementById('app');
if (root) render(<OptionsApp />, root);
