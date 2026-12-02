import {test} from 'node:test';
import assert from 'node:assert/strict';
import {popupPlacement} from '../web/src/lib/popup-geometry.js';
test('popup follows the visible viewport when keyboard shrinks and pans it',()=>{
 const previous=globalThis.window;
 try{
  globalThis.window={innerWidth:390,innerHeight:844,visualViewport:{offsetLeft:0,offsetTop:200,width:390,height:320}};
  const anchor={getBoundingClientRect:()=>({left:24,right:364,width:340,top:400,bottom:444})};
  let style=popupPlacement(anchor,4400);
  assert.equal(style['--popup-flip'],'1');assert.equal(style.top,'208px');assert.equal(style.maxHeight,'186px');
  assert.equal(style.left,'24px');assert.equal(style.width,'340px');
  window.visualViewport={offsetLeft:90,offsetTop:200,width:195,height:320};
  style=popupPlacement(anchor,44);
  assert.equal(style.left,'98px');assert.equal(style.width,'179px');
  assert.ok(parseFloat(style.top)>=208);assert.ok(parseFloat(style.top)+parseFloat(style.maxHeight)<=512);
 }finally{globalThis.window=previous;}
});
test('popup falls back without VisualViewport and never forces an unavailable minimum height',()=>{
 const previous=globalThis.window;
 try{
  globalThis.window={innerWidth:400,innerHeight:80};
  const style=popupPlacement({getBoundingClientRect:()=>({left:20,right:380,width:360,top:30,bottom:50})},440);
  assert.equal(style.maxHeight,'16px');assert.equal(style.top,'56px');
 }finally{globalThis.window=previous;}
});

test('keyboard-covered anchor cannot make an upward popup taller than the visible viewport',()=>{
 const previous=globalThis.window;
 try{
  globalThis.window={innerWidth:402,innerHeight:714,visualViewport:{offsetLeft:0,offsetTop:0,width:402,height:384}};
  const style=popupPlacement({getBoundingClientRect:()=>({left:36,right:366,width:330,top:479,bottom:523})},924);
  assert.equal(style['--popup-flip'],'1');assert.equal(style.top,'8px');assert.equal(style.maxHeight,'368px');
  assert.ok(parseFloat(style.top)+parseFloat(style.maxHeight)<=376);
  window.visualViewport.offsetTop=200;
  const shifted=popupPlacement({getBoundingClientRect:()=>({left:36,right:366,width:330,top:679,bottom:723})},924);
  assert.equal(shifted.top,'208px');assert.equal(shifted.maxHeight,'368px');
 }finally{globalThis.window=previous;}
});
