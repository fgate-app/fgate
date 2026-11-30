// Only reload the modules screen at the persisted application/module boundary.
// A fresh page already running the new code must never enter a reload loop.
export function shouldReloadUpdatedInterface(loadedVersion,system){
 return !!loadedVersion && system?.phase==='modules' && system.state==='installing' && typeof system.current==='string' && system.current!=='—' && system.current!==loadedVersion;
}
