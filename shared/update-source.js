export const UPDATE_SOURCE_FILE='system-update-source.json';
export function parseUpdateSource(text){
 const value=JSON.parse(text);
 if(!value || Array.isArray(value) || Object.keys(value).length!==1 || !['release','alpha'].includes(value.channel))throw Error('Invalid system update source.');
 return value.channel;
}
