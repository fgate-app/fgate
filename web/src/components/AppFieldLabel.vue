<script setup>
import AppFieldHelp from './AppFieldHelp.vue';
defineProps({text:String,help:String});
</script>
<template><span class="field-label"><span>{{text}}<slot /></span><AppFieldHelp v-if="help" :text="help" :label="text" /></span></template>
