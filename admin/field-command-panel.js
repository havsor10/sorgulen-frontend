(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.SorgulenFieldCommandPanel=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const paths={
 pause:'<circle cx="12" cy="12" r="9"/><path d="M10 9v6m4-6v6"/>',
 stop:'<rect x="5" y="5" width="14" height="14" rx="2"/>',
 play:'<path d="m8 5 12 7-12 7z"/>',
 camera:'<path d="M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z"/><circle cx="12" cy="13" r="4"/>',
 mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>',
 box:'<path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v8"/>',
 tool:'<path d="M14 6a5 5 0 0 0-6 6L3 17a2 2 0 0 0 4 4l6-6a5 5 0 0 0 6-6l-4 4-4-4z"/>',
 note:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
 check:'<path d="m5 12 5 5L19 7"/>',
 details:'<path d="M5 6h14M5 12h14M5 18h14"/>'
};
function icon(name){return '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+paths[name]+'</svg>';}
function esc(v){return String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");}
function controls(job){
 const id=String(job._id||"");if(!/^[a-f0-9]{24}$/i.test(id))return "";
 const details="oppdrag.html?open="+encodeURIComponent(id)+"&amp;from=field";
 const photos="kundeportal.html?fullscreen=1&amp;workOrderId="+encodeURIComponent(id)+"&amp;tab=images&amp;from=field";
 const timer=(action,label,style,symbol)=>'<button type="button" class="field-large-control '+style+'" data-job-action="'+action+'" data-id="'+esc(id)+'">'+icon(symbol)+'<strong>'+label+'</strong></button>';
 const reg=(type,label,symbol,extra="")=>'<button type="button" class="field-large-control field-register-control" data-open="'+type+'" data-job-id="'+esc(id)+'"'+extra+'>'+icon(symbol)+'<strong>'+label+'</strong></button>';
 let primary="";
 if(job.status==="active")primary=timer("pause","PAUSE","field-pause-control","pause")+timer("stop","STOPP ØKT","field-stop-control","stop");
 else if(job.status==="paused")primary=timer("resume","FORTSETT","field-start-control","play")+timer("stop","STOPP ØKT","field-stop-control","stop");
 else if(job.status==="stopped")primary=timer("resume","FORTSETT","field-start-control","play")+'<a class="field-large-control field-register-control" href="'+details+'">'+icon("details")+'<strong>Detaljer</strong></a>';
 else if(job.status==="planned")primary=timer("start","START OPPDRAG","field-start-control","play")+'<a class="field-large-control field-register-control" href="'+details+'">'+icon("details")+'<strong>Detaljer</strong></a>';
 else return "";
 // Photo storage already belongs to the customer portal. Do not imply that
 // these are private internal photos; all existing publish guards stay in place.
 const actions=reg("expense","Kvittering","camera",' data-receipt-first="1"')+
 reg("job-note","Dikter notat","mic",' data-dictation="1"')+
 reg("material","Materialer","box")+
 '<a class="field-large-control field-register-control" href="'+photos+'">'+icon("camera")+'<strong>Arbeidsbilder</strong><small>Kundeportal</small></a>'+
 reg("equipment","Utstyr","tool")+reg("job-note","Notat","note");
 const finishLabel=["active","paused"].includes(job.status)?"Stopp økta først · åpner oppdraget":"Åpner kontroll og ferdigstilling";
 return '<div class="field-command-actions">'+primary+'</div><div class="field-command-register">'+actions+'</div>'+
 '<a class="field-finish-control" href="'+details+'">'+icon("check")+'<span><strong>FERDIGSTILL OPPDRAG</strong><small>'+finishLabel+'</small></span></a>'+
 '<div class="field-command-extra">'+reg("time","Legg til tid","details")+'<a class="field-large-control field-register-control" href="'+details+'">'+icon("details")+'<strong>Alle detaljer</strong></a></div>';
}
return {controls,icon};
});