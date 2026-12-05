import test from 'node:test';
import assert from 'node:assert/strict';
import {formatDiagnosticDate} from '../web/src/lib/diagnostic-date.js';

test('diagnostic calendar dates follow the chosen language and preserve the original day',()=>{
 for(const [locale,expected] of [['en','12/05/2026'],['ru','05.12.2026'],['zh-CN','2026/12/05']])assert.equal(formatDiagnosticDate('2026-12-05',locale),expected);
 const previous=process.env.TZ;
 try{for(const zone of ['America/Los_Angeles','Pacific/Kiritimati']){process.env.TZ=zone;assert.equal(formatDiagnosticDate('2026-12-05','ru'),'05.12.2026');}}
 finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});
test('reference timestamps use locale-aware date/time and bad dates have a safe fallback',()=>{
 const value='2026-12-05T13:14:15Z';
 for(const locale of ['en','ru','zh-CN'])assert.equal(formatDiagnosticDate(value,locale,{includeTime:true}),new Intl.DateTimeFormat(locale,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(value)));
 for(const value of [undefined,null,'','invalid','2026-02-31'])assert.equal(formatDiagnosticDate(value,'ru'),'—');
 assert.equal(formatDiagnosticDate('2026-12-05','unknown'),'12/05/2026');
});
