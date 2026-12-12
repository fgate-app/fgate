// Stable wire contract shared by the engine, API and translated interface.
export const TRANSIT_DNS_ERROR='TRANSIT_FAKE_IP_CONFLICT';
export const TRANSIT_DNS_MESSAGE='Fake-IP range {range} overlaps local network {conflict}. Choose a non-overlapping DNS range and route it through FreedomGate on your router. The previous configuration has been preserved.';

export function dnsErrorDetails(value){
 if(value?.code!==TRANSIT_DNS_ERROR)return {};
 const {range,conflict}=value.parameters || {};
 if(typeof range!=='string' || typeof conflict!=='string')return {};
 return {code:TRANSIT_DNS_ERROR,messageKey:TRANSIT_DNS_MESSAGE,parameters:{range,conflict}};
}
