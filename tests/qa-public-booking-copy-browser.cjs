// Opt-in browser regression: local fixture, no external network, no real sends.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require(process.env.QA_PLAYWRIGHT_MODULE || "playwright-core");
const root = path.resolve(__dirname, "..");
const bookingDay = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
const requestDay = new Date(Date.now() + 11 * 86400000).toISOString().slice(0, 10);
const returnDay = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
const submitted = [];
const service = { _id: "507f191e810c19729de860ea", key: "broyting", name: "Brøyting", active: true, bookable: true };
const product = { slug: "gaupen-a1325-varehenger", title: "Gaupen test", capacity: 1, prices: { day: 300 }, imageUrl: "/assets/logo.png" };
const policy = { periodType: "overnight", handoverTime: "12:00", earliestStart: bookingDay };
const json = (res, data, status = 200) => { res.writeHead(status, {"Content-Type":"application/json"}); res.end(JSON.stringify(data)); };
const mime = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8", ".png": "image/png", ".jpeg": "image/jpeg" };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  if (p === "/config.js") { res.writeHead(200, {"Content-Type": "application/javascript"}); return res.end("window.CONFIG={API_BASE_URL:location.origin+'/api'};"); }
  if (p === "/api/services") return json(res, {services:[service]});
  if (p === "/api/availability") return json(res, {bookingMode:url.searchParams.get("date") === requestDay ? "request" : "booking", allSlots: ["12:00","17:00"], bookedTimes: ["17:00"]});
  if (p === "/api/requests/snow" || p === "/api/bookings" || p === "/api/rentals/bookings") {
    assert.equal(req.method,"POST");
    let body = ""; for await (const chunk of req) body += String(chunk);
    submitted.push([p, JSON.parse(body)]);
    return json(res, p === "/api/requests/snow" ? {ok:true,requestId:"test-request"} :
      p === "/api/bookings" ? {ok:true,bookingId:"test-booking"} :
      {ok:true,reference:"FAKE",estimatedPrice:600,rentalDays:2,handoverTime:"12:00"}, 201);
  }
  if (p === "/api/rentals/"+product.slug) return json(res,{product,rentalPolicy:policy});
  if (p === "/api/rentals/"+product.slug+"/availability") {
    const start = url.searchParams.get("startDate"), end = url.searchParams.get("endDate");
    const days=(Date.parse(end) - Date.parse(start))/86400000;
    return json(res,{available: true, estimatedPrice:300*days,dailyPrice:300,rentalDays:days,handoverTime:"12:00"});
  }
  if (p.startsWith("/api/")) return json(res, {items:[]});
  const page = p === "/utleie/" ? "/utleie/index.html" : p.startsWith("/utleie/bestill/") ? "/utleie/bestill.html" : p;
  const file = path.resolve(root,"."+page);
  if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200,{"Content-Type":mime[path.extname(file)] || "application/octet-stream"});
  fs.createReadStream(file).pipe(res);
});
const val = async (page,id,value) => page.locator("#"+id).fill(value);
const same = async (page,id,re) => assert.match(await page.locator("#"+id).innerText(),re);
const fillContact = async page => {
  for (const [id,v] of Object.entries({customerName:"QA Fiktiv",customerPhone:"00000000",customerEmail:"qa@example.invalid",customerAddress:"QA Testvegen 0"}))
    await val(page,id,v);
};
(async () => {
  let browser;
  try {
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const origin = "http://127.0.0.1:"+server.address().port;
    browser=await chromium.launch({executablePath:process.env.QA_CHROME_PATH||undefined,headless:true,args:["--no-sandbox"]});
    const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
    await ctx.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
    const page=await ctx.newPage();
    await page.goto(origin+"/booking.html?service=Dekkskift");
    await page.getByText("Tenesta i lenka er ikkje tilgjengeleg", {exact:false}).waitFor();
    assert.equal(await page.locator("#serviceSelect").inputValue(),"");
    assert.equal(await page.locator("#bookingDate").isDisabled(),true);
    await page.goto(origin+"/booking.html?service=Br%C3%B8yting");
    await page.locator("#serviceSummary").waitFor();
    assert.equal(await page.locator("#serviceSelect").isHidden(),true);
    assert.equal(await page.locator("#servicePrice").innerText(),"350 kr oppmøte + 650 kr/time");
    assert.equal(await page.locator("#bookingDate").isEnabled(),true);
    for(const width of [320,360,390,430,768,1280]){
      await page.setViewportSize({width,height:844});
      const limits=await page.evaluate(()=>{
        const card=document.getElementById("bookingSelection").getBoundingClientRect();
        const input=document.getElementById("bookingDate").getBoundingClientRect();
        return {inside:input.left>=card.left && input.right<=card.right,overflow:document.documentElement.scrollWidth>innerWidth};
      });
      assert.deepEqual(limits,{inside:true,overflow:false},"width "+width);
    }
    await page.setViewportSize({width:390,height:844});
    await val(page,"bookingDate",requestDay);
    await page.getByRole("heading",{name:"Be om brøyting"}).waitFor();
    await same(page,"bookingLead",/ikkje avtalt/);
    await same(page,"bookingStepSend",/Send førespurnad/);
    assert.equal(await page.locator("#bookingHours").isHidden(),true);
    // A preferred time is explicitly non-reserved; a booked slot may still be wished for.
    await page.getByRole("button",{name:"17:00",exact:true}).click();
    await fillContact(page);
    await page.getByRole("button",{name:"Send førespurnad",exact:true}).click();
    await same(page,"message",/Kryss av/);
    assert.equal(submitted.length,0);
    await page.locator("#requestAcknowledged").check();
    await page.getByRole("button",{name:"Send førespurnad",exact:true}).click();
    await page.getByRole("heading",{name:"Førespurnaden er motteken"}).waitFor();
    assert.equal(await page.locator("#bookingSelection").isHidden(),true);
    await same(page,"successText",/Ingen tid er reservert/);
    assert.equal(submitted[0][0],"/api/requests/snow");
    assert.equal(submitted[0][1].acknowledgedNonBinding,true);
    await page.goto(origin+"/booking.html?service=Br%C3%B8yting");
    await val(page,"bookingDate",bookingDay);
    await page.getByRole("heading",{name:"Bestill Brøyting"}).waitFor();
    assert.equal(await page.getByRole("button",{name:"17:00",exact:true}).isDisabled(),true);
    await page.getByRole("button",{name:"12:00",exact:true}).click();
    await fillContact(page);
    await page.getByRole("button",{name:"Send bestilling",exact:true}).click();
    await page.waitForURL("**/booking-bekreftelse.html");
    assert.equal(submitted[1][0],"/api/bookings");
    await page.goto(origin+"/utleie/");
    assert.equal(await page.locator(".rental-card:visible").count(),19);
    const tag=page.getByRole("button",{name:"Transport",exact:true});
    await tag.focus();
    await page.keyboard.press("Enter");
    assert.equal(await tag.getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator(".rental-card:visible").count(),1);
    await same(page,"rentalFilterCount",/Viser 1 produkt/);
    const all=page.getByRole("button",{name:"Alt utstyr",exact:true});
    await all.focus();
    await page.keyboard.press("Space");
    assert.equal(await page.locator(".rental-card:visible").count(),19);
    await page.locator(".rental-card").filter({hasText:"Gaupen A1325"}).getByRole("link",{name:"Se pris og info"}).click();
    await page.waitForURL("**/gaupen-a1325-varehenger.html");
    // Direct rental flow is still independently tested; the public catalog currently links to product information.
    await page.goto(origin+"/utleie/bestill/gaupen-a1325-varehenger");
    await page.getByRole("heading",{name:"Leieforespørsel: Gaupen test",exact:true}).waitFor();
    await val(page,"rentalStart",bookingDay);
    await val(page,"rentalEnd",returnDay);
    await page.waitForFunction(()=>document.getElementById("rentalQuote").textContent==="600 kr");
    await same(page,"rentalHandover",/Henting .+12:00.*Retur .+12:00/);
    await same(page,"rentalQuoteNote",/2 leiedøgn/);
    const submit=page.locator("#rentalSubmit");
    assert.equal(await submit.isDisabled(),true);
    await same(page,"rentalDisabledReason",/vilkåra/);
    await page.locator("#rentalConsent").check();
    assert.equal(await submit.isEnabled(),true);
    await page.locator("#rentalConsent").uncheck();
    assert.equal(await submit.isDisabled(),true);
    for (const [id,v] of Object.entries({rentalCustomerName:"QA Fiktiv",rentalPhone:"00000000",rentalEmail:"qa@example.invalid"}))
      await val(page,id,v);
    await page.locator("#rentalConsent").check();
    await submit.click();
    await page.locator("#rentalSuccess").waitFor();
    await same(page,"rentalSuccessText",/12:00.*12:00.*2 leiedøgn.*600 kr/);
    assert.equal(submitted[2][0],"/api/rentals/bookings");
    assert.equal(submitted[2][1].periodType,"overnight");
    console.log("PASS browser: unavailable service, request vs confirmed booking, keyboard rental filters, rental overnight pricing, consent and pending receipt.");
  } finally {
    if(browser) await browser.close();
    if(server.listening) await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{ console.error(error);process.exitCode=1; });
