import {ref} from 'vue';
import ExitDialog from '../components/ExitDialog.vue';
import AppButton from '../components/AppButton.vue';
export default {title:'Settings/Manual proxy'};
export const ProtocolScrollbar={render:()=>({components:{ExitDialog,AppButton},setup:()=>({open:ref(false)}),template:'<AppButton @click="open=true">Add proxy</AppButton><ExitDialog :open="open" initial-type="vless" @close="open=false" />'})};
