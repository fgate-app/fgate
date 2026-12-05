<template>
 <div class="diagnostic-findings"><slot /></div>
</template>
<style scoped>
.diagnostic-findings{margin:0;border:1px solid var(--color-border);border-radius:var(--radius-panel);background:var(--color-surface);overflow:hidden}
.diagnostic-findings :deep(> .diagnostic-finding + .diagnostic-finding){border-top:1px solid var(--color-border)}
.diagnostic-findings :deep(> .diagnostic-finding:first-child){border-top-left-radius:var(--radius-panel);border-top-right-radius:var(--radius-panel)}
.diagnostic-findings :deep(> .diagnostic-finding:last-child){border-bottom-left-radius:var(--radius-panel);border-bottom-right-radius:var(--radius-panel)}
</style>
