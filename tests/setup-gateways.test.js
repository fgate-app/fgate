import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSetupGateway,setupGatewayOptions,setupGatewaySignature} from '../web/src/lib/setup-gateways.js';
test('shared gateway options preserve names, translate builtins and include Direct only once',()=>{
 const t=key=>({'setup.connection.direct':'Прямой выход','Шлюз':'Шлюз'}[key] || key),rows=[{id:'builtin-direct',engine:'direct',name:'Wrong label'},{id:'vpn',engine:'xray',name:'My VPN'}];
 assert.deepEqual(setupGatewayOptions(rows,t,{includeDirect:true}),[{value:'builtin-direct',label:'Прямой выход'},{value:'vpn',label:'My VPN'}]);
 assert.deepEqual(setupGatewayOptions(rows.slice(1),t),[{value:'vpn',label:'My VPN'}]);assert.equal(normalizeSetupGateway({id:'builtin-tor',engine:'tor',nameKey:'Wrong label'}).nameKey,undefined);
});
test('a label edit does not discard measurements while engine or revision changes do',()=>{
 const one=[{id:'vpn',engine:'xray',revision:1,name:'A'}];assert.equal(setupGatewaySignature(one),setupGatewaySignature([{...one[0],name:'B'}]));
 assert.notEqual(setupGatewaySignature(one),setupGatewaySignature([{...one[0],revision:2}]));assert.notEqual(setupGatewaySignature(one),setupGatewaySignature([{...one[0],engine:'outline'}]));
});
