"use strict";
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const root = path.join(__dirname, "..");
const clock = Date.now();
const dayFormatter = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Oslo", year:"numeric",month:"2-digit",day:"2-digit" });
const day = dayFormatter.format(clock);
const verified = { _id:"stop1",status:"queued",customerSnapshot:{name:"Dømekunde",address:"Fiktivvegen 10 A",phone:"40000000"},
  driveway:{cue:"Til høgre for den raude garasjen",revision:"demo-address-1",lat:61.59,lng:5.01} };
const second={_id:"stop2",status:"queued",customerSnapshot:{name:"Nabo",address:"Fiktivvegen 10 B"},driveway:null};
(async()=>{
 const srv=http.createServer((req,res)=>{
   const rel=new URL(req.url,"http://localhost").pathname;
   if(rel==="/config.js"){res.setHeader("Content-Type","text/javascript");return res.end("window.CONFIG={API_BASE_URL:location.origin+'/api'}");}
   const file=path.join(root,rel);
   if(!/^\/admin\/broytesjafor\.(html|css|js)$/.test(rel)){res.statusCode=404;return res.end();}
   res.setHeader("Content-Type",rel.endsWith(".css")?"text/css":rel.endsWith(".js")?"text/javascript":"text/html; charset=utf-8");
   fs.createReadStream(file).pipe(res);
 });
 let browser;
 try {
   await new Promise(r=>srv.listen(0,"127.0.0.1",r));
   const origin="http://127.0.0.1:"+srv.address().port;
   browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
   const page=await browser.newPage({viewport:{width:390,height:720},isMobile:true,hasTouch:true,
     permissions:["geolocation"], geolocation:{latitude:61.62,longitude:5.05,accuracy:15}});
   let active=null, queue=[verified,second], writes=[];
   await page.route("**/api/snow-driver/**",async route=>{
     const op=new URL(route.request().url()).pathname.split("/").at(-1);
     if(route.request().method()==="POST"){const data=route.request().postDataJSON();writes.push({op,data});
       if(op==="start"){active={...queue.shift(),status:"active",startedAt:data.clientStartedAt};}
       if(op==="finish"){active=null;}
     }
     await route.fulfill({json:{ok:true,roundDate:day,round:{_id:"round",roundDate:day},queue,activeJob:active,nextJob:queue[0],enquiries:[]}});
   });
   await page.goto(origin+"/admin/broytesjafor.html");
   await page.locator("#driver-code").fill("sd1_"+"A".repeat(43));
   await page.getByRole("button",{name:"Opne brøyterunda"}).click();
   await page.getByText("Til høgre for den raude garasjen").waitFor();
   const action=page.locator("#driver-action");
   await page.getByRole("button",{name:"Sjekk GPS"}).click();
   await page.getByText("GPS viser at du er langt", {exact:false}).waitFor();
   assert.equal(await action.isDisabled(),true);
   await page.context().setGeolocation({latitude:61.59,longitude:5.01,accuracy:10});
   await page.getByRole("button",{name:"Sjekk GPS"}).click();
   await page.getByText("GPS kan ikkje skilje naboane", {exact:false}).waitFor();
   await action.click();
   await page.getByText("Aktivt oppdrag").waitFor();
   const box=await action.boundingBox();
   assert.ok(box.height>=70 && box.y+box.height<720);
   const timer=await page.locator("#driver-elapsed").boundingBox();
   assert.ok(timer.height>45 && timer.y<box.y);
   assert.equal(await page.getByRole("link",{name:"Ring kunden"}).getAttribute("href"),"tel:40000000");
   await page.getByRole("button",{name:"Notat",exact:true}).click();
   await page.getByRole("textbox",{name:"Notat for dette oppdraget"}).fill("Snøen er lagd på avtalt plass.");
   // Use genuine PNG bytes from the browser, then exercise the JPEG conversion and local saving.
   const bytes=await page.screenshot({type:"png"});
   await page.locator("#driver-file").setInputFiles({name:"syntetisk.png",mimeType:"image/png",buffer:bytes});
   await page.getByText("Notat og Bilete lagra her", {exact:false}).waitFor();
   await action.click();
   await page.getByText("Innkøyringa er ikkje kontrollert.", {exact:false}).waitFor();
   assert.equal(await action.isDisabled(),true);
   assert.equal(writes.length,2);
   assert.equal(writes[0].data.drivewayRevision,"demo-address-1");
   assert.equal(writes[1].data.workNote,"Snøen er lagd på avtalt plass.");
   assert.match(writes[1].data.workPhoto,/^\/9j\//);
   assert.equal(await page.locator("#driver-details").isVisible(),false);
   console.log("PASS mobile: GPS mismatch, single start, timer, contact, note + JPEG, save, neighbour blocked");
 } finally { if(browser)await browser.close();await new Promise(r=>srv.close(r)); }
})().catch(err=>{console.error(err);process.exitCode=1;});
