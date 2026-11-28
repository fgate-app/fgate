export function downloadJson(value,{filename,pretty=false}){
 const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,pretty?2:undefined)],{type:'application/json'})),link=document.createElement('a');
 try{link.href=url;link.download=filename;document.body.appendChild(link);link.click();}
 finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
