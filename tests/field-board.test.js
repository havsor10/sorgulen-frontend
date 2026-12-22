const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("admin/felt.js", "utf8");
const html = fs.readFileSync("admin/felt.html", "utf8");
function fixture() {
  const node = { querySelectorAll: () => [], querySelector: () => null, innerHTML: "" };
  const ctx = {
    window: {}, document: { getElementById: () => node }, location: { href: "https://sorgulen.no/admin/felt.html" },
  };
  vm.runInNewContext(source.slice(0, source.indexOf('  document.querySelectorAll("[data-nav]").forEach((button) => button.addEventListener')) +
    'globalThis.api = { state, renderFieldBoard, validFieldBoard, osloToday, boardRow };})();', ctx);
  return { ...ctx.api, node };
}
const blank = (today) => ({ ok: true, generatedAt: new Date().toISOString(), today, tomorrow: "2026-12-23",
  incoming: [], overdue: [], scheduleToday: [], scheduleTomorrow: [], later: [], needsPlan: [] });
const item = (i) => ({ id: "request:r" + i, customer: "Kunde " + i, title: "Brøyteførespurnad", status: "Ventar på svar", date: "2026-12-23", time: "08:00", href: "foresporsler.html?open=r" + i });

test("top board exists above empty active-job card and retains current controls", () => {
  assert.ok(html.indexOf('id="fieldBoard"') < html.indexOf('id="activeJobCard"'));
  assert.match(html, /felt.js\?v=20261211-field-hierarchy-20261222-field-board/);
  assert.match(html, /id="fieldPlusBtn"/);
});
test("loading and failed data never display a false zero-success state", () => {
  const h = fixture();
  h.state.boardLoading = true;
  h.renderFieldBoard();
  assert.match(h.node.innerHTML, /Hentar arbeidsoversikta/);
  h.state.boardLoading = false;
  h.renderFieldBoard();
  assert.match(h.node.innerHTML, /Kunne ikkje hente arbeidsoversikta/);
  assert.doesNotMatch(h.node.innerHTML, /Ingen ubehandla/);
});
test("10 pending items show count immediately and expand to every item", () => {
  const h = fixture();
  h.state.board = { ...blank(h.osloToday()), incoming: Array.from({ length: 10 }, (_, i) => item(i)) };
  h.state.boardFresh = true;
  h.renderFieldBoard();
  assert.match(h.node.innerHTML, /<strong>10<\/strong><span>Til behandling/);
  assert.match(h.node.innerHTML, /Vis alle 10 saker/);
  assert.doesNotMatch(h.node.innerHTML, /Kunde 9/);
  h.state.boardExpanded = true;
  h.renderFieldBoard();
  assert.match(h.node.innerHTML, /Kunde 9/);
  assert.match(h.node.innerHTML, /foresporsler.html\?open=r9&amp;from=field/);
});
test("tomorrow stays separate and stale cached state cannot imply no new tasks", () => {
  const h = fixture();
  h.state.board = { ...blank(h.osloToday()), scheduleTomorrow: [item(3)] };
  h.state.boardFresh = true;
  h.state.boardTab = "tomorrow";
  h.renderFieldBoard();
  assert.match(h.node.innerHTML, /Kunde 3/);
  h.state.boardTab = "today";
  h.state.boardFresh = false;
  h.renderFieldBoard();
  assert.match(h.node.innerHTML, /Nye saker kan mangle/);
  assert.doesNotMatch(h.node.innerHTML, /Ingen planlagde eller uavklarte oppdrag i dag/);
});
test("unsafe links and customer HTML are never injected", () => {
  const h = fixture();
  const result = h.boardRow({ ...item(1), customer: "<script>alert(1)</script>", href: "javascript:alert(1)" });
  assert.doesNotMatch(result, /<script>|href=/);
  assert.match(result, /&lt;script&gt;/);
});
