"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("admin/broyting.js", "utf8");

function launch(search, roundDate, options = {}) {
  const nodes = new Map();
  const get = (id) => {
    if (!nodes.has(id)) {
      const classes = new Set(["hidden"]);
      nodes.set(id, {
        dataset: {}, addEventListener() {},
        classList: {
          contains: (x) => classes.has(x), add: (x) => classes.add(x), remove: (x) => classes.delete(x),
          toggle: (x, flag) => (flag ? classes.add(x) : classes.delete(x)),
        },
      });
    }
    return nodes.get(id);
  };
  get("#startRoundForm").elements = { roundDate: {}, defaultPricingMode: { addEventListener() {} } };
  const stock = { _id: "test-job", customerSnapshot: { name: "Fiktiv kunde" } };
  const data = { round: roundDate && { roundDate }, queue: [stock], nextJob: stock, summary: { queued: 1 } };
  const cached = new Map([["sorgulen_admin_key", "fictional-key"], ["sorgulen_snow_state_v1", JSON.stringify(data)]]);
  // 23:30 UTC on 9 December is already 10 December in Florø.
  const now = new Date("2026-12-09T23:30:00Z");
  class FixedDate extends Date { constructor(...args) { super(...(args.length ? args : [now])); } }
  const calls = [];
  vm.runInNewContext(source, {
    window: { addEventListener() {} }, location: { search }, URLSearchParams,
    navigator: { onLine: !options.offline, userAgent: "" },
    document: { querySelector: get, addEventListener() {}, body: get("body") },
    localStorage: { getItem: (key) => cached.get(key), setItem: (key, value) => cached.set(key, value) },
    fetch: async (url, config) => {
      calls.push(config.method || "GET");
      if (options.offline) throw new TypeError("offline");
      return { ok: true, json: async () => data };
    },
    Date: FixedDate, setInterval() {}, clearInterval() {},
  });
  return { get, calls, data, cached };
}

test("Feltadmin hides a stale or future round without changing the saved jobs", async () => {
  for (const [entry, date, offline] of [["?from=field", "2026-11-12", false], ["", "2026-11-12", true], ["", "2026-12-11", false], ["?runde=2026-11-13", "2026-11-12", false]]) {
    const h = launch(entry, date, { offline });
    await new Promise(setImmediate);
    assert.equal(h.get("#activeRound").classList.contains("hidden"), true);
    assert.equal(h.get("#snowOtherRound").classList.contains("hidden"), false);
    assert.equal(h.get("#nextJobCard").innerHTML, "");
    assert.equal(h.get("#snowReviewLink").href, `broyting.html?runde=${date}`);
    assert.equal(h.get("#snowReviewNotice").classList.contains("hidden"), true);
    assert.match(h.get("#snowSubline").textContent, /i dag/);
    assert.ok(h.calls.length > 0 && h.calls.every((method) => method === "GET"));
    assert.equal(JSON.parse(h.cached.get("sorgulen_snow_state_v1")).queue[0]._id, "test-job");
  }
});

test("A current Oslo round and the deliberate full-admin entry retain the ordinary next job", async () => {
  for (const [search, date] of [["?from=field", "2026-12-10"], ["", "2026-12-10"], ["?runde=2026-11-12", "2026-11-12"]]) {
    const h = launch(search, date);
    await new Promise(setImmediate);
    assert.equal(h.get("#activeRound").classList.contains("hidden"), false);
    assert.equal(h.get("#snowOtherRound").classList.contains("hidden"), true);
    assert.match(h.get("#nextJobCard").innerHTML, /Fiktiv kunde/);
    assert.equal(h.get("#snowReviewNotice").classList.contains("hidden"), !search.startsWith("?runde="));
  }
});
