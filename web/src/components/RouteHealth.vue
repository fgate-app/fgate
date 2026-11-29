<script setup>
import {usePreferences} from '../preferences.js';
defineProps({state:String});
const {t}=usePreferences();
const labels={ok:'Route is working',error:'Route is unavailable',unknown:'Route availability is not confirmed'};
</script>
<template><span v-if="state" class="route-health" :class="'is-'+state" role="img" :aria-label="t(labels[state])" :title="t(labels[state])" :data-route-health="state"></span></template>
<style scoped>
.route-health{display:inline-block;flex:none;width:var(--space-2);height:var(--space-2);border-radius:var(--radius-pill);background:var(--color-text-muted)}
.route-health.is-ok{background:var(--color-success)}
.route-health.is-error{background:var(--color-danger)}
</style>
