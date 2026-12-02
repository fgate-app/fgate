import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sectionHelp} from '../web/src/lib/section-help.js';
import {pagePaths} from '../web/src/lib/routes.js';
test('navigation help covers every non-settings section and every supported locale',()=>{
 assert.deepEqual(Object.keys(sectionHelp).sort(),[...Object.keys(pagePaths),'Маршруты'].sort());
 assert.equal(sectionHelp['Настройки'],undefined);
 for(const locale of ['en','ru','zh-CN']){
  const dictionary=JSON.parse(readFileSync(new URL('../web/src/locales/'+locale+'.json',import.meta.url)));
  assert.ok(dictionary['sectionHelp.label']);
  for(const sections of Object.values(sectionHelp))for(const item of sections){assert.ok(dictionary['sectionHelp.'+item.text]);if(item.title)assert.ok(dictionary[item.title],item.title+' in '+locale);}
 }
 assert.equal(sectionHelp['Подключения'].length,3);assert.equal(sectionHelp['Маршруты'].length,3);assert.equal(sectionHelp['Журнал'].length,3);
});
