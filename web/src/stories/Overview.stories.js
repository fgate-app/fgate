import {computed,ref,watch} from 'vue';
import OverviewDashboard from '../components/OverviewDashboard.vue';
import RuleTrafficCard from '../components/RuleTrafficCard.vue';
import {usePreferences} from '../preferences.js';
import {overviewMetrics,overviewSamples,overviewRules,overviewRulePeriods,emptyRulePeriods} from '../fixtures/overview-dashboard.js';

export default {
 title:'Overview/Dashboard',component:OverviewDashboard,
 args:{period:'day',empty:false,dashboard:true},
 argTypes:{period:{control:'inline-radio',options:['day','week','month']},empty:{control:'boolean'},dashboard:{control:'boolean'}},
 parameters:{layout:'fullscreen'},
 decorators:[()=>({template:'<div style="max-width:1400px;padding:var(--space-6);margin-inline:auto"><story/></div>'})],
 render:args=>({
  components:{OverviewDashboard,RuleTrafficCard},
  setup(){
   const {t}=usePreferences(),period=ref(args.period);watch(()=>args.period,value=>{period.value=value});
   const rules=computed(()=>overviewRules.map(rule=>({...rule,name:rule.labelKey?t(rule.labelKey):rule.name})));
   const periods=computed(()=>args.empty?emptyRulePeriods:overviewRulePeriods);
   return {args,period,rules,periods,metrics:overviewMetrics,samples:overviewSamples};
  },
  template:`<OverviewDashboard v-if="args.dashboard" :metrics="metrics" :samples="samples">
   <template #traffic-details><RuleTrafficCard v-model="period" :rules="rules" :periods="periods" time-zone="UTC" /></template>
  </OverviewDashboard>
  <RuleTrafficCard v-else v-model="period" :rules="rules" :periods="periods" time-zone="UTC" />`,
 }),
};
export const Dashboard={};
export const Week={args:{period:'week'}};
export const Month={args:{period:'month'}};
export const NoTraffic={args:{empty:true}};
export const TrafficCard={args:{dashboard:false}};
