import {popupPlacement,popupViewport} from './popup-geometry.js';

// Measure at the final width before the entry animation starts. Measuring text
// first at its unconstrained width gives the wrong height after line wrapping.
export function placeHelpPopup(anchor,popup,{width=360,maxHeightRatio=1}={}){
 if(!anchor || !popup)return;
 const viewport=popupViewport(),scrollTop=popup.scrollTop;
 popup.style.width=Math.min(width,Math.max(0,viewport.width-16))+'px';
 popup.style.maxHeight='none';
 const border=popup.offsetHeight-popup.clientHeight;
 const height=Math.min(popup.scrollHeight+border,viewport.height*maxHeightRatio);
 const position=popupPlacement(anchor,height,{width});
 Object.assign(popup.style,position);
 popup.scrollTop=scrollTop;
 return position;
}
