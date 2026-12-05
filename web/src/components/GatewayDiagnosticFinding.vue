<script setup>
import AppIcon from './AppIcon.vue';
import AppDefinitionList from './AppDefinitionList.vue';
import AppButton from './AppButton.vue';
import {usePreferences} from '../preferences.js';
import {formatDiagnosticDate} from '../lib/diagnostic-date.js';
defineProps({card:{type:Object,required:true},report:Object,profile:Object,fingerprintApplied:Boolean,recordApplied:Boolean,fingerprintSaving:Boolean});
const emit=defineEmits(['apply']);
const {t,locale}=usePreferences();
function resultMessage(row){
 const params=row.params;
 return t(row.message,params && Object.hasOwn(params,'date')?{...params,date:formatDiagnosticDate(params.date,locale.value,{includeTime:row.dateTime===true})}:params);
}
const findingStates={ok:'Works',failed:'Problem found',partial:'Some checks failed',unavailable:'Could not check'};
</script>
<template>
      <details class="diagnostic-finding" :data-state="card.state" :data-testid="'diagnostic-finding-'+card.id">
       <summary><AppIcon class="diagnostic-finding-icon" :name="card.state==='partial'?'warning':card.state==='failed'?'close':'check'" /><span class="diagnostic-finding-title">{{t(card.title)}}</span><span class="diagnostic-muted diagnostic-result-state"><span class="diagnostic-status-text">{{t(card.statusMessage || findingStates[card.state] || findingStates.unavailable)}}</span><AppIcon name="chevron" /></span></summary>
       <div class="diagnostic-detail">
        <p v-if="card.description">{{t(card.description)}}</p><p>{{t(card.message,card.params)}}</p><p v-if="card.next && card.id.startsWith('xray-connection')">{{t(card.next)}}</p>
        <div v-if="card.id==='tls-fingerprints' && report?.tlsFingerprints?.actionId" class="form-section" data-testid="fingerprint-actions">
         <AppButton v-if="fingerprintApplied" :disabled="fingerprintSaving" variant="secondary" data-testid="fingerprint-restore" @click="emit('apply','fingerprints','restore')">{{t('Restore original TLS fingerprint')}}</AppButton>
         <template v-else><AppButton v-for="value in report.tlsFingerprints.recommendations" :key="value" :disabled="fingerprintSaving" variant="secondary" :data-testid="'fingerprint-apply-'+value" @click="emit('apply','fingerprints',value)">{{t('Apply {fingerprint} to this gateway',{fingerprint:value==='chrome'?'Chrome':'Firefox'})}}</AppButton></template>
         <p v-if="profile?.subscriptionId">{{t('Subscription updates may replace this TLS fingerprint setting.')}}</p>
         <p v-if="fingerprintApplied" role="status">{{t('TLS fingerprint applied to this gateway.')}}</p>
        </div>
        <div v-if="card.id==='tls-records' && report?.tlsRecords?.actionId" class="form-section" data-testid="record-actions">
         <AppButton v-if="recordApplied" :disabled="fingerprintSaving" variant="secondary" data-testid="record-restore" @click="emit('apply','records','restore')">{{t('Restore original TLS records')}}</AppButton>
         <AppButton v-else :disabled="fingerprintSaving" variant="secondary" data-testid="record-apply" @click="emit('apply','records','two-records')">{{t('Apply TLS record splitting to this gateway')}}</AppButton>
         <p v-if="profile?.subscriptionId">{{t('Subscription updates may replace this connection setting.')}}</p>
         <p v-if="recordApplied" role="status">{{t('TLS record splitting applied to this gateway.')}}</p>
        </div>
        <div v-if="card.rows?.length" class="diagnostic-properties"><AppDefinitionList :items="card.rows">
         <template #label="{item}">{{item.label?t(item.label):item.target}}<template v-if="item.operation"> · {{t(item.operation)}}</template></template>
         <template #value="{item}">{{resultMessage(item)}}<p v-for="(detail,index) in item.details" :key="index">{{resultMessage(detail)}}</p><p v-if="item.redirects" class="diagnostic-muted">{{t('Redirects: {chain}',{chain:item.redirects})}}</p></template>
        </AppDefinitionList></div>
       </div>
      </details>
</template>
<style scoped>

.diagnostic-muted{color:var(--color-text-secondary);font-size:var(--font-size-body);font-weight:400}
.diagnostic-detail{display:grid;gap:var(--space-3);margin:0;padding:var(--space-3) 0 0 calc(var(--space-4) + var(--space-3));color:var(--color-text-secondary)}
.diagnostic-properties{width:calc(75% - var(--space-3) / 2);min-width:0}
.diagnostic-detail p{margin:0;font-size:var(--font-size-body);line-height:1.5;overflow-wrap:anywhere}
.diagnostic-finding{--diagnostic-icon-offset:calc((var(--font-size-body) * 1.5 - var(--space-4)) / 2);margin:0;padding:var(--space-4) var(--space-5)}
.diagnostic-finding summary{display:grid;grid-template-columns:var(--space-4) minmax(0,1fr) auto;align-items:start;gap:var(--space-3);font-size:var(--font-size-body);line-height:1.5;cursor:pointer;list-style:none}
.diagnostic-finding summary::-webkit-details-marker{display:none}
.diagnostic-finding summary>span:last-child{text-align:end}
.diagnostic-finding-icon{width:var(--space-4);height:var(--space-4);align-self:start;margin-block-start:var(--diagnostic-icon-offset);justify-self:center;color:color-mix(in srgb,var(--color-text-secondary) 45%,transparent)}
[data-state="ok"]>summary>.diagnostic-finding-icon{color:var(--color-success)}
[data-state="failed"]>summary>.diagnostic-finding-icon{color:var(--color-danger)}
[data-state="partial"]>summary>.diagnostic-finding-icon{color:var(--color-warning-indicator)}
.diagnostic-result-state{display:flex;align-items:start;justify-content:end;gap:var(--space-2)}
.diagnostic-result-state .app-icon{width:var(--space-4);height:var(--space-4);flex-shrink:0;margin-block-start:var(--diagnostic-icon-offset)}
.diagnostic-finding[open] .diagnostic-result-state .app-icon{transform:rotate(180deg)}
@media(max-width:600px){.diagnostic-properties{width:100%}.diagnostic-status-text{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}}
</style>
