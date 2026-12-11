const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const shell = fs.readFileSync("admin/admin-shell.js", "utf8");
const html = fs.readFileSync("admin/innboks.html", "utf8");
const js = fs.readFileSync("admin/innboks.js", "utf8");
const push = fs.readFileSync("admin/varslinger.html", "utf8");

test("firm mailbox is grouped under Må håndteres in complete admin", () => {
  assert.match(shell, /admin-more-group-title">Må håndteres/);
  assert.match(shell, /href="innboks\.html"><span>Innboks<\/span>/);
  assert.match(shell, /admin\/mailbox\/summary/);
  assert.match(shell, /showBadge\("mailbox", mailboxCount\)/);
  assert.match(html, /data-page="mailbox"/);
});

test("mailbox is AI-gated instead of mirroring Gmail", () => {
  assert.match(html, /AI foreslår kva som bør følgjast opp/);
  assert.match(html, /Sjå all firmamail i Gmail/);
  assert.match(html, /Krever handling/);
  assert.match(html, /Ferdig behandlet/);
  assert.doesNotMatch(html, /Andre nye/);
  assert.doesNotMatch(html, /data-mail-scope="all"/);
  assert.match(js, /triageSummary/);
  assert.match(js, /Hvorfor AI slapp den gjennom/);
  assert.match(js, /AI-kontrollen er ferdig/);
  assert.match(js, /Åpne i Gmail/);
});

test("mailbox can manually sync and refresh admin badges", () => {
  assert.match(js, /\/sync/);
  assert.match(js, /Synkroniserer/);
  assert.match(js, /SorgulenAdminShell\?\.refreshBadges/);
});

test("important firm email can be enabled as a push category", () => {
  assert.match(push, /data-push-pref="importantEmail"/);
  assert.match(push, /Viktig firmamail/);
});
