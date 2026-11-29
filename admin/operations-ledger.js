(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.SorgulenOperationsLedger=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
function num(v){return v===null||v===undefined||v===""||!Number.isFinite(Number(v))?null:Number(v);}
function cents(v){const n=num(v);return n===null?null:Math.round(n*100);}
function addAmount(acc,v){if(v===null)acc.unknown++;else acc.known+=v;}
const totals=()=>({known:0,unknown:0});
function activeOrders(orders){return (orders||[]).filter(w=>w&&!w.isTest&&!w.trashedAt);}
function ledger(orders,{day,caseRef}){
 if(!Array.isArray(orders))return null;
 const entries=[];
 for(const w of activeOrders(orders)){
  const common={orderId:String(w._id),caseKey:caseRef.workCase(w),reference:caseRef.label(w),customer:w.customerSnapshot?.name||"Ukjent kunde",service:w.serviceName||"Oppdrag",cancelled:w.status==="cancelled"};
  for(const e of w.additionalCosts||[])entries.push({...common,kind:"expense",id:String(e.entryId||""),name:e.item||"Utlegg",date:day(e.occurredAt),supplier:e.supplier||"",cost:cents(e.amount),receipt:Boolean(String(e.receiptUrl||"").trim()),billable:e.billable!==false,quantity:null,unit:""});
  for(const e of w.materials||[]){const q=num(e.quantity),cost=num(e.purchaseUnitPrice);entries.push({...common,kind:"material",id:String(e.entryId||""),name:e.item||"Materiale",date:day(e.createdAt),supplier:"",cost:q===null||cost===null?null:cents(q*cost),receipt:null,billable:e.billable!==false,quantity:q,unit:e.unit||"",inventory:e.source==="inventory",inventoryItemId:e.inventoryItemId||null});}
 }
 return entries.sort((a,b)=>b.date.localeCompare(a.date)||a.orderId.localeCompare(b.orderId)||a.id.localeCompare(b.id));
}
function filterLedger(entries,{query="",period="all",kind="all"}={}){
 const q=query.trim().toLowerCase();
 return entries.filter(x=>(period==="all"||x.date&&x.date.startsWith(period))&&(kind==="all"||kind==="missing"&&x.kind==="expense"&&!x.receipt||kind==="unknown"&&x.cost===null||kind===x.kind)&&(!q||[x.name,x.supplier,x.reference,x.caseKey,x.customer,x.service].join(" ").toLowerCase().includes(q)));
}
function summarize(entries){const expense=totals(),material=totals();let missingReceipt=0,undated=0;for(const x of entries){addAmount(x.kind==="expense"?expense:material,x.cost);if(x.kind==="expense"&&!x.receipt)missingReceipt++;if(!x.date)undated++;}return {expense,material,missingReceipt,undated,count:entries.length};}
function stock(items){if(!Array.isArray(items))return null;const live=items.filter(x=>!x.archivedAt),value=totals(),low=[],untracked=[],unknown=[];let empty=0;for(const x of live){if(x.trackStock===false){untracked.push(x);continue;}const qty=num(x.stockQuantity),price=num(x.purchaseUnitPrice),threshold=num(x.lowStockThreshold);if(qty===null){unknown.push(x);value.unknown++;continue;}if(qty===0)empty++;if(threshold!==null&&qty<=threshold)low.push(x);if(qty===0)addAmount(value,0);else addAmount(value,price===null?null:cents(qty*price));}return {count:live.length,value,low,empty,untracked,unknown,items:live};}
function equipment(orders){if(!Array.isArray(orders))return null;const groups=new Map();for(const w of activeOrders(orders))for(const e of w.equipment||[]){const name=String(e.item||"Uspesifisert utstyr"),key=JSON.stringify([String(e.rateCode||""),name]);if(!groups.has(key))groups.set(key,{name,rateCode:e.rateCode||"",orders:new Set(),minutes:0,missingMinutes:0,count:0,billableMinutes:0});const g=groups.get(key);g.orders.add(String(w._id));g.count++;const m=num(e.durationMinutes);if(m===null)g.missingMinutes++;else{g.minutes+=m;if(e.billable!==false)g.billableMinutes+=m;}}return [...groups.values()].map(g=>({...g,orders:g.orders.size})).sort((a,b)=>b.minutes-a.minutes||a.name.localeCompare(b.name,"nb"));}
return {ledger,filterLedger,summarize,stock,equipment};
});