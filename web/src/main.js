import { createApp } from 'vue';
import App from './App.vue';
import {registerPwa} from './pwa.js';
import './style.css';
import {configureInputViewport} from './lib/mobile-input.js';
configureInputViewport();
createApp(App).mount('#app');
registerPwa();

import './mobile.css';

import './architecture-page.css';
