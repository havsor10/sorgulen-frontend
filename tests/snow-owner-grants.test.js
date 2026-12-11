const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "admin/broyte-tilgang.js"), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));
function fixture(options = {}) {
  function element() {
    return {
      children: [], listeners: {}, value: "", textContent: "", hidden: false, disabled: false,
      addEventListener(name, fn) { this.listeners[name] = fn; },
      setAttribute(name, value) { this[name] = value; },
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      focus() { this.focused = true; },
      select() { this.selected = true; },
    };
  }
  const els = Object.create(null);
  const get = (id) => els[id] ||= element();
  get("grantSecret").hidden = true;
  get("grantDriverLink").href = "https://local.invalid/admin/broytesjafor.html";
  const storeReads = [];
  const calls = [];
  const copied = [];
  const windowEvents = {};
  let redirected = "";
  let grant;
  const window = {
    CONFIG: { API_BASE_URL: "https://isolated.invalid/api/" },
    location: { replace(url) { redirected = url; } },
    confirm: () => options.confirm !== false,
    addEventListener(name, fn) { windowEvents[name] = fn; },
  };
  const fetch = async (url, init) => {
    calls.push({ url, ...init });
    if (options.denied) return { ok: false, status: 403 };
    if (init.method === "GET") return { ok: true, status: 200, json: async () => ({ grants: grant ? [grant] : [] }) };
    if (url.endsWith("/revoke")) {
      grant.revokedAt = new Date().toISOString();
      return { ok: true, status: 200, json: async () => ({ ok: true, grant }) };
    }
    const data = JSON.parse(init.body);
    grant = { _id: "one-grant", ...data, expiresAt: new Date(Date.now() + 86400000).toISOString(), revokedAt: null };
    return { ok: true, status: 201, json: async () => ({ grant, token: "private-once-code" }) };
  };
  vm.runInNewContext(source, {
    window, document: { getElementById: get, createElement: element },
    localStorage: { getItem(key) { storeReads.push(key); return options.signedOut ? null : "owner-key"; } },
    fetch, navigator: { clipboard: { writeText: async (value) => { copied.push(value); } } },
  });
  return { get, calls, copied, windowEvents, storeReads, redirect: () => redirected };
}

test("owner creates, copies separately and revokes a single shift grant; token stays out of URL and storage", async () => {
  const f = fixture();
  await flush();
  assert.match(f.calls[0].url, /^https:\/\/isolated\.invalid\/api\/admin\/snow-driver\/grants\?roundDate=\d{4}-\d{2}-\d{2}$/);
  assert.equal(f.calls[0].cache, "no-store");
  f.get("grantLabel").value = ' Test <b>sjåfør</b> ';
  await f.get("grantCreate").listeners.submit({ preventDefault() {} });
  assert.deepEqual(JSON.parse(f.calls[1].body), { roundDate: f.get("grantDate").value, label: "Test <b>sjåfør</b>" });
  assert.equal(f.get("grantToken").value, "private-once-code");
  assert.match(f.get("grantDateDisplay").textContent, /Vald dato: \d{1,2}\. \p{L}+ \d{4}/u);
  assert.equal(f.get("grantSecret").hidden, false);
  await f.get("grantCopyToken").listeners.click();
  await f.get("grantCopyLink").listeners.click();
  assert.deepEqual(f.copied, ["private-once-code", "https://local.invalid/admin/broytesjafor.html"]);
  const row = f.get("grantList").children[0];
  assert.equal(row.children[0].children[0].textContent, "Test <b>sjåfør</b>");
  await row.children[1].listeners.click();
  assert.match(f.calls[3].url, /\/one-grant\/revoke$/);
  assert.equal(f.get("grantToken").value, "");
  assert.equal(f.get("grantSecret").hidden, true);
  assert.match(f.get("grantList").children[0].children[0].children[1].textContent, /trekt tilbake/);
  assert.equal(f.calls.every(call => call.headers["x-admin-key"] === "owner-key"), true);
  assert.doesNotMatch(JSON.stringify(f.calls), /private-once-code/);
  assert.equal(f.storeReads.every(key => key === "sorgulen_admin_key"), true);
});

test("leaving the page clears shown credentials", async () => {
  const f = fixture();
  f.get("grantLabel").value = "Test";
  await f.get("grantCreate").listeners.submit({ preventDefault() {} });
  f.windowEvents.pagehide();
  assert.equal(f.get("grantToken").value, "");
  assert.equal(f.get("grantSecret").hidden, true);
});

test("missing owner key redirects before contacting the API; rejected key never exposes a grant", async () => {
  const signedOut = fixture({ signedOut: true });
  assert.equal(signedOut.redirect(), "login.html");
  assert.deepEqual(signedOut.calls, []);
  const denied = fixture({ denied: true });
  await flush();
  assert.match(denied.get("grantListStatus").textContent, /eigartilgang/);
  assert.equal(denied.get("grantSecret").hidden, true);
});

test("linked owner screen keeps the driver URL separate", () => {
  const entry = fs.readFileSync(path.join(root, "admin/broyting.html"), "utf8");
  const owner = fs.readFileSync(path.join(root, "admin/broyte-tilgang.html"), "utf8");
  assert.match(entry, /class="snow-driver-access" href="broyte-tilgang\.html">\s*<span>Gi sjåførtilgang<\/span>/);
  assert.match(owner, /href="broytesjafor\.html"/);
  assert.match(owner, /name="referrer" content="no-referrer"/);
});
