<script setup>
import DashboardChart from './DashboardChart.vue';
import {usePreferences} from '../preferences.js';
import {formatTrafficRate} from '../lib/formatters.js';
defineProps({samples:{type:Array,default:()=>[]},compact:Boolean});
const {t}=usePreferences();
</script>
<template>
 <div class="traffic-chart">
  <DashboardChart :samples="samples" :compact="compact" :label="t('Трафик')" :series="[{key:'download',label:t('Входящий'),color:'primary'},{key:'upload',label:t('Исходящий'),color:'secondary'}]" />
  <div v-if="compact" class="traffic-rates">
   <span :title="t('Входящий')"><i class="traffic-download" aria-hidden="true">↓</i>{{formatTrafficRate(samples.at(-1)?.download)}}</span>
   <span :title="t('Исходящий')"><i class="traffic-upload" aria-hidden="true">↑</i>{{formatTrafficRate(samples.at(-1)?.upload)}}</span>
  </div>
 </div>
</template>
<style scoped>
.traffic-chart{min-width:0}
.traffic-rates{display:flex;justify-content:space-between;gap:var(--space-2);padding-inline:var(--space-2);font-size:var(--font-size-body);color:var(--color-text-secondary);font-variant-numeric:tabular-nums}
.traffic-rates span{display:inline-flex;align-items:center;gap:var(--space-2);white-space:nowrap}
.traffic-rates i{font-style:normal}.traffic-download{color:var(--color-primary)}.traffic-upload{color:var(--color-border-accent);opacity:.6}
</style>
