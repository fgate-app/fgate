<script setup>
import {ipVersion} from '../lib/form-validation.js';
import {useFormFeedback} from '../composables/useFormFeedback.js';
import { computed, ref, watch } from 'vue';
import { usePreferences } from '../preferences.js';
import AppButton from './AppButton.vue';
import AppDialog from './AppDialog.vue';
import AppInput from './AppInput.vue';
import AppSwitch from './AppSwitch.vue';
import {DEVICE_TRACKING_LABEL,DEVICE_TRACKING_HELP} from '../../../shared/device-tracking.js';
const {validate}=useFormFeedback();

const props = defineProps({
  open: Boolean,
  disabled: Boolean,
  client: { type: Object, default: null },
});
const emit = defineEmits(['close', 'save']);
const { t } = usePreferences();

const ip = ref('');
const hostname = ref('');
const trackState=ref(false);

watch(
  () => props.open,
  open => {
    if (!open) return;
    ip.value = props.client?.staticIp || props.client?.ip || '';
    hostname.value = props.client?.hostname || '';
    trackState.value=props.client?.trackState===true;
  },
);

const title = computed(() => t(props.client?.transit?'Переименовать':'Статический адрес'));

function submit() {
  if(props.disabled)return;
  const value=ip.value.trim();
  if(!validate([
    [ipVersion(value)===4,'Укажите корректный IP-адрес.']
  ]))return;
  emit('save', { ip: value, hostname: hostname.value.trim(),trackState:trackState.value });
}

</script>

<template>
  <AppDialog :form-state="[ip,hostname,trackState]" :open="open" :title="title" @close="emit('close')">
    <div class="dialog-body">
      <div class="form-section">
        <label>
          {{ t('Клиент') }}
          <AppInput v-model="hostname" maxlength="100" :disabled="disabled" />
        </label>
        <label v-if="!client?.transit">
          {{ t('MAC-адрес') }}
          <AppInput :model-value="client?.mac || ''" disabled />
        </label>
        <label>
          {{ t('IP-адрес') }}
          <AppInput v-model="ip" maxlength="15" :disabled="disabled || client?.transit" placeholder="10.20.0.150" />
        </label>
        <AppSwitch v-model="trackState" :label="t(DEVICE_TRACKING_LABEL)" :help="t(DEVICE_TRACKING_HELP)" :disabled="disabled" />
      </div>
    </div>
    <template #footer>
      <AppButton variant="secondary" :disabled="disabled" @click="emit('close')">{{ t('Отмена') }}</AppButton>
      <AppButton data-testid="dialog-save-static" :disabled="disabled" @click="submit">{{ t('Сохранить') }}</AppButton>
    </template>
  </AppDialog>
</template>
