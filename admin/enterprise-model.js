(function(root,factory){const m=factory();if(typeof module==="object"&&module.exports)module.exports=m;else root.SorgulenEnterprise=m;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const OPEN=new Set(["planned","active","paused","stopped"]);
const ISSUED=new Set(["issued","sent","paid","credited"]);
const dayFmt=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Oslo",year:"numeric",month:"2-digit",day:"2-digit"});
function day(value){if(value==null||value==="")return "";if(typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;const d=new Date(value);if(!Number.isFinite(d.getTime()))return "";const p=Object.fromEntries(dayFmt.formatToParts(d).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;}
function plus(d,n){const date=new Date(d+"T12:00:00Z");date.setUTCDate(date.getUTCDate()+n);return day(date);}
function ore(v){return v===null||v===""||!Number.isFinite(Number(v))?null:Math.round(Number(v)*100);}
function invoices(list,period,today){const a={invoiced:0,paid:0,outstanding:0,overdue:0,overdueCount:0,drafts:0,missingDates:0,unknownAmounts:0,unknownPayments:0,estimatedBalance:0,classes:{time:0,material:0,equipment:0,expense:0,other:0}};for(const i of list){const status=String(i.status||"");const amount=ore(i.amount);if(status==="draft"){a.drafts++;continue;}if(!ISSUED.has(status))continue;const sign=i.isCreditNote?-1:1;const date=day(i.issuedAt);
if(!date)a.missingDates++;else if(date.startsWith(period)){if(amount===null)a.unknownAmounts++;else a.invoiced+=sign*Math.abs(amount);for(const l of (i.issuedSnapshot?.lines||i.lines||[])){const v=ore(l.amount);if(v!==null){const k=Object.hasOwn(a.classes,l.sourceType)?l.sourceType:"other";a.classes[k]+=sign*Math.abs(v);}}}
if(status==="paid"&&!i.isCreditNote){const paid=day(i.paidAt);if(!paid||amount===null)a.unknownPayments++;else if(paid.startsWith(period))a.paid+=Math.abs(amount);}
if(["issued","sent"].includes(status)&&!i.isCreditNote){let value=null;const f=i.fiken;if(f?.syncStatus==="synced"&&Number.isSafeInteger(f.outstandingBalanceOre)&&f.outstandingBalanceOre>=0)value=f.outstandingBalanceOre;else if(amount!==null){value=Math.abs(amount);a.estimatedBalance++;}else a.unknownAmounts++;if(value!==null){a.outstanding+=value;if(day(i.dueDate)&&day(i.dueDate)<today&&value>0){a.overdue+=value;a.overdueCount++;}}}}
return a;}
function jobs(list){return list.filter(x=>x&&!x.trashedAt&&!x.isTest);}
function calendar(orders,bookings){const linked=new Set(orders.filter(x=>x.bookingId&&!x.trashedAt&&!x.isTest).map(x=>String(x.bookingId?._id||x.bookingId)));return [...jobs(orders).filter(x=>OPEN.has(x.status)&&day(x.jobDate)).map(x=>({id:String(x._id),kind:"job",date:day(x.jobDate),time:"",name:x.customerSnapshot?.name||"Ukjent kunde",service:x.serviceName||"Oppdrag",status:x.status})),...bookings.filter(x=>["planned","pending"].includes(x.status)&&day(x.date)&&!linked.has(String(x._id))).map(x=>({id:String(x._id),kind:"booking",date:day(x.date),time:x.bookingMode==="day"?"":String(x.time||""),name:x.customerName||"Ukjent kunde",service:x.serviceName||"Bestilling",status:x.status}))].sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time)||a.name.localeCompare(b.name,"no"));}
function receipts(orders){const out=[];for(const o of jobs(orders))for(const e of (o.additionalCosts||[])){out.push({id:String(e.entryId||""),orderId:String(o._id),name:o.customerSnapshot?.name||"Ukjent kunde",item:e.item||"Innkjøp",date:day(e.occurredAt),amount:ore(e.amount),hasReceipt:!!e.receiptUrl,billable:e.billable!==false});}return out.sort((a,b)=>b.date.localeCompare(a.date));}
function safePath(value){if(typeof value!=="string")return "";const p=value.replace(/^\/admin\//,"");return /^(hjem|felt|oppdrag|kunder|kunde|foresporsler|admin-dashboard|order-detail|broyting|fakturaer|faktura-detalj|faktura-ny|faktura-rediger|innboks|lager|fiken|utleie-bestillinger|statistikk|nettside|kundeportal|varslinger|autopilot|ai-studio)\.html(?:[?#][^\s<>]*)?$/.test(p)?p:"";}
function workday({orders,bookings,tasks,invoiceList,today}){
 const work=Array.isArray(orders)?jobs(orders):null;
 const cal=work&&Array.isArray(bookings)?calendar(work,bookings):null;
 const running=work?work.filter(x=>x.status==="active"||x.status==="paused"):null;
 const open=work?work.filter(x=>OPEN.has(x.status)):null;
 const currentIds=new Set((running||[]).map(x=>String(x._id)));
 const current=cal?cal.filter(x=>x.date===today&&!currentIds.has(x.id)):null;
 const upcoming=cal?cal.filter(x=>x.date>today&&x.date<=plus(today,7)):null;
 const overdue=cal?cal.filter(x=>x.date<today&&["planned","pending"].includes(x.status)):null;
 const priority={critical:0,high:1,medium:2,low:3};
 const sorted=Array.isArray(tasks)?[...tasks].sort((a,b)=>(priority[a.priority]??4)-(priority[b.priority]??4)):null;
 const finance=Array.isArray(invoiceList)?invoices(invoiceList,today.slice(0,7),today):null;
 return {work,running,open,current,upcoming,overdue,tasks:sorted,finance};
}
return {day,plus,ore,invoices,jobs,calendar,receipts,safePath,OPEN,workday};
});