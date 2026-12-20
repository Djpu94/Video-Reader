import { render } from 'preact';
import '@/lib/ui/base.css';
import './onboarding.css';
import { t, UI_LOCALE } from '@/lib/i18n';
import { OnboardingApp } from './App';

document.documentElement.lang = UI_LOCALE;
document.title = t('onboarding.title');
const root = document.getElementById('app');
if (root) render(<OnboardingApp />, root);
