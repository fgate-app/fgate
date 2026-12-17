// Local Storybook adapter; never applies a configuration or sends credentials.
export function createSetupConfigurationFixture(){
 return async(path,options={})=>{
  const body=JSON.parse(options.body || '{}');
  if(!['configuration/preview','configuration/restore'].includes(path))throw Error('API method not found.');
  if(body.file?.format!=='freedomgate-configuration')throw Error('Invalid configuration file.');
  if(typeof body.secret!=='string' || body.secret.length<16)throw Error('Invalid configuration file.');
  if(path==='configuration/preview')return {gateways:4,rules:6,users:1,network:true,missingInterfaces:[]};
  if(body.confirm!==true)throw Error('Confirm configuration replacement.');
  return {ok:true,restarting:true};
 };
}
