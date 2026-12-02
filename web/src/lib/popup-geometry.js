// Fixed top-layer coordinates are relative to the layout viewport. The keyboard
// and pinch zoom can shrink and pan only the visual viewport.
export function popupViewport(){
 const viewport=window.visualViewport;
 const left=viewport?.offsetLeft || 0,top=viewport?.offsetTop || 0;
 const width=viewport?.width ?? window.innerWidth,height=viewport?.height ?? window.innerHeight;
 return {left,top,width,height,right:left+width,bottom:top+height};
}
export function popupPlacement(anchor,contentHeight,{gap=6,margin=8,width,align='start'}={}){
 const rect=anchor.getBoundingClientRect(),viewport=popupViewport();
 const below=Math.max(0,viewport.bottom-margin-rect.bottom-gap);
 const above=Math.max(0,rect.top-gap-viewport.top-margin);
 const flip=below<Math.min(contentHeight,240) && above>below;
 // The anchor itself can be covered by the keyboard. Space above that anchor
 // must never exceed the visual viewport, even when opening upwards.
 const maxHeight=Math.max(0,Math.min(contentHeight,flip?above:below,viewport.height-margin*2));
 const popupWidth=Math.min(width ?? rect.width,Math.max(0,viewport.width-margin*2));
 const left=Math.max(viewport.left+margin,Math.min(align==='end'?rect.right-popupWidth:rect.left,viewport.right-popupWidth-margin));
 const top=Math.max(viewport.top+margin,Math.min(flip?rect.top-gap-maxHeight:rect.bottom+gap,viewport.bottom-margin-maxHeight));
 return {position:'fixed',left:left+'px',top:top+'px',bottom:'auto',right:'auto',width:popupWidth+'px',maxHeight:maxHeight+'px',margin:'0','--popup-flip':flip?'1':'0'};
}
