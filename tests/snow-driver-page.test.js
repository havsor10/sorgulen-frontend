"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const script = fs.readFileSync("admin/broytesjafor.js", "utf8");
const html = fs.readFileSync("admin/broytesjafor.html", "utf8");

function storage() {
  const map = new Map();
  return { getItem: k => map.get(k), setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k), values: () => [...map.values()] };
}

function harness(clock, session, local, backend) {
  const elements = new Map();
  const listeners = new Map();
  const nav = { userAgent: "iPhone", onLine: !backend.offline };
  function element() {
    const handlers = {};
    return {
      dataset: {}, children: [],
      reportValidity() { return Boolean(this.value); },
      addEventListener: (event, cb) => { handlers[event] = cb; },
      trigger: async (event) => handlers[event]?.({ preventDefault() {} }),
      replaceChildren() { this.children = []; }, append(...children) { this.children.push(...children); },
      focus() {}, setAttribute(name, value) { this[name] = value; },
      removeAttribute(name) { delete this[name]; },
    };
  }
  function get(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.now])); }
    static now() { return Date.parse(clock.now); }
  }
  vm.runInNewContext(script, {
    window: { CONFIG: { API_BASE_URL: "https://example.invalid/api" }, addEventListener: (event, cb) => listeners.set(event, cb) },
    document: { getElementById: get, addEventListener() {}, createElement: element },
    localStorage: local, sessionStorage: session, navigator: nav, crypto: webcrypto, TextEncoder, Uint8Array,
    AbortSignal, Date: FixedDate, setInterval() {},
    fetch: async (url, opts) => {
      assert.equal(opts.headers.Authorization, `Bearer ${token}`);
      assert.equal("x-admin-key" in opts.headers, false);
      if (backend.offline) throw new TypeError("offline");
      const path = new URL(url).pathname.replace("/api/snow-driver", "");
      return backend.handle(path, opts.body && JSON.parse(opts.body));
    },
  });
  return { get, async connect(online) {
    nav.onLine = online;
    backend.offline = !online;
    await listeners.get(online ? "online" : "offline")();
  } };
}

const delay = () => new Promise(resolve => setTimeout(resolve, 25));
const token = "sd1_" + "E".repeat(43);
const ok = (data) => ({ ok: true, json: async () => structuredClone({ ok: true, ...data }) });
const response = (status) => ({ ok: false, status, json: async () => ({ ok: false }) });

function service({ verified = true } = {}) {
  const roundDate = "2026-12-10";
  const jobs = ["Fiktiv Ein", "Fiktiv To"].map((name, i) => ({
    _id: "stop-" + i, status: "queued", customerSnapshot: { name, address: i + " Dømeveg", phone: "40000000" },
    driveway: verified ? { cue: "Venstre for raud garasje", revision: "driveway-" + i, lat: null, lng: null } : null,
  }));
  let activeJob = null;
  let blockedRequests = [{ _id: "test-request", customerName: "Test", snowRequestedDate: roundDate, snowRequestedTime: "19:00" }];
  let round = null;
  const sent = [];
  const snapshots = () => ({ roundDate, round, activeJob, queue: jobs, nextJob: jobs[0], enquiries: blockedRequests, roundBlocked: false });
  return {
    sent,
    handle(path, body) {
      if (path === "/state") return ok(snapshots());
      if (path === "/round/start") { round = { _id: "r", roundDate }; return ok(snapshots()); }
      if (path === "/enquiries/test-request/approve") {
        assert.equal(body.confirmedTime, this.failApproval ? "19:00" : "19:30");
        if (this.failApproval) return response(409);
        blockedRequests = [];
        return ok({ decisionRecorded: true, queued: true, emailStatus: "failed" });
      }
      const [, id, action] = /^\/jobs\/([^/]+)\/(start|finish)$/.exec(path);
      sent.push({ id, action, ...body });
      if (action === "start") activeJob = { ...jobs.shift(), status: "active", startedAt: body.clientStartedAt };
      else activeJob = null;
      return ok(snapshots());
    },
  };
}

test("driver entry has no owner nav, invoice or admin credential", () => {
  assert.match(html, /type="password"/);
  assert.match(html, /Du får vaktkoden av den som gav deg brøytejobben/);
  assert.doesNotMatch(html, /admin-shell|admin\.css|faktura|Fiken/i);
  assert.doesNotMatch(script, /localStorage.setItem\(TOKEN_KEY|location\.(search|hash)/);
});

test("two-stop shift persists exact offline operation IDs and times through reload and syncs in order", async () => {
  const clock = { now: "2026-12-10T08:00:00Z" };
  const session = storage();
  const local = storage();
  const backend = service();
  let h = harness(clock, session, local, backend);
  h.get("driver-code").value = token;
  await h.get("driver-login").trigger("submit");
  assert.equal(h.get("driver-action").textContent, "Start runda");
  await h.get("driver-action").trigger("click");
  assert.equal(h.get("driver-name").textContent, "Fiktiv Ein");
  assert.match(h.get("driver-nav").href, /maps.apple.com.*D%C3%B8meveg/);
  await h.get("driver-action").trigger("click");
  assert.equal(h.get("route-title").textContent, "Brøyting pågår");
  assert.equal(h.get("driver-details").hidden, false);
  assert.equal(h.get("driver-call").href, "tel:40000000");
  assert.equal(backend.sent[0].drivewayRevision, "driveway-0");
  await h.get("driver-notebtn").trigger("click");
  h.get("driver-worknote").value = "Porten var open.";
  await h.get("driver-worknote").trigger("input");
  clock.now = "2026-12-10T08:05:00Z";
  await h.get("driver-action").trigger("click");
  assert.equal(h.get("driver-name").textContent, "Fiktiv To");
  assert.equal(backend.sent[1].workNote, "Porten var open.");
  assert.equal(h.get("driver-details").hidden, true);

  await h.connect(false);
  await h.get("driver-action").trigger("click");
  clock.now = "2026-12-10T08:11:00Z";
  await h.get("driver-action").trigger("click");
  assert.match(h.get("driver-sync").textContent, /Utan nett.*2 lagra.*ikkje stadfesta/);
  assert.equal(h.get("driver-logout").disabled, true);
  const [pendingValue] = local.values();
  assert.doesNotMatch(pendingValue, /Fiktiv|Dømeveg|sd1_/);
  const pending = JSON.parse(pendingValue);
  assert.equal(pending.length, 2);
  assert.equal(pending[0].body.clientStartedAt, "2026-12-10T08:05:00.000Z");
  assert.equal(pending[1].body.clientFinishedAt, "2026-12-10T08:11:00.000Z");

  h = harness(clock, session, local, backend);
  await delay();
  assert.match(h.get("driver-sync").textContent, /Utan nett.*2 lagra.*ikkje stadfesta/);
  assert.equal(h.get("route-title").textContent, "Ingen fleire stopp i køen");
  await h.connect(true);
  assert.equal(h.get("driver-sync").textContent, "Alt er synkronisert");
  assert.match(h.get("driver-message").textContent, /Brøytetida er lagra i systemet/);
  assert.equal(local.values().length, 0);
  assert.equal(backend.sent.length, 4);
  assert.deepEqual(backend.sent.slice(2).map((x) => x.operationId), pending.map((x) => x.body.operationId));
});

test("approval must not claim email was sent after 409 or an unconfirmed mail result", async () => {
  const backend = service();
  const h = harness({ now: "2026-12-10T08:00:00Z" }, storage(), storage(), backend);
  h.get("driver-code").value = token;
  await h.get("driver-login").trigger("submit");
  let approval = h.get("driver-request-list").children[0].children[4];
  backend.failApproval = true;
  await approval.trigger("click");
  assert.match(h.get("driver-message").textContent, /ikkje stadfesta her/);
  backend.failApproval = false;
  h.get("driver-request-list").children[0].children[3].children[0].value = "19:30";
  approval = h.get("driver-request-list").children[0].children[4];
  await approval.trigger("click");
  assert.match(h.get("driver-message").textContent, /lagt i kø.*ikkje stadfesta/);
  assert.equal(h.get("driver-enquiries").hidden, true);
});

test("unverified driveway cannot be started by clicking the primary control", async () => {
  const backend = service({ verified: false });
  const h = harness({ now: "2026-12-10T08:00:00Z" }, storage(), storage(), backend);
  h.get("driver-code").value = token;
  await h.get("driver-login").trigger("submit");
  await h.get("driver-action").trigger("click");
  assert.equal(h.get("driver-action").disabled, true);
  assert.match(h.get("driver-driveway").textContent, /ikkje kontrollert/);
  await h.get("driver-action").trigger("click");
  assert.equal(backend.sent.length, 0);
});
