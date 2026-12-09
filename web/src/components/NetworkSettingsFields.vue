<script setup>
import {normalizeTransit} from '../../../shared/network-transit.js';
import NetworkInterfaceTabs from './NetworkInterfaceTabs.vue';
import AppTagInput from './AppTagInput.vue';
import AppFieldLabel from './AppFieldLabel.vue';
import {computed} from 'vue';
import AppSwitch from './AppSwitch.vue';
import AppSelect from './AppSelect.vue';
import AppInput from './AppInput.vue';
import AppPasswordInput from './AppPasswordInput.vue';
import {usePreferences} from '../preferences.js';

const props = defineProps({modelValue: {type: Object, required: true}, interfaces: {type: Array, default: () => []}, disabled: Boolean,routes:{type:Array,default:()=>[]}});
const transit=computed(()=>normalizeTransit(props.modelValue.transit,props.modelValue.uplink?.interface));
const emit = defineEmits(['update:modelValue']);
const {t} = usePreferences();
const wirelessEnabled=computed(()=>props.modelValue.client.enabled!==false);
const hasWifi=computed(()=>props.interfaces.some(item=>item.type==='wifi'));
const interfaceOptions = computed(() => props.interfaces.filter(item=>item.type!=='other'));
const wiredOptions = computed(()=>interfaceOptions.value.filter(item=>item.type!=='wifi'));
const clientInterfaces=computed(()=>interfaceOptions.value.filter(item=>props.modelValue.client.type==='ap'?item.type==='wifi':item.type==='ethernet'));

function updateWiredDhcp(field,value) { update('wired','dhcp',{...props.modelValue.wired.dhcp,[field]:value}); }
function update(section, field, value) {
  if (props.disabled) return;
  const next={...props.modelValue, [section]: {...props.modelValue[section], [field]: value}};
  emit('update:modelValue', next);
}
</script>
<template>
  <div class="network-fields">
    <h4>{{t('Вход (uplink)')}}</h4>
    <div class="form-section network-field-row">
      <div class="network-interface-field"><NetworkInterfaceTabs :model-value="modelValue.uplink.interface" :label="t('Вход (uplink)')" :interfaces="interfaceOptions" :disabled="disabled" @update:model-value="update('uplink','interface',$event)" /></div>
    </div>

    <h4>{{t('Transit gateway')}}</h4>
    <div class="form-section" data-testid="transit-settings">
      <AppSwitch :label="t('Enable transit gateway')" :model-value="transit.enabled" :disabled="disabled" @update:model-value="update('transit','enabled',$event)" />
      <template v-if="transit.enabled">
        <div class="network-interface-field"><NetworkInterfaceTabs :label="t('Transit interface')" :model-value="transit.interface" :interfaces="interfaceOptions" :disabled="disabled" @update:model-value="update('transit','interface',$event)" /></div>

        <label><AppFieldLabel :text="t('Return gateway')" :help="t('The router address on the transit interface, used to send replies back to clients. Router forwarding must be configured separately.')" /><AppInput :aria-label="t('Return gateway')" :model-value="transit.returnGateway" placeholder="192.168.1.1" :disabled="disabled" @update:model-value="update('transit','returnGateway',$event)" /></label>
        <label><AppFieldLabel :text="t('Default transit route')" :help="t('Used after device and domain rules. If this gateway is unavailable, traffic is blocked. Direct is used only when explicitly selected or allowed in the selected group.')" /><AppSelect :label="t('Default transit route')" :model-value="transit.routeId" :options="routes" :disabled="disabled" @update:model-value="update('transit','routeId',$event)" /></label>
        <AppSwitch :label="t('Restrict transit client subnets')" :model-value="transit.mode==='manual'" :disabled="disabled" @update:model-value="update('transit','mode',$event?'manual':'auto')" />
        <label v-if="transit.mode==='manual'"><AppFieldLabel :text="t('Transit client subnets')" :help="t('Without a restriction, clients are detected from traffic arriving on the transit interface. This list limits the accepted source networks; it does not configure the router.')" /><AppTagInput :label="t('Transit client subnets')" :model-value="transit.subnets" :max-tags="16" placeholder="192.168.1.0/24" :disabled="disabled" @update:model-value="update('transit','subnets',$event)" /></label>
      </template>
    </div>

    <h4 v-if="hasWifi && modelValue.client.type==='ap'">{{t('Беспроводная клиентская сеть')}}</h4>
    <h4 v-else-if="modelValue.client.type==='ethernet'">{{t('Проводная клиентская сеть')}}</h4>
    <template v-if="(hasWifi && modelValue.client.type==='ap') || modelValue.client.type==='ethernet'">
      <div class="form-section">
        <AppSwitch v-if="modelValue.client.type==='ap'" :label="t('Enable wireless network')" :model-value="wirelessEnabled" :disabled="disabled" @update:model-value="update('client','enabled',$event)" />
        <template v-if="modelValue.client.type==='ethernet' || wirelessEnabled">
          <div class="form-section network-field-row">
            <div class="network-interface-field"><NetworkInterfaceTabs :model-value="modelValue.client.interface" :label="t('Выход (клиенты)')" :interfaces="clientInterfaces" :disabled="disabled" @update:model-value="update('client','interface',$event)" /></div>
          </div>
          <div v-if="modelValue.client.type==='ap'" class="form-section network-field-row">
            <label>SSID<AppInput :model-value="modelValue.client.ssid" maxlength="32" :disabled="disabled" @update:model-value="update('client','ssid',$event)" /></label>
            <label>{{t('Пароль Wi-Fi')}}<AppPasswordInput :model-value="modelValue.client.password" autocomplete="new-password" minlength="8" maxlength="63" :disabled="disabled" @update:model-value="update('client','password',$event)" /></label>
          </div>
          <div v-if="modelValue.client.type==='ethernet'" class="form-section network-field-row">
            <label>{{t('VLAN ID (необязательно)')}}<AppInput :model-value="modelValue.client.vlanId" type="number" min="1" max="4094" :disabled="disabled" @update:model-value="update('client','vlanId',$event)" /></label>
          </div>
          <div class="form-section network-field-row">
            <label>{{t('Подсеть клиентов')}}<AppInput :model-value="modelValue.client.subnet" placeholder="10.10.0.1/24" :disabled="disabled" @update:model-value="update('client','subnet',$event)" /></label>
            <label>{{t('DHCP от')}}<AppInput :model-value="modelValue.dhcp.start" :disabled="disabled" @update:model-value="update('dhcp','start',$event)" /></label>
            <label>{{t('DHCP до')}}<AppInput :model-value="modelValue.dhcp.end" :disabled="disabled" @update:model-value="update('dhcp','end',$event)" /></label>
          </div>
        </template>
      </div>
    </template>
    <template v-if="modelValue.client.type==='ap'">
      <h4>{{t('Проводная клиентская сеть')}}</h4>
      <div class="form-section">
        <AppSwitch :label="t('Включить проводную сеть')" :model-value="modelValue.wired.enabled" :disabled="disabled" @update:model-value="update('wired','enabled',$event)" />
        <template v-if="modelValue.wired.enabled">
          <div class="network-field-row">
            <div class="network-interface-field"><NetworkInterfaceTabs :label="t('Проводной порт')" :model-value="modelValue.wired.interface" :interfaces="wiredOptions" :disabled="disabled" @update:model-value="update('wired','interface',$event)" /></div>
            <label>{{t('VLAN ID (необязательно)')}}<AppInput :model-value="modelValue.wired.vlanId" type="number" min="1" max="4094" :disabled="disabled" @update:model-value="update('wired','vlanId',$event)" /></label>
          </div>
          <div class="network-field-row">
            <label>{{t('Подсеть проводных клиентов')}}<AppInput :model-value="modelValue.wired.subnet" :disabled="disabled" @update:model-value="update('wired','subnet',$event)" /></label>
            <label>{{t('Проводной DHCP от')}}<AppInput :model-value="modelValue.wired.dhcp.start" :disabled="disabled" @update:model-value="updateWiredDhcp('start',$event)" /></label>
            <label>{{t('Проводной DHCP до')}}<AppInput :model-value="modelValue.wired.dhcp.end" :disabled="disabled" @update:model-value="updateWiredDhcp('end',$event)" /></label>
          </div>

        </template>
      </div>
    </template>
  </div>
</template>
<style scoped>
.network-fields h4{margin:0}
.network-fields>h4:not(:first-child){position:relative;padding-top:var(--space-8)}
.network-fields>h4:not(:first-child)::before{content:"";position:absolute;top:0;inset-inline:calc(-1 * var(--network-card-padding,var(--space-6)));height:1px;background:var(--color-border-subtle)}

.network-fields{--network-single-field-width:calc((100% - var(--space-6)) / 2);container-type:inline-size;display:grid;gap:var(--space-6);min-width:0}
.network-field-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:var(--space-6);margin:0}
.network-field-row label{min-width:0}
.network-fields .form-section:not(.network-field-row)>label:not(.app-switch),
.network-field-row>label:only-of-type{grid-column:1 / -1;width:var(--network-single-field-width);justify-self:start}
.network-field-row>.network-interface-field{grid-column:1 / -1}
.network-interface-field{display:flex;flex-direction:column;gap:var(--space-2);min-width:0;font-size:var(--font-size-label-m);color:var(--color-text-label)}
@container(max-width:503px){
  .network-fields .form-section:not(.network-field-row)>label:not(.app-switch),
  .network-field-row>label:only-of-type{width:100%}
}
@media(max-width:600px){.network-fields{--network-single-field-width:100%}}
</style>
