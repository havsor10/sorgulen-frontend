const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const dir = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(dir, file), "utf8");
const src = read("prisestimat.js");

function fixture({ query = "", failQuestions = false, failSend = false } = {}) {
  class Element {
    constructor() {
      this.value = "";
      this.textContent = "";
      this.style = {};
      this.attrs = {};
      this.handlers = {};
      this.dataset = {};
      this.disabled = false;
      const classes = new Set();
      this.classList = {
        add: x => classes.add(x),
        remove: x => classes.delete(x),
        toggle: (x, yes) => yes ? classes.add(x) : classes.delete(x),
        contains: x => classes.has(x),
      };
    }
    addEventListener(name, fn) { this.handlers[name] = fn; }
    setAttribute(key, value) { this.attrs[key] = value; }
    removeAttribute(key) { delete this.attrs[key]; }
    focus() {}
    scrollIntoView() {}
    checkValidity() { return true; }
  }
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const buttons = ["questions", "call_visit"].map(value => {
    const el = new Element(); el.dataset.followup = value; return el;
  });
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (url.endsWith("/questions")) {
      if (failQuestions) throw new Error("Controlled test failure");
      return { ok: true, json: async () => ({ questions: [], complete: true }) };
    }
    if (failSend) throw new Error("No response");
    return { ok: true, json: async () => ({ success: true }) };
  };
  vm.runInNewContext(src, {
    window: { CONFIG: { API_BASE_URL: "https://example.invalid/api" }, location: { search: query } },
    document: { getElementById: get, querySelectorAll: () => buttons },
    URLSearchParams, fetch,
  });
  const describe = () => {
    get("peDesc").value = "Rens over inngangspartiet";
    get("peAddress").value = "Syntetisk adresse";
    get("peTiming").value = "Fleksibelt / ingen bestemt dato";
  };
  const provideContact = () => {
    get("peName").value = "Fiktiv test";
    get("pePhone").value = "00000000";
  };
  return { get, calls, describe, provideContact,
    submit: () => get("peSubmit").handlers.click(),
    back: () => get("peBack").handlers.click(),
    choose: i => buttons[i].handlers.click(),
  };
}

test("public entry points clearly name the task and lead to the intended surface", () => {
  const home = read("index.html");
  assert.match(home, /Sjekk brøytedato/);
  assert.match(home, /href="\/utleie\/"[^>]*>Lei utstyr/);
  assert.match(home, /href="\/prisestimat(?:\.html)?\?service=Takrennevask/);
  assert.doesNotMatch(home.match(/<header>[\s\S]*?<\/header>/)[0], /Tilbud/);
  const contact = read("kontakt.html");
  assert.match(contact, /href="tel:\+4740730187"[^>]*>Ring/);
  assert.doesNotMatch(contact, /Chat med oss|Dekkskift/);
  const faq = read("sporsmal.html");
  assert.equal((faq.match(/<details class="faq-item">/g) || []).length, 12);
  assert.equal((faq.match(/<summary class="faq-question">/g) || []).length, 12);
  assert.doesNotMatch(faq, /querySelectorAll\('\.faq-question'/);
});

test("service prefill, no questions, final review and explicit submission", async () => {
  const f = fixture({ query: "?service=Takrennevask%20og%20rens" });
  assert.match(f.get("peService").textContent, /Takrennevask/);
  assert.equal(f.get("peDesc").value, "");
  await f.submit();
  assert.match(f.get("peMsg").textContent, /Beskriv/);
  f.describe();
  await f.submit();
  assert.equal(f.get("peStep2").attrs["aria-current"], "step");
  f.choose(0);
  await f.submit();
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0].body.description, /^Takrennevask og rens: Rens/);
  assert.equal(f.get("peStep3").attrs["aria-current"], "step");
  assert.match(f.get("peReview").textContent, /Rens over inngangspartiet/);
  await f.submit();
  assert.equal(f.calls.length, 1);
  f.provideContact();
  await f.submit();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].url, "https://example.invalid/api/requests");
  assert.equal(f.calls[1].body.intakeMethod, "questions");
});

test("question failure retains data, back navigation and callback fallback", async () => {
  const f = fixture({ query: "?service=!random", failQuestions: true, failSend: true });
  assert.equal(f.get("peService").textContent, "");
  f.describe(); await f.submit(); f.choose(0); await f.submit();
  assert.match(f.get("peMsg").textContent, /fylt inn er beholdt/);
  f.back();
  assert.equal(f.get("peDesc").value, "Rens over inngangspartiet");
  await f.submit(); f.choose(1); await f.submit(); f.provideContact(); await f.submit();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].body.intakeMethod, "call_visit");
  assert.equal(f.get("peName").value, "Fiktiv test");
  assert.match(f.get("peMsg").textContent, /Opplysningene dine er beholdt/);
});
