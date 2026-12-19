import {deviceEventDetails,deviceEventKinds,DEVICE_EVENT_TTL} from '../shared/device-tracking.js';
import {telegramCategories,isTelegramChatId} from './telegram-settings.js';
export const TELEGRAM_QUEUE_LIMIT=50,TELEGRAM_TTL=3600000;
const kinds=new Set(['failed','restored','changed','switched','updated','updateFailed','backupFailed',...deviceEventKinds]);
export const telegramDeliveryErrors=new Set(['Could not send the Telegram test notification.','Telegram rejected the notification.','Telegram delivery is unavailable; retry scheduled.','Telegram delivery failed; retry limit reached.']);
const record=value=>!!value && typeof value==='object' && !Array.isArray(value);
const time=value=>typeof value==='number' && Number.isFinite(value) && value>=0;
const scalar=value=>typeof value==='boolean' || typeof value==='string' && value.length<=160 || typeof value==='number' && Number.isFinite(value);
export function telegramState(input,{cursor,now}){
 const source=record(input)?input:{};
 const queue=(Array.isArray(source.queue)?source.queue:[]).filter(e=>record(e) && telegramCategories.includes(e.category) && kinds.has(e.kind) && (e.category!=='devices' || deviceEventKinds.has(e.kind) && deviceEventDetails(e.details)) && typeof e.key==='string' && e.key.length<=160 && typeof e.component==='string' && e.component.length<=160 && time(e.at) && now-e.at<(e.category==='devices'?DEVICE_EVENT_TTL:TELEGRAM_TTL) && e.at<=now && Number.isInteger(e.attempts) && e.attempts>=0 && e.attempts<8 && time(e.nextAt) && (e.chatId===undefined || isTelegramChatId(e.chatId))).slice(-TELEGRAM_QUEUE_LIMIT).map(({category,kind,component,key,at,attempts,nextAt,chatId,details})=>({category,kind,component,key,at,attempts,nextAt,...(chatId?{chatId}:{}),...(deviceEventDetails(details)?{details:deviceEventDetails(details)}:{})}));
 const observations=Object.fromEntries(Object.entries(record(source.observations)?source.observations:{}).filter(([key,e])=>key.length<=160 && record(e) && scalar(e.value) && scalar(e.pending) && time(e.since)).slice(-1000).map(([key,e])=>[key,{value:e.value,pending:e.pending,since:Math.min(e.since,now)}]));
 return {cursor:Number.isSafeInteger(source.cursor) && source.cursor>=0?Math.min(source.cursor,cursor):cursor,queue,observations,enabledSince:time(source.enabledSince)?source.enabledSince:now,lastAttempt:time(source.lastAttempt)?source.lastAttempt:0,retryAt:time(source.retryAt)?source.retryAt:0,lastDelivered:time(source.lastDelivered)?source.lastDelivered:null,error:telegramDeliveryErrors.has(source.error)?source.error:null};
}
