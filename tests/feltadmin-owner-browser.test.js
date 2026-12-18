"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { test } = require("node:test");

test("owner timer, scoped quick note and network recovery in mobile Feltadmin", {
  skip: process.env.QA_OWNER_FIELD_BROWSER !== "1",
}, async () => {
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const source = path.join(__dirname, "..");
    const origin = "https://felt.test";
    let job = { _id: "right-job", status: "planned", customerSnapshot: { name: "Prøvekunde A" }, serviceName: "Vedlikehold", currentWorkSeconds: 0 };
    const other = { _id: "other-job", status: "planned", customerSnapshot: { name: "Prøvekunde B" } };
    const writes = [];
    let loseStopResponse = false;
    let sendStopResponse;
    const stopDelay = new Promise((resolve) => { sendStopResponse = resolve; });
    let hideReads = false;
    await page.route("**/*", async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.origin !== origin) return route.abort();
      if (u.pathname === "/config.js") return route.fulfill({ contentType: "text/javascript", body: 'window.CONFIG={API_BASE_URL:"https://felt.test/api"};' });
      if (u.pathname.startsWith("/api/")) {
        if (req.method() === "POST") {
          const payload = req.postDataJSON();
          writes.push([u.pathname, payload.action || payload.text]);
          if (u.pathname.endsWith("/action")) {
            assert.equal(u.pathname, "/api/admin/work-orders/right-job/action");
            job = { ...job, status: { start: "active", resume: "active", pause: "paused", stop: "stopped" }[payload.action],
              currentWorkSeconds: 120 };
            if (payload.action === "stop") {
              await stopDelay;
              if (loseStopResponse) return route.abort();
            }
          }
          return route.fulfill({ json: { ok: true } });
        }
        if (hideReads && ["/api/admin/assistant/home", "/api/admin/work-orders"].includes(u.pathname)) return route.abort();
        if (u.pathname === "/api/admin/assistant/home") return route.fulfill({ json: job.status === "planned" ? { nextWorkOrder: job } : { activeWorkOrder: job } });
        if (u.pathname === "/api/admin/work-orders") return route.fulfill({ json: { workOrders: [other, job] } });
        return route.fulfill({ json: {} });
      }
      if (req.method() !== "GET") return route.abort();
      const file = path.resolve(source, "." + u.pathname);
      if (!file.startsWith(source + path.sep)) return route.abort();
      try {
        const mime = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
        return await route.fulfill({ body: await fs.readFile(file), contentType: mime[path.extname(file)] || "application/octet-stream" });
      } catch { return route.fulfill({ status: 404, body: "" }); }
    });
    const confirmations = [];
    let accept = false;
    page.on("dialog", async (dialog) => {
      confirmations.push(dialog.message());
      await (accept ? dialog.accept() : dialog.dismiss());
    });
    await page.goto(origin + "/admin/felt.html");
    const card = page.locator("#activeJobCard");
    const start = card.getByRole("button", { name: "Start oppdrag" });
    await start.click();
    assert.match(confirmations[0], /Prøvekunde A/);
    assert.deepEqual(writes, []);
    const startColor = await start.evaluate((node) => getComputedStyle(node).backgroundColor);
    accept = true;
    await start.click();
    const pause = card.getByRole("button", { name: "Pause", exact: true });
    const stop = card.getByRole("button", { name: "Stopp økt" });
    await pause.waitFor();
    const pauseColor = await pause.evaluate((node) => getComputedStyle(node).backgroundColor);
    const stopColor = await stop.evaluate((node) => getComputedStyle(node).backgroundColor);
    assert.equal(new Set([startColor, pauseColor, stopColor]).size, 3);

    await card.getByRole("button", { name: "Registrer på oppdrag" }).click();
    const sheet = page.getByRole("dialog", { name: "Prøvekunde A" });
    assert.equal(await sheet.getByRole("button", { name: "Nytt oppdrag" }).count(), 0);
    await sheet.getByRole("button", { name: /Jobbnotat/ }).click();
    const note = page.getByRole("dialog", { name: "Nytt jobbnotat" });
    assert.equal(await note.getByLabel("Oppdrag").inputValue(), "right-job");
    await note.getByLabel("Notat", { exact: true }).fill("Testnotat A");
    await note.getByRole("button", { name: "Lagre notat" }).click();
    await page.getByText(/notatet er lagt i oppdragsloggen/i).waitFor();
    assert.ok(writes.some(([url, value]) => url.includes("/right-job/") && value === "Testnotat A"));

    await pause.click();
    await card.getByRole("button", { name: "Fortsett", exact: true }).click();
    await stop.waitFor();
    loseStopResponse = true;
    await stop.click();
    assert.equal(await stop.isDisabled(), true);
    await page.getByText("Lagrer stopp…").waitFor();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    assert.ok((await page.locator("#fieldStatus").boundingBox()).y < 140);
    sendStopResponse();
    await page.getByText(/Sjekk oppdatert takstameter/).waitFor();
    const resume = card.getByRole("button", { name: "Fortsett arbeid" });
    await resume.waitFor();
    assert.equal(writes.filter(([, a]) => a === "stop").length, 1);

    hideReads = true;
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    assert.equal(await resume.isDisabled(), true);
    await page.getByRole("button", { name: "Oppdater" }).click();
    await page.getByText("Serverstatus ukjent").waitFor();
    assert.equal(await resume.isDisabled(), true);
    hideReads = false;
    await page.getByRole("button", { name: "Oppdater" }).click();
    await page.getByText("Alt synkronisert", { exact: true }).first().waitFor();
    assert.equal(await resume.isEnabled(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(pageErrors, []);
  } finally { await browser.close(); }
});
