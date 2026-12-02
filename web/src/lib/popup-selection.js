// A touch tap can end without a compatibility click on iOS. Commit on pointerup,
// but leave scrolling/cancellation alone and consume any subsequent duplicate click.
export function popupSelection(choose){
 let gesture,lastTap;
 function consumeRetargetedClick(event){
  const doc=event.currentTarget.ownerDocument;
  if(!doc)return;
  const x=event.clientX,y=event.clientY;
  const types=['mousedown','mouseup','click'],capture={capture:true};
  const clear=()=>{clearTimeout(timer);for(const type of types)doc.removeEventListener(type,consume,capture);doc.removeEventListener('pointerdown',clear,capture);};
  const consume=next=>{
   if(next.detail===0 || Math.hypot(next.clientX-x,next.clientY-y)>25)return;
   next.preventDefault();next.stopImmediatePropagation();
   if(next.type==='click')clear();
  };
  const timer=setTimeout(clear,800);
  for(const type of types)doc.addEventListener(type,consume,capture);
  // A new physical press is a new intent, even on the same screen position.
  doc.addEventListener('pointerdown',clear,capture);
 }
 return (option,hover)=>({
  pointerdown(event){
   lastTap=null;
   if(event.button!==0 || !event.isPrimary)return;
   event.preventDefault();
   if(event.pointerType==='mouse'){gesture=null;return;}
   const scroller=event.currentTarget.closest('.popup-list,.resolver-suggest');
   gesture={id:event.pointerId,target:event.currentTarget,x:event.clientX,y:event.clientY,scroller,scrollTop:scroller?.scrollTop,moved:false};
  },
  pointermove(event){
   if(gesture?.id===event.pointerId && Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)>9)gesture.moved=true;
   if(event.pointerType==='mouse')hover?.();
  },
  pointercancel(event){if(gesture)lastTap={target:gesture.target,time:event.timeStamp};gesture=null;},
  pointerup(event){
   const tap=gesture;gesture=null;
   if(tap)lastTap={target:tap.target,time:event.timeStamp};
   if(!tap || tap.id!==event.pointerId || tap.target!==event.currentTarget || tap.moved || Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>9 || tap.scroller?.scrollTop!==tap.scrollTop)return;
   const bounds=tap.target.getBoundingClientRect();
   if(event.clientX<bounds.left || event.clientX>bounds.right || event.clientY<bounds.top || event.clientY>bounds.bottom)return;
   event.preventDefault();event.stopPropagation?.();consumeRetargetedClick(event);lastTap={target:tap.target,time:event.timeStamp};choose(option);
  },
  click(event){
   event.stopPropagation?.();
   if(event.detail!==0 && lastTap?.target===event.currentTarget && event.timeStamp-lastTap.time<800){lastTap=null;event.preventDefault();return;}
   choose(option);
  },
 });
}
