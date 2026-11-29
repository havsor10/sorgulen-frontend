(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.SorgulenProjectControl=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const OPEN=new Set(["planned","active","paused","stopped"]),ISSUED=new Set(["issued","sent","paid","credited"]);
function cents(v){return v===null||v===undefined||v===""||!Number.isFinite(Number(v))?null:Math.round(Number(v)*100);}
function sum(items,amount){let known=0,missing=0;for(const x of items){const a=amount(x);if(a===null)missing++;else known+=a;}return {known,missing};}
function href(id){return "oppdrag.html?open="+encodeURIComponent(id);}
function controls(g,{today,complete=true}={}){
 const jobs=g.jobs||[],sources=g.sources||[],invoices=g.invoices||[],open=jobs.filter(w=>OPEN.has(w.status)),done=jobs.filter(w=>w.status==="completed");
 const draft=invoices.filter(i=>i.record.status==="draft"),pending=invoices.filter(i=>["issued","sent"].includes(i.record.status)&&!i.record.isCreditNote),shared=invoices.filter(i=>i.shared||i.unresolved),issued=invoices.filter(i=>!i.shared&&!i.unresolved&&ISSUED.has(i.record.status));
 const total=sum(issued,x=>{const v=cents(x.record.amount);return v===null?null:(x.record.isCreditNote?-1:1)*Math.abs(v);});
 const paid=sum(issued.filter(x=>!x.record.isCreditNote&&x.record.status==="paid"),x=>cents(x.record.amount));
 const expense=jobs.flatMap(w=>(w.additionalCosts||[]).map(e=>({...e,workOrderId:String(w._id)}))),materials=jobs.flatMap(w=>(w.materials||[]).map(e=>({...e,workOrderId:String(w._id)})));
 const directCost=sum(expense,x=>cents(x.amount)),materialCost=sum(materials,x=>x.purchaseUnitPrice==null||x.quantity==null?null:cents(Number(x.purchaseUnitPrice)*Number(x.quantity)));
 const seconds=sum(jobs,w=>Number.isFinite(w.currentWorkSeconds)&&w.currentWorkSeconds>=0?w.currentWorkSeconds:null);
 const findings=[];
 function add(code,level,title,detail,url){findings.push({id:g.key+":"+code,caseKey:g.key,level,title,detail,href:url});}
 const noReceipt=expense.filter(e=>!String(e.receiptUrl||"").trim());
 if(noReceipt.length)add("receipt","medium","Kontroller bilag",noReceipt.length+" utlegg mangler kvitteringslenke",href(noReceipt[0].workOrderId));
 const noPrice=materials.filter(e=>e.billable!==false&&e.unitPrice==null);
 if(noPrice.length)add("material-price","high","Materiale uten kundepris",noPrice.length+" fakturerbare materiallinjer",href(noPrice[0].workOrderId));
 const materialMissing=materials.filter(e=>e.purchaseUnitPrice==null);
 if(materialMissing.length)add("material-cost","medium","Materialkostnad mangler",materialMissing.length+" registreringer uten innkjøpspris",href(materialMissing[0].workOrderId));
 const late=open.filter(w=>w.status==="planned"&&typeof w.jobDate==="string"&&today&&w.jobDate<today);
 if(late.length)add("late","high","Kontroller tidligere planlagt arbeid",late.length+" oppdrag står fortsatt som planlagt",href(late[0]._id));
 const due=pending.filter(i=>i.record.dueDate&&today&&String(i.record.dueDate).slice(0,10)<today);
 if(due.length)add("due","high","Kontroller forfalte fakturaer",due.length+" fakturaer med åpen status – avstem betaling","faktura-detalj.html?id="+encodeURIComponent(due[0].record._id));
 if(shared.length)add("shared","medium","Felles eller ufullstendig fakturakobling",shared.length+" fakturaer må vurderes før økonomiske summer brukes","fakturaer.html");
 const completion=done.filter(w=>w.billingRequired!==false&&w.workflow?.canCreateInvoice===true);
 if(complete&&completion.length)add("billing-review","medium","Kontroller fakturagrunnlaget",completion.length+" ferdige oppdrag har fakturahandling tilgjengelig",href(completion[0]._id));
 let stage="unknown";
 if(open.some(w=>["active","paused","stopped"].includes(w.status)))stage="working";
 else if(open.length)stage="planned";
 else if(draft.length)stage="draft";
 else if(pending.length)stage="payment";
 else if(sources.some(s=>["pending","new","reviewed","offer","sent","accepted"].includes(s.record.status))&&!done.length)stage="intake";
 else if(done.length)stage="review";
 else if((jobs.length||sources.length)&&jobs.every(w=>w.status==="cancelled")&&sources.every(s=>["cancelled","declined","archived"].includes(s.record.status)))stage="cancelled";
 else if(issued.length)stage="invoiced";
 if(!complete&&["review","cancelled","invoiced"].includes(stage))stage="unknown";
 const labels={working:"Under arbeid",planned:"Planlagt",intake:"Henvendelse / tilbud",draft:"Fakturautkast",payment:"Åpen faktura",review:"Arbeid fullført – kontroll",cancelled:"Kansellert / avslått",invoiced:"Fakturert – kontroll",unknown:"Må avklares"};
 return {stage,stageLabel:labels[stage],findings,open:open.length,done:done.length,draft:draft.length,pending:pending.length,shared:shared.length,total,paid,directCost,materialCost,seconds,complete};
}
function portfolio(groups,options){const projects=groups.map(g=>({group:g,...controls(g,options)}));const rank={high:0,medium:1,low:2};return {projects,findings:projects.flatMap(p=>p.findings.map(f=>({...f,name:p.group.name,display:p.group.display}))).sort((a,b)=>(rank[a.level]??9)-(rank[b.level]??9)||a.id.localeCompare(b.id))};}
return {controls,portfolio,cents};
});