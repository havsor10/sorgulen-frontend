(function(){
"use strict";
const page=location.pathname.split("/").pop()||"index.html";
const query=new URLSearchParams(location.search);
const from=query.get("from");
let field=false;
try{field=localStorage.getItem("sorgulen_admin_mode")==="field";}catch(_){}
const operational=/^(felt|broyting)(?:[.-]|$)/.test(page);
const home=/^hjem(?:[.-]|$)/.test(page);
const landing=/^(oversikt|arbeidsoversikt)(?:[.-]|$)/.test(page);
const entry=/^(login|index)(?:[.-]|$)/.test(page);
const fullscreen=/^kundeportal(?:[.-]|$)/.test(page)&&query.get("fullscreen")==="1";
const fieldVisit=from==="field"||from==="snow"||(!home&&!entry&&field);
if(!operational&&!landing&&!fullscreen&&!fieldVisit)document.documentElement.dataset.adminTheme="office";
})();