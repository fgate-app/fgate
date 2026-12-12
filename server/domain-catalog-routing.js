import {transaction} from './database.js';

// Publish selected rule data before FilterPolicy reads it. Missing saved rows may
// otherwise prevent even its import phase from reaching the refresh action.
export async function refreshDomainRouting(store,apply){
 const before=store.db.prepare('SELECT id,domain_presets FROM route_groups').all();
 transaction(store.db,()=>store.refreshDomainPresets());
 const after=new Map(store.db.prepare('SELECT id,domain_presets FROM route_groups').all().map(row=>[row.id,row.domain_presets]));
 const changed=before.filter(row=>after.get(row.id)!==row.domain_presets);
 if(!changed.length)return false;
 try{await apply();return true;}
 catch(error){
  // Do not overwrite a later edit which no longer matches this preparation.
  transaction(store.db,()=>{const restore=store.db.prepare('UPDATE route_groups SET domain_presets=? WHERE id=? AND domain_presets=?');for(const row of changed)restore.run(row.domain_presets,row.id,after.get(row.id));});
  throw error;
 }
}
