"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { test } = require("node:test");

test("invoice overview separates due, status and sync from the actual mobile and desktop entry", {
  skip: process.env.QA_INVOICE_BROWSER !== "1",
}, async () => {
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch({
    executablePath: process.env.QA_CHROMIUM || "/usr/bin/chromium",
    headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const source = path.join(__dirname, "..");
  const fixtures = [
    { _id: "overdue", invoiceNumber: 1001, sourceRef: 91, customerName: "Sjøgata Drift", status: "sent", amount: 1000, dueDate: "2026-12-10T21:00:00Z", fiken: { syncStatus: "error", outstandingBalanceOre: 70000 } },
    { _id: "due-today", invoiceNumber: 1002, customerName: "Oslo i dag", status: "issued", amount: 500, dueDate: "2026-12-10T23:10:00Z" },
    { _id: "paid", invoiceNumber: 1003, customerName: "Fullt betalt", status: "paid", amount: 950, dueDate: "2026-12-09", fiken: { syncStatus: "synced", saleId: 3 } },
    { _id: "credit", invoiceNumber: 1004, customerName: "Kreditnotakunde", status: "sent", amount: -200, dueDate: "2026-12-09", isCreditNote: true },
    { _id: "draft", customerName: "<Bergens utkast>", status: "draft", amount: 10 },
    { _id: "settled", invoiceNumber: 1005, customerName: "Ingen rest", status: "sent", amount: 600, dueDate: "2026-12-09", fiken: { outstandingBalanceOre: 0, syncStatus: "synced", saleId: 5 } },
  ];
  let reads = 0;
  const writes = [];
  try {
    for (const width of [1200, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.clock.setFixedTime(new Date("2026-12-10T23:30:00Z")); // 11 Dec in Oslo.
      await page.addInitScript(() => localStorage.setItem("sorgulen_admin_key", "synthetic-qa-only"));
      await page.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (request.method() !== "GET") { writes.push(request.url()); return route.abort(); }
        if (url.pathname === "/api/invoices") {
          reads += 1;
          return route.fulfill({ json: { invoices: fixtures } });
        }
        if (url.origin !== "https://invoice.test") return route.abort();
        if (url.pathname === "/config.js") {
          return route.fulfill({ contentType: "text/javascript", body: 'window.CONFIG = {API_BASE_URL: "https://invoice.test/api"};' });
        }
        const file = path.join(source, url.pathname);
        const mime = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" }[path.extname(file)];
        try { return await route.fulfill({ body: await fs.readFile(file), contentType: mime || "application/octet-stream" }); }
        catch { return route.fulfill({ status: 404, body: "" }); }
      });

      await page.goto("https://invoice.test/admin/fakturaer.html");
      const table = page.getByRole("table", { name: "Fakturaer" });
      await table.waitFor();
      assert.equal(await table.getByRole("columnheader", { name: "Forfall" }).count(), 1);
      assert.equal(await table.getByRole("row").count(), 7);
      assert.equal(await table.getByText("Forfalt", { exact: true }).count(), 1);
      const overdue = table.getByRole("row").filter({ hasText: "Sjøgata Drift" });
      for (const label of ["10.12.2026", "Forfalt", "Sendt", "Synkfeil"]) {
        assert.equal(await overdue.getByText(label, { exact: true }).count(), 1, label);
      }
      assert.equal(await table.getByRole("row").filter({ hasText: "Oslo i dag" }).getByText("Forfalt", { exact: true }).count(), 0);
      assert.equal(await table.getByText("<Bergens utkast>", { exact: true }).count(), 1, "names render as literal text");
      assert.equal(await page.locator("#invSummary").getByText(/1\s200,00 kr/).count(), 1, "uses remaining balance without altering face totals");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no horizontal page overflow");
      if (width < 500) {
        assert.equal(await page.getByRole("columnheader", { name: "Forfall" }).count(), 1, "mobile headings remain in accessibility tree");
        assert.equal(await overdue.locator(".inv-cell-due .inv-cell-label").isVisible(), true);
      }

      await page.getByRole("button", { name: "Forfalte" }).click();
      assert.equal(await table.getByRole("row").count(), 2);
      assert.equal(await page.getByRole("button", { name: "Forfalte" }).getAttribute("aria-pressed"), "true");
      await page.getByRole("searchbox", { name: "Finn faktura" }).fill("ingen slike");
      await page.getByText(/Ingen treff/).waitFor();
      await page.getByRole("button", { name: "Alle" }).click();
      await page.getByRole("searchbox", { name: "Finn faktura" }).fill("#91 sjøGATA");
      await table.waitFor();
      assert.equal(await table.getByRole("row").count(), 2);
      const link = table.getByRole("link", { name: /Åpne #1001/ });
      await link.focus();
      assert.equal(await link.getAttribute("href"), "faktura-detalj.html?id=overdue");
      await Promise.all([page.waitForURL("**/faktura-detalj.html?id=overdue"), link.press("Enter")]);
      await page.close();
    }
    assert.equal(reads, 2);
    assert.deepEqual(writes, [], "invoice overview only reads data");
  } finally { await browser.close(); }
});
