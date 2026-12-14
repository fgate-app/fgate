import {createApp} from 'vue';
import DemoApp from './DemoApp.vue';
import '../src/style.css';
import '../src/mobile.css';
import './style.css';
import {usePreferences} from '../src/preferences.js';
import {configureInputViewport} from '../src/lib/mobile-input.js';
const lang=new URLSearchParams(location.search).get('lang');
if(['en','ru'].includes(lang)){usePreferences().locale.value=lang;history.replaceState(null,'',location.pathname+location.hash);}
configureInputViewport();
createApp(DemoApp).mount('#app');

import '../src/architecture-page.css';
