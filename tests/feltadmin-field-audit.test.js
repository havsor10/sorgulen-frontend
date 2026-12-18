const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("admin/felt.html", "utf8");
const js = fs.readFileSync("admin/felt.js", "utf8");

function fixture() {
  const nodes = {};
  const bg = [ {}, {}, {} ];
  const modalControls = [];
  const confirmations = [];
  const document = {
    getElementById: (id) => (nodes[id] ||= newNode()),
    querySelectorAll: () => bg,
  };
  function newNode() {
    const classNames = new Set();
    return {
      hidden: true, isConnected: true, attributes: {},
      classList: { add: (x) => classNames.add(x), remove: (x) => classNames.delete(x) },
      querySelectorAll: () => modalControls, querySelector: () => null,
      setAttribute: function(k, v) { this.attributes[k] = v; },
      focus: function() { document.activeElement = this; },
      dataset: {}, tabIndex: 0, getClientRects: () => [{}], closest: () => null, reset() {},
    };
  }
  const ctx = {
    window: { confirm: (message) => { confirmations.push(message); return ctx.allowDiscard; } },
    allowDiscard: false, document, location: { href: "https://example.test/admin/felt.html" },
  };
  // Isolate the UI functions from production I/O and mounting.
  vm.runInNewContext(js.slice(0, js.indexOf('  document.querySelectorAll("[data-nav]").forEach((button) => button.addEventListener')) +
    'globalThis.testApi = { state, showActionSheet, closeActionSheet, handlePopupKeys, dismissModal, renderActive, renderPulse };})();', ctx);
  return { ...ctx.testApi, ctx, nodes, bg, modalControls, confirmations, newNode, get: document.getElementById };
}

test("Kø sits ahead of unrelated invoices but keeps urgent operational tasks above it", () => {
  assert.ok(html.indexOf('id="fieldUrgent"') < html.indexOf('id="todayQueue"'));
  assert.ok(html.indexOf('id="todayQueue"') < html.indexOf('id="fieldPulse"'));
  const h = fixture();
  h.state.home = { overview: { tasks: [
    { priority: "critical", href: "faktura.html", actionLabel: "Åpne", title: "Forfalt faktura" },
    { priority: "critical", href: "booking.html", actionLabel: "Åpne", title: "Haster: booking" },
  ] } };
  h.renderPulse();
  assert.match(h.get("fieldUrgent").innerHTML, /Haster: booking/);
  assert.doesNotMatch(h.get("fieldUrgent").innerHTML, /Forfalt faktura/);
  assert.match(h.get("fieldPulse").innerHTML, /Forfalt faktura/);
});

test("clock distinguishes a running session and total from paused and stopped work", () => {
  const h = fixture();
  const job = { _id: "job-fictitious", status: "active", currentWorkSeconds: 120 };
  h.state.home = { activeWorkOrder: job };
  h.renderActive();
  assert.match(h.get("activeJobCard").innerHTML, /Arbeidsøkta pågår.*Totalt på oppdraget:.*data-mode="total"/);
  job.status = "paused";
  h.renderActive();
  assert.match(h.get("activeJobCard").innerHTML, /arbeidsøkta er pauset/);
  job.status = "stopped";
  h.renderActive();
  assert.match(h.get("activeJobCard").innerHTML, /ingen økt går/);
});

test("quick dialog traps focus, closes on Escape and returns to its trigger", () => {
  assert.match(html, /id="fieldActionSheet"[^>]*role="dialog"[^>]*aria-modal="true"[^>]* hidden/);
  const h = fixture();
  const opener = h.get("fieldPlusBtn");
  h.modalControls.push(h.newNode(), h.newNode());
  let prevented = 0;
  const key = (name, shiftKey = false) => h.handlePopupKeys({ key: name, shiftKey, preventDefault: () => prevented++ });
  h.showActionSheet({ currentTarget: opener });
  assert.equal(h.ctx.document.activeElement, h.get("fieldActionSheetTitle"));
  assert.ok(h.bg.every((x) => x.inert));
  key("Tab", true);
  assert.equal(h.ctx.document.activeElement, h.modalControls[1]);
  key("Tab");
  assert.equal(h.ctx.document.activeElement, h.modalControls[0]);
  key("Escape");
  assert.equal(prevented, 3);
  assert.equal(h.get("fieldActionSheet").hidden, true);
  assert.equal(h.ctx.document.activeElement, opener);
  assert.ok(h.bg.every((x) => !x.inert));
});

test("dismissal will not erase an edited draft without explicit confirmation", () => {
  const h = fixture();
  h.get("fieldModal").hidden = false;
  h.state.modalDraftDirty = true;
  h.dismissModal();
  assert.equal(h.confirmations.length, 1);
  assert.equal(h.get("fieldModal").hidden, false);
  assert.equal(h.state.modalDraftDirty, true);
  h.state.busy = true;
  h.dismissModal();
  assert.equal(h.confirmations.length, 1);
  h.state.busy = false;
  h.ctx.allowDiscard = true;
  h.dismissModal();
  assert.equal(h.get("fieldModal").hidden, true);
  assert.equal(h.state.modalDraftDirty, false);
});
