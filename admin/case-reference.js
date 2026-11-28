(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.SorgulenCaseRef=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
function id(value){const v=String(value?._id||value||"").toLowerCase();return /^[a-f0-9]{24}$/.test(v)?v:"";}
function code(type,value){const v=id(value);return v&&["B","F","O"].includes(type)?"SG-"+type+"-"+BigInt("0x"+v).toString(36).toUpperCase().padStart(19,"0"):"";}
function workNumber(work){return code("O",work?._id);}
function workCase(work){return code("B",work?.bookingId)||code("F",work?.requestId)||workNumber(work);}
function alias(value){return Number.isSafeInteger(value)&&value>0?"SG-"+value:"";}
function label(work){return alias(work?.sourceRefNumber)||workCase(work);}
function build(data){
 const groups=new Map(), jobCases=new Map(), invoicesById=new Map(), unresolved=[];
 const get=(key,kind)=>{if(!key)return null;if(!groups.has(key))groups.set(key,{key,kind,aliases:[],sources:[],jobs:[],invoices:[]});return groups.get(key);};
 function addAlias(g,value){const a=alias(value);if(a&&!g.aliases.includes(a))g.aliases.push(a);}
 for(const [type,items] of [["B",data.bookings||[]],["F",data.requests||[]]])for(const x of items){const key=code(type,x._id),g=get(key,type);if(!g)continue;g.sources.push({type,record:x});addAlias(g,x.refNumber);}
 for(const w of data.jobs||[]){if(!id(w._id)||w.trashedAt||w.isTest)continue;const key=workCase(w),g=get(key,key.split("-")[1]);if(!g)continue;g.jobs.push(w);jobCases.set(id(w._id),key);addAlias(g,w.sourceRefNumber);}
 for(const i of data.invoices||[])if(id(i._id))invoicesById.set(id(i._id),i);
 const memo=new Map();
 function invoiceLinks(i,visited=new Set()){
  const iid=id(i._id);if(iid&&memo.has(iid))return memo.get(iid);
  if(iid&&visited.has(iid))return {keys:[],missing:true};
  const next=new Set(visited);if(iid)next.add(iid);
  const keys=new Set(),missingIds=new Set();
  const addWork=v=>{const wid=id(v);if(!wid)return;const k=jobCases.get(wid);if(k)keys.add(k);else missingIds.add(wid);};
  if(i.isCreditNote&&id(i.creditsInvoiceId)){const original=invoicesById.get(id(i.creditsInvoiceId));if(original){const result=invoiceLinks(original,next);if(iid)memo.set(iid,result);return result;}}
  if(i.sourceType==="booking"&&id(i.sourceId))keys.add(code("B",i.sourceId));
  if(i.sourceType==="request"&&id(i.sourceId))keys.add(code("F",i.sourceId));
  if(i.sourceType==="workOrder")addWork(i.sourceId);
  for(const entry of [...(Array.isArray(i.sourceEntryKeys)?i.sourceEntryKeys:[]),...(Array.isArray(i.basisSnapshot?.sourceEntryKeys)?i.basisSnapshot.sourceEntryKeys:[])])addWork(String(entry).split(":")[0]);
  addWork(i.basisSnapshot?.workOrderId);
  const result={keys:[...keys].filter(Boolean),missing:missingIds.size>0||(!keys.size&&["workOrder","booking","request"].includes(i.sourceType))};if(iid)memo.set(iid,result);return result;
 }
 for(const i of data.invoices||[]){const l=invoiceLinks(i);for(const k of l.keys){const g=get(k,k.split("-")[1]);g.invoices.push({record:i,shared:l.keys.length>1||l.missing,unresolved:l.missing});}if(!l.keys.length||l.missing)unresolved.push(i);}
 const aliasOwners=new Map();for(const g of groups.values())for(const a of g.aliases){if(!aliasOwners.has(a))aliasOwners.set(a,new Set());aliasOwners.get(a).add(g.key);}
 for(const g of groups.values()){g.display=g.aliases.length===1&&aliasOwners.get(g.aliases[0])?.size===1?g.aliases[0]:g.key;
  g.name=g.sources[0]?.record.customerName||g.jobs[0]?.customerSnapshot?.name||g.invoices[0]?.record.customerName||"Kunde ikke tilgjengelig";
  g.title=g.sources[0]?.record.serviceName||g.sources[0]?.record.serviceCategoryLabel||g.jobs[0]?.serviceName||"Sak";
  g.date=[...g.sources.map(s=>s.record.createdAt||s.record.date),...g.jobs.map(w=>w.createdAt||w.jobDate),...g.invoices.map(x=>x.record.createdAt)].filter(Boolean).map(String).sort().at(-1)||"";
  g.search=[g.key,g.display,...g.aliases,g.name,g.title,...g.jobs.map(w=>workNumber(w)),...g.invoices.map(x=>x.record.invoiceNumber||"")].join(" ").toLowerCase();
 }
 return {cases:[...groups.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key)),unresolved,jobCases};
}
return {id,code,workNumber,workCase,alias,label,build};
});