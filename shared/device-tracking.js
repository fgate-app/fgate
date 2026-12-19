export const DEVICE_TRACKING_LIMIT=128;
export const DEVICE_EVENT_TTL=300000;
export const DEVICE_TRACKING_LABEL='Track device state';
export const DEVICE_TRACKING_HELP='Track whether this device is online and whether its assigned gateway is available. Enable device notifications in Telegram settings to receive messages.';
export const DEVICE_EVENT_LABEL='Device and gateway state changes';
export const DEVICE_EVENT_HELP='Send notifications for devices with state tracking enabled, including when their assigned gateway becomes unavailable or recovers.';
export const deviceTrackingId=client=>client.transit?'ip:'+client.ip:'mac:'+String(client.mac || '').toLowerCase();
export const deviceEventKinds=new Set(['deviceOnline','deviceOffline','deviceGatewayFailed','deviceGatewayRestored','deviceGatewayDisabled','deviceGatewayMissing']);
const clean=value=>typeof value==='string' && value.length<=100 && !/[\x00-\x1f\x7f]/.test(value);
export function deviceEventDetails(input){
 if(!input || !Array.isArray(input.devices) || !input.devices.length || input.devices.length>DEVICE_TRACKING_LIMIT || !clean(input.routeName || ''))return null;
 const devices=[];
 for(const device of input.devices){
  if(!device || !clean(device.name) || typeof device.id!=='string' || !/^(mac:[0-9a-f:]{17}|ip:(?:\d{1,3}\.){3}\d{1,3})$/.test(device.id) || typeof device.ip!=='string' || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(device.ip))return null;
  devices.push({id:device.id,name:device.name,ip:device.ip});
 }
 return {devices,routeName:input.routeName || ''};
}
