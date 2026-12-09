<script setup>
import {computed} from 'vue';
import {mdiEthernet,mdiLan} from '@mdi/js';
import {androidWifi3Bar} from '../icons/material-network.js';
import AppTabBar from './AppTabBar.vue';
import AppTab from './AppTab.vue';
import {usePreferences} from '../preferences.js';

const props=defineProps({modelValue:{type:String,default:''},interfaces:{type:Array,default:()=>[]},label:{type:String,required:true},disabled:Boolean});
const emit=defineEmits(['update:modelValue']);
const {t}=usePreferences();
const items=computed(()=>props.modelValue && !props.interfaces.some(item=>item.name===props.modelValue)
 ? [...props.interfaces,{name:props.modelValue,type:'other',state:'unknown',missing:true}]
 : props.interfaces);
const icons={wifi:androidWifi3Bar,ethernet:{viewBox:'0 0 24 24',path:mdiEthernet},other:{viewBox:'0 0 24 24',path:mdiLan}};
const icon=item=>icons[item.type] || icons.other;
function status(item){
 if(item.state==='up' && item.carrier===true)return {connected:true,label:t('network.interface.connected')};
 if(item.state==='down' || item.carrier===false)return {connected:false,label:t('network.interface.disconnected')};
 return {connected:false,label:t('network.interface.unknown')};
}
</script>
<template>
  <div class="network-interface-picker">
  <AppTabBar class="network-interface-tabs" :model-value="modelValue" :label="label" @update:model-value="emit('update:modelValue',$event)">
    <AppTab v-for="item in items" :key="item.name" :value="item.name" :disabled="disabled || item.missing">
      <svg class="interface-tab-icon" :viewBox="icon(item).viewBox" aria-hidden="true"><path :d="icon(item).path" fill="currentColor" /></svg>
      <span class="interface-tab-details">
        <span class="interface-tab-name">{{item.name}}</span>
        <span class="interface-tab-status"><span class="interface-tab-dot" :class="{'is-connected':status(item).connected}" aria-hidden="true" />{{status(item).label}}</span>
      </span>
    </AppTab>
  </AppTabBar>
  </div>
</template>
<style scoped>
.network-interface-picker{width:fit-content;max-width:100%;min-width:0}
.network-interface-picker :deep(.network-interface-tabs){flex-wrap:wrap;align-items:stretch}
.network-interface-picker :deep(.app-tab){flex:0 0 auto;height:auto;min-width:0;gap:var(--space-3);padding:var(--space-3) var(--space-4);justify-content:flex-start}
.interface-tab-icon{width:var(--space-6);height:var(--space-6);flex:none}
.interface-tab-details{display:flex;flex-direction:column;align-items:flex-start;gap:var(--space-1);min-width:0}
.interface-tab-name{font-size:var(--font-size-body);font-weight:500}
.interface-tab-status{display:flex;align-items:center;gap:var(--space-2);font-size:var(--font-size-caption);font-weight:400;color:var(--color-text-secondary)}
.interface-tab-dot{width:var(--space-2);height:var(--space-2);flex:none;border-radius:var(--radius-pill);background:var(--color-border-subtle)}
.interface-tab-dot.is-connected{background:var(--color-success)}
</style>
