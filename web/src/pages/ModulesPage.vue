<script setup>
import {computed,ref} from 'vue';
import AppIcon from '../components/AppIcon.vue';
import AppDataCard from '../components/AppDataCard.vue';
import AppSelect from '../components/AppSelect.vue';
import AppProgress from '../components/AppProgress.vue';
import AppTable from '../components/AppTable.vue';
import AppButton from '../components/AppButton.vue';
import AppDialog from '../components/AppDialog.vue';
import AppRowMenu from '../components/AppRowMenu.vue';
import {usePreferences} from '../preferences.js';
const props=defineProps({management:{type:Object,required:true},can:Function,busy:Boolean,loading:Boolean});
const {t}=usePreferences();
const libraryIds=new Set(['domain-lists','cdn-ranges','diagnostic-blocklist']);
const sections=computed(()=>[
 {id:'modules',title:t('Модули и интеграции'),rows:props.management.moduleRows.filter(row=>!libraryIds.has(row.id))},
 {id:'libraries',title:t('Libraries'),rows:props.management.moduleRows.filter(row=>libraryIds.has(row.id))}
]);
const sourceOpen=ref(false),source=ref('release'),sourceSaving=ref(false);
async function openSource(){
 await props.management.loadModuleStatus();
 source.value=props.management.updateFor('system')?.channel||'release';sourceOpen.value=true;
}
async function saveSource(){
 sourceSaving.value=true;
 try{if(await props.management.setSystemChannel(source.value))sourceOpen.value=false;}
 finally{sourceSaving.value=false;}
}
</script>
<template>

          <p v-if="management.moduleServiceError" class="alert" role="status">{{t(management.moduleServiceError)}}</p>
          <div class="card-stack">
          <AppDataCard v-for="section in sections" :key="section.id" :title="section.title" :count="section.rows.length" :data-testid="section.id+'-card'">
            <template #actions>
              <AppButton variant="secondary" size="s" :data-testid="section.id==='modules'?'check-updates':'check-library-updates'" :disabled="busy || management.moduleWorking || !can('users:write')" @click="management.checkUpdates(undefined,section.id)">{{t('Проверить обновления')}}</AppButton>
            </template>
            <div class="table-wrap">
              <AppTable class="data-table modules-table" :data-testid="section.id==='modules'?'module-list':'library-list'" :loading="loading">
                <colgroup><col class="module-name-column"/><col class="module-version-column"/><col/><col class="module-actions-column"/></colgroup>
                <thead>
                  <tr>
                    <th>{{t("Модуль")}}</th>
                    <th>{{t("Версия")}}</th>
                    <th>{{t("Статус")}}</th>
                    <th class="actions-col" :aria-label="t('Действия')"></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="m in section.rows" :key="m.id" data-testid="module-row" @click="management.onModuleRow(m,$event)">
                    <td>
                      <strong>{{m.name}}</strong>

                    </td>
                    <td data-testid="module-version"><span :class="{'module-version-line':m.id==='system'}"><span>{{m.version}}</span><AppButton v-if="m.id==='system'" variant="blanc" size="s" icon-only data-testid="system-update-source" :aria-label="t('Update source')" :title="t('Update source')" :disabled="management.moduleWorking || management.updateFor('system')?.supported===false || !can('users:write')" @click.stop="openSource"><AppIcon name="settings" /></AppButton></span><span v-if="management.moduleVersionNote(m)" class="module-version-note muted" data-testid="module-version-note">{{management.moduleVersionNote(m)}}</span><AppProgress v-if="management.moduleProgress(m)>=0" class="module-update-progress" data-testid="module-update-progress" :value="management.moduleProgress(m)" :indeterminate="management.moduleIndeterminate?.(m)" :max="100" :label="management.moduleProgressDetail(m)||management.moduleVersionNote(m)" /><span v-if="management.moduleProgressDetail(m)" class="module-version-note muted" data-testid="system-update-detail">{{management.moduleProgressDetail(m)}}</span><span v-if="management.moduleVersionError(m)" class="module-version-note muted" data-testid="module-update-error">{{t(management.moduleVersionError(m))}}</span></td>
                    <td data-testid="module-status">{{management.moduleStatus(m)}}</td>
                    <td class="actions-cell">
                      <AppRowMenu v-if="management.moduleActions(m).length" :actions="management.moduleActions(m)" :label="t('Действия')" :disabled="busy" @select="management.onModuleAction(m,$event)" />
                    </td>
                  </tr>
                </tbody>
              </AppTable>
            </div>
          </AppDataCard>
          </div>
        <AppDialog :open="sourceOpen" :title="t('Update source')" @close="!sourceSaving && (sourceOpen=false)">
          <div class="form-section"><label>{{t('Update source')}}<AppSelect v-model="source" data-testid="system-update-channel" :label="t('Update source')" :options="[{value:'release',label:t('Releases')},{value:'alpha',label:t('Nightly builds')}]" :disabled="sourceSaving" /></label></div>
          <template #footer><AppButton variant="secondary" :disabled="sourceSaving" @click="sourceOpen=false">{{t('Отмена')}}</AppButton><AppButton data-testid="save-update-source" :disabled="sourceSaving || management.moduleWorking" @click="saveSource">{{t('Сохранить')}}</AppButton></template>
        </AppDialog>
        <AppDialog :open="!!management.moduleUpdateDialog" :title="t(management.moduleUpdateDialog?.id==='system'?'Update FreedomGate':'Обновить модуль')" @close="management.moduleUpdateDialog=null">
          <div v-if="management.moduleUpdateDialog" class="form-section">
            <p>{{management.moduleUpdateDialog.name}}: {{management.moduleUpdateDialog.version}} → {{management.moduleUpdateDialog.id==='system'?management.updateFor('system')?.candidate?.version?.slice(0,7):management.updateFor(management.moduleUpdateDialog.id)?.candidate?.version}}</p>
            <p v-if="!['diagnostic-blocklist','cdn-ranges'].includes(management.moduleUpdateDialog.id)" class="muted">{{t('Во время обновления соединения могут кратковременно прерваться. При ошибке запуска будет восстановлена предыдущая версия.')}}</p>
          </div>
          <template #footer><AppButton variant="secondary" @click="management.moduleUpdateDialog=null">{{t('Отмена')}}</AppButton><AppButton :disabled="management.moduleWorking" data-testid="install-module" @click="management.installModule">{{t('Обновить')}}</AppButton></template>
        </AppDialog>
</template>
<style scoped>
@media(min-width:901px){:global(html:has(.modules-table)){scrollbar-gutter:stable}}
.modules-table{table-layout:fixed;width:100%}
.module-name-column{width:26%}
.module-version-column{width:44%}
.module-actions-column{width:calc(var(--space-8)*2)}
.modules-table th,.modules-table td{overflow-wrap:anywhere;white-space:normal}
@media(max-width:900px){.modules-table{table-layout:auto}.modules-table colgroup{display:none}}

.module-version-line{display:inline-flex;align-items:center;gap:var(--space-2);white-space:nowrap;overflow-wrap:normal;flex-wrap:nowrap}
.module-version-line .app-button{flex-shrink:0}
.module-version-note{display:block;margin:0;font-size:inherit;font-weight:400}
.module-update-progress{margin-block:var(--space-2);max-width:100%}
</style>
