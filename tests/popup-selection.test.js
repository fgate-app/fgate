import {test} from 'node:test';
import assert from 'node:assert/strict';
import {popupSelection} from '../web/src/lib/popup-selection.js';
function fixture(){const selected=[],scroller={scrollTop:0},target={closest:()=>scroller,getBoundingClientRect:()=>({left:0,top:0,right:100,bottom:44})};let time=0;const handlers=popupSelection(value=>selected.push(value))('chosen');const event=(overrides={})=>({button:0,isPrimary:true,pointerId:1,pointerType:'touch',currentTarget:target,clientX:20,clientY:20,timeStamp:++time,detail:1,preventDefault(){},...overrides});return {handlers,event,selected,scroller};}
test('touch commits without click, consumes compatibility click and accepts next tap',()=>{const {handlers:h,event:e,selected}=fixture();h.pointerdown(e());h.pointerup(e());assert.deepEqual(selected,['chosen']);h.click(e());assert.deepEqual(selected,['chosen']);h.pointerdown(e());h.pointerup(e());assert.equal(selected.length,2);});
test('drag, scroll, cancellation and release outside do not select even if click follows',()=>{for(const kind of ['drag','scroll','cancel','outside']){const {handlers:h,event:e,selected,scroller}=fixture();h.pointerdown(e());if(kind==='drag')h.pointermove(e({clientY:60}));if(kind==='scroll')scroller.scrollTop=20;if(kind==='cancel')h.pointercancel(e());else h.pointerup(e(kind==='outside'?{clientX:120}:{}));h.click(e());assert.deepEqual(selected,[],kind);}});
test('mouse and keyboard retain click selection',()=>{const {handlers:h,event:e,selected}=fixture();h.pointerdown(e({pointerType:'mouse'}));h.pointerup(e({pointerType:'mouse'}));assert.equal(selected.length,0);h.click(e({pointerType:'mouse'}));assert.equal(selected.length,1);h.click(e({detail:0}));assert.equal(selected.length,2);});

test('retargeted compatibility click is consumed on the document but a new press is allowed',()=>{
 const doc=new EventTarget(),scroller={scrollTop:0},target={ownerDocument:doc,closest:()=>scroller,getBoundingClientRect:()=>({left:0,top:0,right:100,bottom:44})};
 const h=popupSelection(()=>{})('choice'),touch={button:0,isPrimary:true,pointerId:1,pointerType:'touch',currentTarget:target,clientX:20,clientY:20,timeStamp:1,preventDefault(){}};
 h.pointerdown(touch);h.pointerup({...touch,timeStamp:2});
 const click=()=>{const event=new Event('click',{cancelable:true});Object.assign(event,{detail:1,clientX:20,clientY:20});doc.dispatchEvent(event);return event;};
 assert.equal(click().defaultPrevented,true);
 h.pointerdown(touch);h.pointerup({...touch,timeStamp:3});doc.dispatchEvent(new Event('pointerdown'));
 assert.equal(click().defaultPrevented,false);
});
