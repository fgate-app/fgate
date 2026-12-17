import {ref} from 'vue';
import {createSetupConfigurationFixture} from '../fixtures/setup-configuration.js';
import InitialSetupWizard from '../components/InitialSetupWizard.vue';
import AppToast from '../components/AppToast.vue';
import {validUsername,validPassword} from '../../../shared/account-validation.js';
import {createSetupConnectionsFixture} from '../fixtures/setup-connections.js';
export default {
 title:'Settings/Initial setup wizard',component:InitialSetupWizard,
 args:{setupRequired:true,probeMs:700,scenario:'success',hasWifi:true,hasEthernet:true,hasTransit:true,resumeStep:0},
 argTypes:{scenario:{control:'select',options:['success','offline','dns-error','gateway-error','dpi-failed','subscription-unavailable','empty-subscription','services-unavailable','video-strategies','list-error-once','stalled-service','late-service']}},
 render:args=>({components:{InitialSetupWizard,AppToast},setup(){const open=ref(true),hasUser=ref(!args.setupRequired),connectionAdapter=createSetupConnectionsFixture({scenario:()=>args.scenario,probeMs:args.probeMs});const configurationApi=createSetupConfigurationFixture();async function createUser({username,password}){if(!validUsername(username) || !validPassword(password))throw Error('Invalid account credentials.');await new Promise(resolve=>setTimeout(resolve,200));hasUser.value=true;return {username};}return {args,open,hasUser,connectionAdapter,configurationApi,createUser};},template:`<InitialSetupWizard v-bind="args" :setup-required="!hasUser" :create-user="createUser" :configuration-api="configurationApi" :open="open" :connection-adapter="connectionAdapter" @close="open=false" @skip="open=false"/><AppToast/>`}),
};
export const FirstRun={};
export const ExistingUser={args:{setupRequired:false}};
export const NoWifi={args:{setupRequired:false,hasWifi:false}};
export const NoSuitableInterfaces={args:{setupRequired:false,hasWifi:false,hasEthernet:false,hasTransit:false,resumeStep:1}};
export const DnsUnavailable={args:{setupRequired:false,scenario:'dns-error'}};
export const GatewayUnavailable={args:{setupRequired:false,scenario:'gateway-error'}};
export const InternetUnavailable={args:{setupRequired:false,scenario:'offline'}};
export const DpiBypassUnconfirmed={args:{setupRequired:false,scenario:'dpi-failed'}};
export const Resume={args:{setupRequired:false,resumeStep:2}};
export const NoUsableSubscription={args:{setupRequired:false,scenario:'subscription-unavailable'}};
export const EmptySubscription={args:{setupRequired:false,scenario:'empty-subscription'}};
export const InitialCheck={args:{setupRequired:false,probeMs:2500}};

export const ServiceFallback={args:{setupRequired:false,scenario:'services-unavailable',probeMs:80}};
export const VideoStrategies={args:{setupRequired:false,scenario:'video-strategies',probeMs:150}};

export const CatalogRetry={args:{setupRequired:false,scenario:'list-error-once',probeMs:50}};
export const StalledService={args:{setupRequired:false,scenario:'stalled-service',probeMs:20}};
export const LateService={args:{setupRequired:false,scenario:'late-service',probeMs:20}};
