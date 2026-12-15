export const roles={admin:['read','profiles:write','settings:write','users:write'],operator:['read','profiles:write'],viewer:['read']};
export const accessSections=[
 {id:'overview',page:'Обзор'},{id:'architecture',page:'Архитектура сети'},{id:'gateways',page:'Подключения'},
 {id:'rules',page:'Маршруты'},{id:'clients',page:'Клиенты'},{id:'access-points',page:'Точки доступа'},
 {id:'connections',page:'Журнал'},{id:'settings',page:'Настройки'}
];
const sectionIds=new Set(accessSections.map(section=>section.id));
function accessRow(role,row,id){
 const view=Object.hasOwn(roles,role) && sectionIds.has(id) && (id!=='access-points'||role==='admin') && (row===undefined || row?.view===true);
 return {view,edit:view && (role==='admin'||role==='operator'&&['gateways','connections'].includes(id)) && (row===undefined || row?.edit===true)};
}
export function defaultSectionAccess(role){return Object.fromEntries(accessSections.map(({id})=>[id,accessRow(role,undefined,id)]));}
export function normalizeSectionAccess(role,value={}){return Object.fromEntries(accessSections.map(({id})=>[id,accessRow(role,value?.[id],id)]));}
export function validateSectionAccess(role,value){
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(key=>!sectionIds.has(key)))throw Error('Invalid section permissions.');
 const defaults=defaultSectionAccess(role);
 for(const [id,row] of Object.entries(value))if(!row || typeof row!=='object' || Array.isArray(row) || Object.keys(row).some(key=>!['view','edit'].includes(key)) || typeof row.view!=='boolean' || typeof row.edit!=='boolean' || row.edit&&!row.view || row.view&&!defaults[id].view || row.edit&&!defaults[id].edit)throw Error('Invalid section permissions.');
 return normalizeSectionAccess(role,value);
}
export function parseSectionAccess(role,value){try{return validateSectionAccess(role,JSON.parse(value || '{}'));}catch{return normalizeSectionAccess(role,Object.fromEntries(accessSections.map(({id})=>[id,{view:false,edit:false}])));}}
export const storedSectionAccess=(role,value,isOwner=false)=>isOwner===true?defaultSectionAccess('admin'):parseSectionAccess(role,value);
export const sectionAllowed=(user,id,action='view')=>sectionIds.has(id) && ['view','edit'].includes(action) && (user?.isOwner===true || accessRow(user?.role,user?.sectionAccess?.[id],id)[action]);
export const sectionForPage=page=>accessSections.find(section=>section.page===page)?.id;
export const fullAdministrator=user=>user?.role==='admin' && !user.disabled && sectionAllowed(user,'settings','edit');
