import {sectionAllowed} from '../shared/section-access.js';
// Every data endpoint belongs to a section. Unclassified endpoints are denied
// to restricted accounts until their owner is explicitly assigned here.
export function requestSections(path,method){
 const write=!['GET','HEAD'].includes(method);
 if(path.startsWith('/api/auth/'))return null;
 if(['/api/status','/api/health','/api/changes/status','/api/section-context','/api/dns/engine'].includes(path))return null;
 if(path==='/api/dashboard/architecture')return ['architecture'];
 if(path==='/api/dashboard'||path.startsWith('/api/dashboard/')||path==='/api/network/traffic')return ['overview'];
 if(path.startsWith('/api/profiles')||path.startsWith('/api/connection-groups')||path.startsWith('/api/gateway-')||path.startsWith('/api/diagnostics/'))return ['gateways'];
 if(path.startsWith('/api/routes'))return ['rules'];
 if(path.startsWith('/api/clients'))return ['clients'];
 if(path.startsWith('/api/access-points'))return ['access-points'];
 if(path.startsWith('/api/connection-journal'))return ['connections'];
 if(path.startsWith('/api/service-icons')||path.startsWith('/api/rule-favicons'))return ['rules'];
 if(path.startsWith('/api/domain-lists'))return write?['settings']:['rules','settings'];
 if(path.startsWith('/api/zapret'))return write?['settings']:['settings','gateways'];
 if(path.startsWith('/api/setup'))return ['settings'];
 if(['/api/system','/api/settings'].includes(path)||/^\/api\/(?:system|dns|network|modules|configuration|telegram|users|logs|support)(?:\/|$)/.test(path))return ['settings'];
 return [];
}
export function requestAllowed(user,path,method){
 const sections=requestSections(path,method);
 if(sections===null)return true;
 const action=['GET','HEAD'].includes(method)&&!(/\/config$|\/key$|\/clients\/[^/]+\/config$/.test(path))?'view':'edit';
 return sections.some(id=>sectionAllowed(user,id,action));
}
