const {chromium}=require("playwright-core"); const assert=require("node:assert/strict"); const fs=require("node:fs"); const path=require("node:path");
const root=path.resolve(__dirname,"..");
const origin="https://sorgulen-local.test";
(async()=> {
 const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--disable-setuid-sandbox","--disable-dev-shm-usage"]});
 try {
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:"nb-NO"});
 const requests=[];
 await ctx.route("**/*",async(route)=>{
   const u=new URL(route.request().url());const p=u.pathname;
   const isRequest = p.endsWith("/requests/questions") || p.endsWith("/requests");
   const cors = {"access-control-allow-origin":"*","access-control-allow-headers":"content-type","access-control-allow-methods":"POST, OPTIONS"};
   if(isRequest&&route.request().method()==="OPTIONS")return route.fulfill({status:204,headers:cors});
   if(p.endsWith("/requests/questions")){requests.push({url:p,body:route.request().postDataJSON()});return route.fulfill({headers:cors,json:{questions:[],complete:true}});}
   if(p.endsWith("/requests")){requests.push({url:p,body:route.request().postDataJSON()});return route.fulfill({headers:cors,json:{success:true}});}
   if(u.origin!==origin)return route.abort();
   const tail=p.endsWith("/")?p+"index.html":p;
   const target=path.resolve(root,"."+tail);
   const real=[target,target+".html"].find(x=>x.startsWith(root+"/")&&fs.existsSync(x)&&fs.statSync(x).isFile());
   if(real)return route.fulfill({path:real});
   return route.fulfill({status:404,body:"Missing local test resource"});
 });
 const page=await ctx.newPage();
 await page.goto(origin+"/");
 if(process.env.QA_CAPTURE_DIR)await page.screenshot({path:process.env.QA_CAPTURE_DIR+"/public-home-390.png"});
 for(const text of ["Sjekk brøytedato","Få prisestimat","Lei utstyr"]){
   assert(await page.locator(".hero-actions").getByRole("link",{name:text,exact:true}).isVisible(),text);
 }
 const menu=page.getByRole("button",{name:"Meny"});
 await menu.click();
 assert(await page.locator("#menuPanel").getByRole("link",{name:"Tjenester"}).isVisible());
 assert.equal(await page.locator("#menuPanel").getByRole("link",{name:"Tilbud"}).count(),0);
 await menu.click();

 const gutter=page.locator("#servicesGrid article").filter({hasText:"Takrennevask"}).getByRole("link",{name:"Send forespørsel"});
 if(await gutter.count()!==1) await page.locator("a[href*='service=Takrenne']").first().click();
 else await gutter.click();
 await page.getByText("Valgt tjeneste: Takrennevask og rens").waitFor();
 assert(!await page.getByLabel("Navn",{exact:true}).isVisible());
 await page.getByLabel("Hva trenger du hjelp med?").fill("Syntetisk UX-test");
 await page.getByLabel("Adresse der jobben skal utføres").fill("Syntetisk adresse");
 await page.getByLabel("Når ønsker du jobben utført?").selectOption({label:"Innen én uke"});
 await page.getByRole("button",{name:"Neste: Avklar jobben"}).click();
 await page.getByRole("button",{name:/Svar på noen spørsmål/}).click();
 await page.getByRole("button",{name:"Vis spørsmål"}).click();
 await page.getByRole("heading",{name:"Kontaktopplysninger"}).waitFor();
 assert.equal(requests.length,1);
 assert.match(requests[0].body.description,/^Takrennevask og rens: Syntetisk/);
 await page.getByLabel("Navn",{exact:true}).fill("Syntetisk test");
 await page.getByLabel("Telefon",{exact:true}).fill("00000000");
 await page.getByRole("button",{name:"Send forespørsel",exact:true}).click();
 await page.getByRole("heading",{name:"Forespørselen er mottatt"}).waitFor();
 assert.equal(requests.length,2);
 await page.goto(origin+"/kontakt.html?service=Takrennevask%20og%20rens");
 assert(await page.getByRole("link",{name:"Ring 407 30 187"}).isVisible());
 assert.match(await page.locator("#contactEstimate").getAttribute("href"),/service=Takrennevask/);
 await page.goto(origin+"/sporsmal.html");
 await page.locator("summary").first().focus();
 await page.keyboard.press("Enter");
 assert(await page.locator("details").first().getAttribute("open")!==null);
 console.log("PASS 390x844 mobile hero, menu, gutter shortcut, all estimate steps with intercepted requests, contact and keyboard FAQ");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
