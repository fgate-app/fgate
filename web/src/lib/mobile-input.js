// Touch devices open forms and lists without summoning a software keyboard.
export function usesTouchInput(){return window.matchMedia('(hover: none) and (pointer: coarse)').matches;}

export function configureInputViewport(){
 const ios=/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
 const viewport=document.querySelector('meta[name="viewport"]');
 // Safari suppresses its small-field focus zoom with this limit. Other browsers
 // retain their normal viewport; control typography stays shared with desktop.
 if(ios && viewport && !viewport.content.includes('maximum-scale'))viewport.content+=',maximum-scale=1';
}
