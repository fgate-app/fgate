// DNS can keep running while the user explicitly disables filtering.
export function adguardState(filter){return filter?.state==='running' && filter.protectionEnabled===false?'disabled':filter?.state;}
