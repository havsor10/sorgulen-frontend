"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root,file),"utf8");
const fixtures = [
  ["diverse-pris-info.html", "diverse-arbeid", "Diverse arbeid"],
  ["takrennevask-pris-info.html", "takrennevask", "Takrennevask og rens"],
  ["dunkvask-pris-info.html", "dunkvask", "Vask av søppeldunker"]
];

function element(value="") {
  const listeners={}; const hidden=new Set(["pe-hidden"]);
  return {value, listeners, textContent:"", disabled:false, dataset:{}, style:{},
    classList:{add(x){hidden.add(x)},remove(x){hidden.delete(x)},contains(x){return hidden.has(x)},toggle(x,v){v?hidden.add(x):hidden.delete(x)}},
    addEventListener(n,fn){listeners[n]=fn},setAttribute(){},scrollIntoView(){},focus(){},querySelectorAll(){return []}};
}

for(const [file,key,label] of fixtures) {
  test(file+" has a real estimator route and no unsupported promises",()=>{
    const html=read("tjenester/"+file);
    assert.ok(html.includes("prisestimat.html?service="+key));
    assert.doesNotMatch(html,/kontakt\.html\?service=|innen 60 minutter|chat-knappen nederst/i);
  });
  test(label+" survives click to a successful request payload",async()=>{
    const nodes=new Map();
    const get=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
    const pathChoice=element(); pathChoice.dataset.followup="call_visit";
    const calls=[];
    const doc={getElementById:get,querySelectorAll:s=>s==="[data-followup]"?[pathChoice]:[]};
    vm.runInNewContext(read("prisestimat.js"),{document:doc,window:{CONFIG:{API_BASE_URL:"https://qa.invalid/api"},location:{search:"?service="+key}},URLSearchParams,fetch:async(url,opts)=>{calls.push({url,body:JSON.parse(opts.body)});return {ok:true,json:async()=>({ok:true,requestId:"qa"})}}});
    assert.ok(get("peSelectedService").textContent.includes(label));
    get("peDesc").value="Fiktiv jobb";
    get("peAddress").value="Testadresse";
    get("peTiming").value="Fleksibel";
    get("peName").value="QA Kunde";
    get("pePhone").value="00000000";
    get("peEmail").value="qa@example.invalid";
    await get("peSubmit").listeners.click();
    pathChoice.listeners.click();
    await get("peSubmit").listeners.click();
    assert.equal(calls.length,1);
    assert.equal(calls[0].url,"https://qa.invalid/api/requests");
    assert.equal(calls[0].body.serviceCategoryLabel,label);
    assert.equal(calls[0].body.serviceCategory,key);
    assert.match(calls[0].body.description,/Fiktiv jobb/);
    assert.ok(calls[0].body.description.includes(label));
    assert.equal(get("peSuccess").classList.contains("pe-hidden"),false);
  });
}
