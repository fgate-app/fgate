// Pointer-driven row movement leaves the real table untouched until drop.
export function createTableRowDrag(table,{enabled=()=>true,onReorder=()=>{}}={}){
 const doc=table.ownerDocument,win=doc.defaultView;
 let hover=null,press=null,drag=null,ghost=null,line=null,frame=0,consumed=false,oldCursor='',oldSelect='';
 const handle=doc.createElement('span');handle.className='app-table-drag-handle';handle.setAttribute('aria-hidden','true');handle.dataset.testid='table-drag-helper';handle.innerHTML='<i></i><i></i><i></i>';handle.hidden=true;doc.body.append(handle);
 const movable=row=>enabled() && row?.parentElement?.tagName==='TBODY' && row.closest('table')===table && row.dataset.rowMovable==='true' && !!row.dataset.rowKey;
 const rows=()=>[...table.querySelectorAll('tbody>tr[data-row-key]')].filter(row=>movable(row) && row.getClientRects().length);
 const rowAt=target=>target?.closest?.('tr[data-row-key]');
 function hide(){hover=null;handle.hidden=true;}
 function locateHandle(row){if(!movable(row)){hide();return;}hover=row;const r=row.getBoundingClientRect();handle.style.left=r.left+'px';handle.style.top=(r.top+r.height/2)+'px';handle.hidden=false;}
 function pointerMove(event){if(event.pointerType==='touch'){hide();return;}if(drag || press)return;const row=rowAt(event.target);if(movable(row))locateHandle(row);else hide();}
 function leave(event){if(event.relatedTarget===handle || handle.contains(event.relatedTarget))return;if(!press)hide();}
 function down(event){
  if(event.button!==0 || event.pointerType==='touch' || !enabled())return;
  consumed=false;const row=event.currentTarget===handle?hover:rowAt(event.target);
  if(!movable(row) || event.target.closest?.('input:not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable=true]'))return;
  press={row,id:event.pointerId,x:event.clientX,y:event.clientY};
 }
 function start(event){
  const row=press.row,r=row.getBoundingClientRect();oldCursor=doc.body.style.cursor;oldSelect=doc.body.style.userSelect;doc.body.style.cursor='grabbing';doc.body.style.userSelect='none';win.getSelection()?.removeAllRanges();
  const clone=table.cloneNode(false),body=doc.createElement('tbody'),copy=row.cloneNode(true);clone.removeAttribute('id');clone.removeAttribute('data-testid');clone.classList.remove('table-loading');
  for(const node of copy.querySelectorAll('[id]'))node.removeAttribute('id');
  if(win.getComputedStyle(row).display==='table-row')[...copy.cells].forEach((cell,index)=>{cell.style.width=row.cells[index].getBoundingClientRect().width+'px';cell.style.minWidth=cell.style.width;cell.style.maxWidth=cell.style.width;});
  body.append(copy);clone.append(body);ghost=doc.createElement('div');ghost.className='app-table-row-ghost data-card';ghost.setAttribute('aria-hidden','true');ghost.inert=true;ghost.style.width=r.width+'px';ghost.append(clone);doc.body.append(ghost);clone.style.width='100%';
  line=doc.createElement('div');line.className='app-table-drop-line';line.dataset.testid='table-drop-line';line.hidden=true;doc.body.append(line);
  try{table.setPointerCapture(press.id);}catch{}
  drag={row,x:event.clientX,y:event.clientY,dx:press.x-r.left,dy:press.y-r.top,target:null};row.classList.add('app-table-row-source');hide();tick();
 }
 function targetAt(){
  const available=rows().filter(row=>row!==drag.row),tr=table.getBoundingClientRect();
  if(!available.length || drag.x<tr.left-24 || drag.x>tr.right+24 || drag.y<tr.top || drag.y>tr.bottom){drag.target=null;line.hidden=true;return;}
  let target=available[available.length-1],placement='after';
  for(const row of available){const r=row.getBoundingClientRect();if(drag.y<r.top+r.height/2){target=row;placement='before';break;}}
  const r=target.getBoundingClientRect();drag.target={id:drag.row.dataset.rowKey,targetId:target.dataset.rowKey,placement};line.style.left=tr.left+'px';line.style.width=tr.width+'px';line.style.top=(placement==='before'?r.top:r.bottom)+'px';line.hidden=false;
 }
 function scrollContainer(){let node=table.parentElement;while(node && node!==doc.body){const style=win.getComputedStyle(node);if(/auto|scroll/.test(style.overflowY) && node.scrollHeight>node.clientHeight)return node;node=node.parentElement;}return doc.scrollingElement;}
 function tick(){
  if(!drag)return;if(!movable(drag.row) || !drag.row.isConnected){cancel();return;}
  ghost.style.left=(drag.x-drag.dx)+'px';ghost.style.top=(drag.y-drag.dy)+'px';
  const node=scrollContainer(),r=node===doc.scrollingElement?{top:0,bottom:win.innerHeight}:node.getBoundingClientRect();
  if(drag.y<r.top+48)node.scrollTop-=Math.min(16,(r.top+48-drag.y)/3);else if(drag.y>r.bottom-48)node.scrollTop+=Math.min(16,(drag.y-r.bottom+48)/3);
  targetAt();frame=win.requestAnimationFrame(tick);
 }
 function move(event){
  if(!press || event.pointerId!==press.id)return;
  if(event.buttons===0){cancel();return;}
  if(!movable(press.row)){cancel();return;}
  if(!drag && Math.hypot(event.clientX-press.x,event.clientY-press.y)>=6)start(event);
  if(drag){event.preventDefault();drag.x=event.clientX;drag.y=event.clientY;}
 }
 function cleanup(){
  if(frame)win.cancelAnimationFrame(frame);frame=0;drag?.row.classList.remove('app-table-row-source');ghost?.remove();line?.remove();ghost=line=null;
  if(drag){doc.body.style.cursor=oldCursor;doc.body.style.userSelect=oldSelect;}const pointerId=press?.id;drag=press=null;if(pointerId!==undefined && table.hasPointerCapture(pointerId)){try{table.releasePointerCapture(pointerId);}catch{}}hide();
 }
 function up(event){if(!press || event.pointerId!==press.id)return;if(!drag){press=null;if(!table.matches(':hover') && !handle.matches(':hover'))hide();return;}drag.x=event.clientX;drag.y=event.clientY;targetAt();const result=drag.target,noChange=result && ((result.placement==='before' && drag.row.nextElementSibling?.dataset.rowKey===result.targetId) || (result.placement==='after' && drag.row.previousElementSibling?.dataset.rowKey===result.targetId));consumed=true;cleanup();if(result && !noChange)onReorder(result);}
 function cancel(){if(drag)consumed=true;cleanup();}
 function key(event){if(event.key==='Escape' && press){event.preventDefault();cancel();}}
 function fresh(){consumed=false;}
 function click(event){if(consumed && event.detail!==0){consumed=false;event.preventDefault();event.stopImmediatePropagation();}}
 function lost(){if(press)cancel();}
 function nativeDrag(event){if(press)event.preventDefault();}
 function refresh(){if(press && !movable(press.row))cancel();if(hover)locateHandle(hover);}
 table.addEventListener('pointermove',pointerMove);table.addEventListener('pointerleave',leave);table.addEventListener('pointerdown',down,true);table.addEventListener('dragstart',nativeDrag);table.addEventListener('lostpointercapture',lost);
 handle.addEventListener('pointerdown',down);handle.addEventListener('pointerleave',event=>{if(!table.contains(event.relatedTarget) && !press)hide();});
 doc.addEventListener('pointerdown',fresh,true);doc.addEventListener('pointermove',move,{passive:false});doc.addEventListener('pointerup',up,true);doc.addEventListener('pointercancel',cancel,true);doc.addEventListener('click',click,true);doc.addEventListener('keydown',key,true);win.addEventListener('blur',cancel);win.addEventListener('scroll',refresh,true);
 return {refresh,destroy(){cancel();handle.remove();table.removeEventListener('pointermove',pointerMove);table.removeEventListener('pointerleave',leave);table.removeEventListener('pointerdown',down,true);table.removeEventListener('dragstart',nativeDrag);table.removeEventListener('lostpointercapture',lost);doc.removeEventListener('pointerdown',fresh,true);doc.removeEventListener('pointermove',move);doc.removeEventListener('pointerup',up,true);doc.removeEventListener('pointercancel',cancel,true);doc.removeEventListener('click',click,true);doc.removeEventListener('keydown',key,true);win.removeEventListener('blur',cancel);win.removeEventListener('scroll',refresh,true);}};
}
