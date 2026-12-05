import {onMounted,onBeforeUnmount} from 'vue';

// Keep dismissal and viewport subscriptions identical for field and page help.
export function useHelpPopupEvents({outside,escape,reposition}){
 const events=[[document,'pointerdown',outside],[document,'focusin',outside],[document,'keydown',escape],[window,'resize',reposition],[window,'scroll',reposition,true]];
 if(window.visualViewport)events.push([window.visualViewport,'resize',reposition]);
 onMounted(()=>{for(const [target,name,handler,capture] of events)target.addEventListener(name,handler,capture);});
 onBeforeUnmount(()=>{for(const [target,name,handler,capture] of events)target.removeEventListener(name,handler,capture);});
}
