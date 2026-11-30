import {onMounted,onUnmounted} from 'vue';
export {popupPlacement} from './popup-geometry.js';

export function usePopupViewport(place){
 let viewport;
 onMounted(()=>{viewport=window.visualViewport;window.addEventListener('resize',place);window.addEventListener('freedomgate:overlay-settled',place);window.addEventListener('scroll',place,true);viewport?.addEventListener('resize',place);viewport?.addEventListener('scroll',place);});
 onUnmounted(()=>{window.removeEventListener('resize',place);window.removeEventListener('freedomgate:overlay-settled',place);window.removeEventListener('scroll',place,true);viewport?.removeEventListener('resize',place);viewport?.removeEventListener('scroll',place);});
}
// Native scrollbar presses can blur the input to the scroller, its modal, or null. Keep the
// list alive without cancelling the scrollbar's native mouse/touch behaviour.
export function usePopupBlur(getPopup,onDismiss){
 let pointerInside=false;
 function pointer(event){pointerInside=!!getPopup()?.contains(event.target);}
 function keyboard(event){pointerInside=false;if(getPopup() && ['Escape','Tab'].includes(event.key))onDismiss?.(event);}
 onMounted(()=>{document.addEventListener('pointerdown',pointer,true);document.addEventListener('keydown',keyboard,true);});
 onUnmounted(()=>{document.removeEventListener('pointerdown',pointer,true);document.removeEventListener('keydown',keyboard,true);});
 return event=>{const popup=getPopup();return pointerInside && (!event.relatedTarget || !!popup?.contains(event.relatedTarget) || event.relatedTarget===popup?.closest('dialog'));};
}
