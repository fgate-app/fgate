import {ref,computed} from 'vue';
import AppStepper from '../components/AppStepper.vue';
import {setupSteps} from '../lib/initial-setup.js';
import {usePreferences} from '../preferences.js';
export default {
 title:'Components/Stepper',component:AppStepper,
 args:{modelValue:'dns',interactive:true,disabled:false,orientation:'horizontal'},
 argTypes:{orientation:{control:'select',options:['horizontal','vertical']}},
 render:args=>({components:{AppStepper},setup(){const current=ref(args.modelValue),{t}=usePreferences();const steps=computed(()=>setupSteps.map(id=>({id,label:t('setup.step.'+id),status:args.errorStep===id?'error':undefined})));return {args,current,steps};},template:'<AppStepper v-model="current" :steps="steps" :orientation="args.orientation" :interactive="args.interactive" :disabled="args.disabled" />'}),
};
export const InProgress={};
export const FirstStep={args:{modelValue:'connection'}};
export const FinalStep={args:{modelValue:'review'}};
export const NeedsAttention={args:{modelValue:'services',errorStep:'dns'}};
export const ReadOnly={args:{interactive:false}};
export const Busy={args:{disabled:true}};

export const Vertical={args:{orientation:'vertical'}};
export const VerticalFirstStep={args:{orientation:'vertical',modelValue:'connection'}};
export const VerticalNeedsAttention={args:{orientation:'vertical',modelValue:'services',errorStep:'dns'}};
