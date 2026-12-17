<script setup>
import AppInput from './AppInput.vue';
import AppPasswordInput from './AppPasswordInput.vue';
import AppFieldLabel from './AppFieldLabel.vue';
import {usePreferences} from '../preferences.js';
defineProps({username:String,password:String,disabled:Boolean,showHelp:Boolean,confirmPassword:Boolean,confirmation:String});
const emit=defineEmits(['update:username','update:password','update:confirmation']);const {t}=usePreferences();
</script>
<template>
 <label><AppFieldLabel :text="t('Логин')" :help="showHelp?t('Username: 3–40 Latin letters, digits, or _ . -'):undefined"/><AppInput :aria-label="t('Логин')" :model-value="username" autocomplete="off" maxlength="40" :disabled="disabled" @update:model-value="emit('update:username',$event)"/></label>
 <label><AppFieldLabel :text="t('Пароль')" :help="showHelp?t('Password must be 12–256 characters.'):undefined"/><AppPasswordInput :aria-label="t('Пароль')" :model-value="password" autocomplete="new-password" maxlength="256" :disabled="disabled" @update:model-value="emit('update:password',$event)"/></label>
 <label v-if="confirmPassword"><AppFieldLabel :text="t('password.confirm')"/><AppPasswordInput :aria-label="t('password.confirm')" :model-value="confirmation" autocomplete="new-password" maxlength="256" :disabled="disabled" @update:model-value="emit('update:confirmation',$event)"/></label>
</template>
