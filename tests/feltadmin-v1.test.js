const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const html = fs.readFileSync("admin/felt.html", "utf8");
const js = fs.readFileSync("admin/felt.js", "utf8");
const shell = fs.readFileSync("admin/admin-shell.js", "utf8");

test("Feltadmin is a separate admin surface with a return to full admin", () => {
  assert.match(html, /Feltadmin/);
  assert.match(html, /href="hjem\.html"/);
  assert.match(shell, /modeSwitchHref = fieldContext \? "hjem\.html" : "felt\.html"/);
  assert.match(shell, /fieldContext \? "Komplett admin" : "Feltadmin"/);
});

test("full admin navigation keeps core areas while secondary tools are grouped", () => {
  for (const label of ["Hjem", "Oppdrag", "Kunder", "Innkommende", "Økonomi", "Bookinger", "Prisforespørsler", "Innboks", "Nettside", "Kundeportal", "Fiken", "Brøyting", "Lager"]) {
    assert.match(shell, new RegExp(label));
  }
  assert.doesNotMatch(shell, /label: "Oversikt"/);
});

test("Feltadmin provides fast field logging workflows", () => {
  for (const action of ["new-job", "expense", "customer-note", "time", "material"]) {
    assert.match(html, new RegExp('data-open="' + action + '"'));
  }
  assert.match(js, /\/admin\/work-orders/);
  assert.match(js, /\/expenses/);
  assert.match(js, /\/time-entries/);
  assert.match(js, /\/materials/);
  assert.match(js, /\/admin\/customers/);
});

test("quick field job only requires a customer name and does not auto-start", () => {
  assert.match(html, /Kun navn er nødvendig/);
  assert.match(js, /Bare kundenavn er nødvendig/);
  assert.match(js, /jobDate: osloToday\(\)/);
  assert.doesNotMatch(js, /await api\([^\n]+\/action[^\n]+new-job/);
});

test("Feltadmin opens today's Brøyting directly without the old placeholder", () => {
  assert.match(html, /<a[^>]*href="broyting\.html\?from=field"[^>]*>[^\n]*Brøyting/);
  assert.doesNotMatch(html, /Stormmodus bygges her|Neste byggetrinn|data-view="snow"/);
});
