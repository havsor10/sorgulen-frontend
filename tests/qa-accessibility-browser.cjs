// Opt-in browser regression: install express and playwright-core in an isolated test environment.
const assert=require('node:assert/strict'),path=require('node:path');
const express=require(process.env.QA_EXPRESS_MODULE||'express');
const {chromium}=require(process.env.QA_PLAYWRIGHT_MODULE||'playwright-core');
(async()=>{const app=express();
app.get('/config.js',(q,s)=>s.type('js').send("window.CONFIG={API_BASE_URL:location.origin+'/api'}"));
app.get('/api/rentals/:slug/availability',(q,s)=>s.json({available:true}));
app.get('/api/rentals/:slug',(q,s)=>s.json({product:{slug:q.params.slug,title:'QA Gaupen',capacity:1,prices:{day:300,weekend:600,week:1000},variants:[],imageUrl:'/assets/logo.png',productUrl:'/utleie/'}}));
app.use(express.static(path.resolve(__dirname,'..'),{extensions:['html']}));
let server,browser,fail=0;
try {server=await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s))});
const origin='http://127.0.0.1:'+server.address().port;
browser=await chromium.launch({executablePath:process.env.QA_CHROME_PATH||undefined,headless:true});
const ctx=await browser.newContext({serviceWorkers:'block'});await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')&&r.request().method()==='GET'?r.continue():r.abort());
let p=await ctx.newPage();
try {await p.goto(origin+'/sporsmal.html');const qs=p.locator('.faq-question');assert.equal(await qs.count(),12);for(let i=0;i<12;i++){let q=qs.nth(i);assert.equal(await q.evaluate(e=>e.tagName),'BUTTON');let a=p.locator('#'+await q.getAttribute('aria-controls'));await q.focus();assert.equal(await q.getAttribute('aria-expanded'),'false');for(const key of ['Enter','Space']){await p.keyboard.press(key);assert.equal(await q.getAttribute('aria-expanded'),'true');assert.ok(await a.isVisible());await p.keyboard.press(key);assert.equal(await q.getAttribute('aria-expanded'),'false');assert.ok(!(await a.isVisible()));}if(i<11){await p.keyboard.press('Tab');assert.ok(await qs.nth(i+1).evaluate(e=>document.activeElement===e));}}console.log('PASS A5 all 12 questions: Tab, Enter, Space, aria-expanded');}catch(e){fail++;console.log('FAIL A5',e.message);}
await p.close();p=await ctx.newPage();
try {await p.goto(origin+'/utleie/bestill.html?produkt=gaupen-a1325-varehenger');await p.locator('.rental-success-status').waitFor({timeout:7000});let c=p.locator('#rentalConsent'),b=p.locator('#rentalSubmit'),n=p.locator('#rentalCustomerName');await n.fill('QA Kunde');await c.check();assert.ok(await b.isEnabled());await c.uncheck();assert.ok(await b.isDisabled(),'send button enabled without consent');assert.equal(await n.inputValue(),'QA Kunde');await c.check();assert.ok(await b.isEnabled());console.log('PASS A6 consent toggling and retained input');}catch(e){fail++;console.log('FAIL A6',e.message);}
await ctx.close();}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));}process.exitCode=fail?1:0;})().catch(e=>{console.error(e);process.exitCode=1;});
