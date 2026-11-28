import {ref} from 'vue';
import AppSelect from '../components/AppSelect.vue';
import AppTagInput from '../components/AppTagInput.vue';
import ResolverPicker from '../components/ResolverPicker.vue';
import AppDialog from '../components/AppDialog.vue';
import AppButton from '../components/AppButton.vue';
export default {title:'Components/Popup behavior'};
export const KeyboardAndScrollbar={render:()=>({
 components:{AppSelect,AppTagInput,ResolverPicker,AppDialog,AppButton},
 setup(){return {value:ref('0'),tags:ref([]),resolver:ref(''),dialog:ref(false),resolvers:Array.from({length:100},(_,i)=>({id:String(i),name:'Resolver '+i,vendor:'Test',region:'Глобальный',filtering:'none',ips:['192.0.2.1'],protocols:{doh:'https://example.com/dns-query'}})),options:Array.from({length:200},(_,i)=>({value:String(i),label:'Connection '+(i+1)}))};},
 template:`<div style="width:100%;max-width:480px;padding-top:var(--space-12);display:grid;gap:var(--space-6)">
 <label>Select<AppSelect label="Test select" v-model="value" :options="options"/></label>
 <label>Suggestions<AppTagInput label="Test tags" v-model="tags" suggest :suggestions="options" @suggestion="tags=[...tags,$event.value]"/></label>
 <ResolverPicker :resolvers="resolvers" @select="resolver=$event.name"/><output>{{resolver}}</output>
 <AppButton @click="dialog=true">Open dialog</AppButton>
 <AppDialog :open="dialog" title="Popup test" @close="dialog=false"><label>Dialog select<AppSelect label="Dialog select" v-model="value" :options="options"/></label></AppDialog>
 </div>`
})};
