"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const {test}=require("node:test");

test("complete admin: working queue unifies booking, inquiries, rental and mail, with accessible filtering",{
  skip: process.env.QA_ADMIN_QUEUE_BROWSER !== "1",
}, async()=>{
  const {chromium}=require("playwright-core");
  const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM||"/usr/bin/chromium",
    headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const source=path.join(__dirname,"..");
  const fixture={tasks:[
    {id:"mail",type:"email",priority:"medium",href:"innboks.html?open=qa",title:"E-post om praktisk oppfølging",actionLabel:"Åpne e-posten"},
    {id:"rental",type:"rental",priority:"high",href:"utleie-bestillinger.html",title:"Utleigeførespurnad",actionLabel:"Behandle utleige"},
    {id:"request",type:"request",priority:"critical",href:"foresporsler.html?open=qa",title:"Prisforespørselen venter på svar",actionLabel:"Svar på forespørselen"},
    {id:"booking",type:"booking",priority:"medium",href:"order-detail.html?id=qa",title:"Ei ny bestilling",actionLabel:"Behandle bookingen"},
    {id:"invoice",type:"invoice",priority:"high",href:"faktura-detalj.html?id=qa",title:"Faktura må sjekkast",actionLabel:"Opne faktura"}
  ]};
  const writes=[];
  try {
    for(const width of [390,1200]){
      const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:"block"});
      await page.addInitScript(()=>localStorage.setItem("sorgulen_admin_key","qa-synthetic-only"));
      await page.route("**/*",async route=>{
        const req=route.request(),u=new URL(req.url());
        if(req.method()!=="GET"){writes.push(req.method()+" "+u.pathname);return route.abort();}
        if(u.origin!=="https://queue.test")return route.abort();
        if(u.pathname==="/config.js")return route.fulfill({contentType:"text/javascript",body:'window.CONFIG={API_BASE_URL:"https://queue.test/api"};'});
        if(u.pathname==="/api/admin/assistant/home")return route.fulfill({json:{workingOrders:[]}});
        if(u.pathname==="/api/admin/assistant/overview")return route.fulfill({json:{overview:fixture}});
        if(u.pathname==="/api/admin/assistant/tasks/resolved")return route.fulfill({json:{tasks:[]}});
        if(u.pathname.startsWith("/api/"))return route.fulfill({json:{}});
        const file=path.resolve(source,"."+u.pathname);
        if(!file.startsWith(source+path.sep))return route.abort();
        const mime={".html":"text/html",".css":"text/css",".js":"text/javascript"}[path.extname(file)];
        try{return await route.fulfill({body:await fs.readFile(file),contentType:mime||"application/octet-stream"});}
        catch{return route.fulfill({status:404,body:""});}
      });
      await page.goto("https://queue.test/admin/hjem.html");
      const queue=page.getByRole("region",{name:"Må handterast"});
      await queue.getByRole("button",{name:"Bestillingar 2"}).waitFor();
      assert.equal(await queue.locator(".task-item").count(),3);
      assert.match(await queue.locator(".task-item").first().innerText(),/Prisforespørselen venter/);
      await queue.getByRole("button",{name:"Bestillingar 2"}).press("Enter");
      assert.equal(await queue.getByRole("button",{name:"Bestillingar 2"}).getAttribute("aria-pressed"),"true");
      assert.equal(await queue.locator(".task-item").count(),2);
      assert.equal(await queue.getByRole("link",{name:/Behandle utleige/}).getAttribute("href"),"utleie-bestillinger.html");
      assert.equal(await queue.getByRole("link",{name:/Behandle bookingen/}).getAttribute("href"),"order-detail.html?id=qa");
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      if(process.env.QA_CAPTURE_DIR)await page.screenshot({path:path.join(process.env.QA_CAPTURE_DIR,"admin-queue-"+width+".png"),fullPage:true});
      await queue.getByRole("button",{name:"E-post 1"}).press("Enter");
      assert.equal(await queue.getByRole("link",{name:/Åpne e-posten/}).getAttribute("href"),"innboks.html?open=qa");
      assert.equal(await queue.locator(".task-item").count(),1);
      await page.close();
    }
    assert.deepEqual(writes,[]);
  } finally {await browser.close();}
});
