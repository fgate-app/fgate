<script setup>
import AppDataCard from './AppDataCard.vue';
defineProps({fullPage:Boolean,title:String});
</script>
<template>
 <section v-if="fullPage" class="architecture-full-page" data-testid="architecture-page-map">
  <Teleport defer to="#architecture-page-actions"><div class="architecture-page-toolbar"><slot name="actions" /></div></Teleport>
  <slot />
 </section>
 <AppDataCard v-else :title="title">
  <template #title><slot name="title" /></template>
  <template #actions><slot name="actions" /></template>
  <slot />
 </AppDataCard>
</template>
<style scoped>
.architecture-full-page{position:absolute;inset:0;margin:0;min-width:0}
.architecture-page-toolbar{margin:0;min-width:0;pointer-events:auto}
</style>
