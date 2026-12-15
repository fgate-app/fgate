// Calendar boundaries in the viewer's timezone. Advancing dates rather than
// assuming 24 hours preserves short/long daylight-saving days.
export function ruleTrafficBounds(period,now=Date.now()){
 const end=new Date(now);end.setHours(0,0,0,0);end.setDate(end.getDate()+1);
 const start=new Date(end);start.setDate(start.getDate()-({day:1,week:7,month:30}[period] || 1));
 const bounds=[start.getTime()];
 if(period==='day'){for(let time=start.getTime()+3600000;time<end.getTime();time+=3600000)bounds.push(time);}
 else {const cursor=new Date(start);while(true){cursor.setDate(cursor.getDate()+1);if(cursor>=end)break;bounds.push(cursor.getTime());}}
 bounds.push(end.getTime());return bounds;
}
