import test from 'node:test';
import assert from 'node:assert/strict';
import {placeHelpPopup} from '../web/src/lib/help-popup.js';
test('help measures wrapped content at the final viewport width, includes borders and preserves scroll',()=>{
 const previous=globalThis.window;
 globalThis.window={innerWidth:390,innerHeight:420};
 try{
  const style={},popup={style,scrollTop:35,clientHeight:100,offsetHeight:102,get scrollHeight(){assert.equal(style.width,'360px');assert.equal(style.maxHeight,'none');return 290;}};
  const anchor={getBoundingClientRect:()=>({left:355,right:379,top:370,bottom:394,width:24,height:24})};
  const position=placeHelpPopup(anchor,popup);
  assert.equal(position['--popup-flip'],'1');assert.equal(position.maxHeight,'292px');assert.equal(style.width,'360px');assert.equal(popup.scrollTop,35);assert.ok(Number.parseFloat(position.left)+360<=382);
  globalThis.window.innerWidth=300;Object.defineProperty(popup,'scrollHeight',{get(){assert.equal(style.width,'284px');return 600;}});
  const narrow=placeHelpPopup(anchor,popup,{maxHeightRatio:.65});assert.equal(narrow.maxHeight,'273px');assert.equal(style.width,'284px');
  assert.equal(placeHelpPopup(null,popup),undefined);
 }finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
});
