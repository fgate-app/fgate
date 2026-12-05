<script setup>
import AppFieldLabel from './AppFieldLabel.vue';
import {nextTick} from 'vue';
const props=defineProps({modelValue:Boolean,disabled:Boolean,label:String,help:String,hideLabel:Boolean,size:{type:String,default:'m',validator:v=>['m','s'].includes(v)}});
const emit=defineEmits(['update:modelValue']);
function change(event){const input=event.target;emit('update:modelValue',input.checked);nextTick(()=>{input.checked=props.modelValue;});}
</script>
<template><label class="app-switch" :class="'control-'+size"><input type="checkbox" role="switch" :aria-label="label || undefined" :checked="modelValue" :disabled="disabled" @change="change"/><span class="switch-track" aria-hidden="true"><span/></span><AppFieldLabel v-if="!hideLabel && (label || $slots.default)" :text="label" :help="help"><slot/></AppFieldLabel></label></template>

<style scoped>
.app-switch>.field-label{align-self:center}
.app-switch input:not(:checked)+.switch-track>span{background:var(--color-surface)}
</style>
