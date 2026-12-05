// A reference lookup describes hosting, never a blocking cause or reachability.
export function diagnosticHosting(cdn={}){
 const metadata=cdn.metadata || {},addresses=cdn.addresses || [];
 const known=addresses.filter(row=>['in-source','not-in-source'].includes(row.state));
 const matched=known.filter(row=>row.state==='in-source');
 const complete=metadata.loaded && addresses.length>0 && known.length===addresses.length;
 const noMatch=complete && !matched.length;
 const message=!addresses.length?'The website’s hosting service could not be identified from the checked server addresses.'
  :!metadata.loaded?'There is not enough reference information to identify this server.'
  :!known.length?'The check did not obtain a real website server address that could be compared with the list.'
  :known.length!==addresses.length?'Only some website server addresses could be identified. The available information does not describe all of the website’s servers.'
  :matched.length?'At least one website server address is in Cloudflare’s published list.'
  :'The website’s hosting service could not be identified from the checked server addresses.';
 return {id:'website-hosting',title:'Website hosting',state:complete?'ok':'unavailable',
  statusMessage:!complete?'Could not fully determine':matched.length?'Cloudflare detected':'Hosting service not identified',
  description:!matched.length?'This check identifies the services used by the website’s servers. The result does not explain problems accessing the website.':'Cloudflare helps websites load and protects them. This check looks for its servers; it does not explain problems accessing a website.',message,
  rows:[...(noMatch?[{label:'Website IP addresses',message:'{addresses}',params:{addresses:addresses.map(row=>row.address).join(', ')}}]:addresses.map(row=>({target:row.address,message:row.reason==='synthetic-dns-address'?'This is a substitute address used by the local DNS service, not the website server address.':row.state==='in-source'?'This server address is listed by Cloudflare.':'There is not enough reference information to identify this server.'}))),
   ...(metadata.loaded && matched.length?[{label:'Address list retrieved',message:'{date}',params:{date:metadata.fetchedAt},dateTime:true},{label:'List version',message:'{version}',params:{version:metadata.sha256?.slice(0,7) || '—'}},...(metadata.stale?[{label:'Reference freshness',message:'The address list is old. Update it in Modules, then repeat the check.'}]:[])]:[])],
 };
}
