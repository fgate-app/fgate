import {reactive,ref} from 'vue';
import AppInput from '../components/AppInput.vue';
import AppTextarea from '../components/AppTextarea.vue';
import AppButton from '../components/AppButton.vue';
import AppSelect from '../components/AppSelect.vue';
import AppTagInput from '../components/AppTagInput.vue';
import AppDialog from '../components/AppDialog.vue';
import UserMenu from '../components/UserMenu.vue';
export default {title:'Components/Form contracts',args:{size:'m'}};
export const Interactive={render:args=>({
 components:{AppInput,AppTextarea,AppButton,AppSelect,AppTagInput,AppDialog,UserMenu},
 setup(){return {args,disabled:ref(false),profileOpen:ref(false),user:{username:'Demo'},state:reactive({text:'Initial',multiline:'First line',selected:'one',tags:[],members:[],clicks:0,submits:0,actions:0}),
 options:[{value:'one',label:'First'},{value:'blocked',label:'Unavailable',disabled:true},{value:'two',label:'Second'}],
 members:[{value:'a',label:'Alpha'},{value:'b',label:'Beta'},{value:'c',label:'Gamma'}]};},
 template:`<div class="form-section" style="max-width:480px;min-width:0">
 <AppButton data-testid="toggle-disabled" variant="secondary" @click="disabled=!disabled">Toggle disabled</AppButton>
 <form class="form-section" style="min-width:0" @submit.prevent="state.submits++">
 <label>Text<AppInput aria-label="Text" v-model="state.text" :size="args.size" :disabled="disabled" maxlength="20" action-icon="copy" action-label="Field action" @action="state.actions++"/></label>
 <label>Notes<AppTextarea aria-label="Notes" v-model="state.multiline" :size="args.size" :disabled="disabled" :rows="2"/></label>
 <label>Read only<AppInput aria-label="Read only" model-value="Fixed" readonly :size="args.size"/></label>
 <AppButton data-testid="action-button" :size="args.size" :disabled="disabled" @click="state.clicks++">Action</AppButton>
 <AppButton data-testid="submit-button" type="submit" :size="args.size" :disabled="disabled">Submit</AppButton>
 <AppButton data-testid="icon-button" icon-only variant="secondary" :size="args.size" :disabled="disabled" aria-label="Icon action" @click="state.actions++">+</AppButton>
 <label>Route<AppSelect v-model="state.selected" label="Route" :options="options" :size="args.size" :disabled="disabled"/></label>
 <label>Tags<AppTagInput label="Tags" v-model="state.tags" :size="args.size" :disabled="disabled"/></label>
 <label>Members<AppTagInput label="Members" v-model="state.members" :options="members" :max-tags="2" :size="args.size" :disabled="disabled"/></label>
 </form>
 <AppButton @click="profileOpen=true">Open profile host</AppButton>
 <AppDialog :open="profileOpen" title="Profile host" @close="profileOpen=false"><UserMenu :user="user" role-label="Admin"/></AppDialog>
 <output data-testid="model" style="overflow-wrap:anywhere;min-width:0">{{JSON.stringify(state)}}</output>
 </div>`
})};
