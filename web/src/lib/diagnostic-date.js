// Calendar dates retain their day in every time zone; timestamps use the
// browser's local time zone, as elsewhere in the interface.
export function formatDiagnosticDate(value,locale,{includeTime=false}={}){
 if(value===null || value===undefined || value==='')return '—';
 const calendarDate=typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
 const date=new Date(calendarDate?value+'T00:00:00Z':value);
 if(!Number.isFinite(date.getTime()) || calendarDate && date.toISOString().slice(0,10)!==value)return '—';
 const options={year:'numeric',month:'2-digit',day:'2-digit',...(calendarDate?{timeZone:'UTC'}:{}),...(includeTime?{hour:'2-digit',minute:'2-digit',second:'2-digit'}:{})};
 return new Intl.DateTimeFormat(['en','ru','zh-CN'].includes(locale)?locale:'en',options).format(date);
}
