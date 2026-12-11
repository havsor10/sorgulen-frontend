(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const TOKEN_KEY = "snow-driver-grant";
  const CACHE_KEY = "snow-driver-shift-cache";
  const BASE = String(window.CONFIG?.API_BASE_URL || "").replace(/\/$/, "");
  const ui = Object.fromEntries([
    "date", "sync", "message", "login", "code", "work", "name", "address", "notes", "elapsed",
    "nav", "action", "count", "enquiries", "request-list", "retry", "logout",
  ].map((id) => [id, byId(`driver-${id}`)]));
  const title = byId("route-title");
  const model = { token: "", key: "", server: null, outbox: [], busy: false, connected: false, blocked: false };
  const dayFormat = new Intl.DateTimeFormat("nb-NO", { timeZone: "Europe/Oslo", dateStyle: "long" });
  const formatDate = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? dayFormat.format(new Date(`${date}T12:00:00Z`)) : "";
  function osloToday() {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
  }
  const isShiftDay = () => model.server?.roundDate === osloToday();
  const validToken = (value) => /^sd1_[A-Za-z0-9_-]{43}$/.test(value);
  const getJson = (storage, key) => {
    try { return JSON.parse(storage.getItem(key) || "null"); } catch { return null; }
  };
  const msg = (text = "") => { ui.message.textContent = text; ui.message.hidden = !text; };

  async function outboxKey(token) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    return "snow-driver-outbox-v1:" + Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function persistOutbox(next) {
    if (next.length) localStorage.setItem(model.key, JSON.stringify(next));
    else localStorage.removeItem(model.key);
    model.outbox = next;
  }

  function saveState(data, keepPriorEnquiries = false) {
    if (!data || typeof data.roundDate !== "string") return false;
    if (keepPriorEnquiries && !Array.isArray(data.enquiries)) data = { ...data, enquiries: model.server?.enquiries || [] };
    model.server = data;
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ key: model.key, data })); } catch { /* outbox is still durable */ }
    return true;
  }

  async function api(path, body) {
    if (!BASE) throw new Error("Manglar tilkopling til brøytesystemet.");
    let response;
    try {
      response = await fetch(`${BASE}/snow-driver${path}`, {
        method: body === undefined ? "GET" : "POST", cache: "no-store", signal: AbortSignal.timeout(12000),
        headers: { Authorization: `Bearer ${model.token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      model.connected = false;
      throw Object.assign(new Error("Sambandet fall ut."), { network: true });
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if ([401, 403].includes(response.status)) {
        model.blocked = true;
        model.server = null;
        try { sessionStorage.removeItem(CACHE_KEY); } catch { /* view is cleared anyway */ }
      }
      throw Object.assign(new Error("Brøytesystemet avviste handlinga."), { status: response.status });
    }
    if (!data || data.ok === false) throw new Error("Fekk ikkje eit stadfesta svar.");
    return data;
  }

  function route() {
    const seen = new Set();
    const queue = [model.server?.nextJob, ...(model.server?.queue || [])].filter((job) => {
      if (!job?._id || !["queued", "on_way", "en_route"].includes(job.status || "queued") || seen.has(job._id)) return false;
      seen.add(job._id);
      return true;
    });
    let active = model.server?.activeJob || null;
    const justFinished = new Set();
    for (const op of model.outbox) {
      if (op.kind === "start") {
        if (active?._id === op.id) continue;
        const idx = queue.findIndex((job) => job._id === op.id);
        if (idx !== -1) active = { ...queue.splice(idx, 1)[0], startedAt: op.body.clientStartedAt };
      } else {
        if (active?._id === op.id) active = null;
        justFinished.add(op.id);
      }
    }
    return { active, queue: queue.filter((job) => !justFinished.has(job._id) && job._id !== active?._id) };
  }

  function renderTime() {
    const started = route().active?.startedAt;
    const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(started)) / 1000));
    ui.elapsed.hidden = !Number.isFinite(seconds);
    if (!ui.elapsed.hidden) {
      const duration = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
      ui.elapsed.textContent = duration.map((n) => String(n).padStart(2, "0")).join(":");
    }
  }

  const timeDrafts = new Map();

  function renderRequests() {
    const list = isShiftDay() ? model.server?.enquiries || [] : [];
    ui.enquiries.hidden = !list.length;
    ui["request-list"].replaceChildren();
    for (const req of list) {
      const card = document.createElement("article");
      const name = document.createElement("strong");
      const address = document.createElement("p");
      const date = document.createElement("p");
      const approve = document.createElement("button");
      const label = document.createElement("label");
      const time = document.createElement("input");
      label.textContent = "Stadfesta klokkeslett ";
      time.type = "time";
      time.required = true;
      time.value = timeDrafts.has(req._id) ? timeDrafts.get(req._id) : req.snowRequestedTime || "";
      time.addEventListener("input", () => timeDrafts.set(req._id, time.value));
      label.append(time);
      name.textContent = req.customerName || "Kunde";
      address.textContent = req.customerAddress || "";
      date.textContent = [formatDate(req.snowRequestedDate), req.snowRequestedTime && `Ønskt kl. ${req.snowRequestedTime}`].filter(Boolean).join(" · ");
      approve.type = "button";
      approve.textContent = "Stadfest tid og legg i kø";
      approve.disabled = model.busy || !model.connected || model.blocked;
      approve.addEventListener("click", () => {
        if (!time.reportValidity()) return;
        return approveRequest(req._id, time.value);
      });
      card.append(name, address, date, label, approve);
      ui["request-list"].append(card);
    }
  }

  function render() {
    const open = Boolean(model.token);
    ui.login.hidden = open;
    ui.work.hidden = !open;
    ui.date.textContent = formatDate(model.server?.roundDate);
    const pending = model.outbox.length;
    const online = model.connected && !model.blocked;
    ui.sync.dataset.tone = !online || pending ? "warning" : "good";
    if (!open) ui.sync.textContent = model.busy ? "Kontrollerer vaktkoden…" : "Logg inn med vaktkoden.";
    else if (model.blocked) ui.sync.textContent = pending ? "Vaktkoden blei avvist. Tider ventar framleis på denne telefonen." : "Vaktkoden blei avvist. Ingen rute er synleg.";
    else if (pending) ui.sync.textContent = online ? `Lagra på telefonen · ${pending} ventar på stadfesting` : `Utan nett · ${pending} lagra på telefonen · ikkje stadfesta`;
    else if (!online) ui.sync.textContent = "Offline · viser sist stadfesta rute";
    else ui.sync.textContent = "Alt er synkronisert";
    ui.retry.disabled = model.busy;
    ui.logout.disabled = model.busy || pending > 0;
    const { active, queue } = route();
    const currentDay = isShiftDay();
    const job = active || (currentDay ? queue[0] : null);
    const customer = job?.customerSnapshot;
    const round = model.server?.round;
    const blockedRound = model.server?.roundBlocked;
    const showJob = Boolean(model.server && !model.blocked && job && round);
    title.textContent = model.blocked ? "Vakta er ikkje tilgjengeleg" : !model.server ? "Vent på tilkopling" : !currentDay && !active ? "Denne vaktkoden er ikkje for i dag" : blockedRound ? "Runda må frigjerast" : !round ? "Start brøyterunda" : active ? "Brøyting pågår" : job ? "Neste kunde" : "Ingen fleire stopp i køen";
    ui.name.textContent = showJob ? customer?.name || "Kunde" : "";
    ui.address.textContent = showJob ? customer?.address || "" : "";
    ui.notes.textContent = showJob ? [job.scheduledTime ? `Avtalt kl. ${job.scheduledTime}` : "", job.note].filter(Boolean).join(" · ") : blockedRound ? "Be Håvard sjå til den førre runda. Ingen gamle stopp vert starta her." : "";
    ui.nav.hidden = !(showJob && customer?.address);
    if (ui.nav.hidden) ui.nav.removeAttribute("href");
    else {
      const address = encodeURIComponent(customer.address);
      ui.nav.href = /iPhone|iPad|iPod/.test(navigator.userAgent) ? `https://maps.apple.com/?daddr=${address}` : `https://www.google.com/maps/dir/?api=1&destination=${address}`;
    }
    const action = showJob ? (active ? "finish" : "start") : model.server && currentDay && !round && !blockedRound && !model.blocked ? "round" : "";
    ui.action.hidden = !action;
    ui.action.dataset.kind = action;
    ui.action.dataset.id = showJob ? String(job._id) : "";
    ui.action.textContent = { start: "Start brøyting", finish: "Stopp og lagre tid", round: "Start runda" }[action] || "";
    ui.action.disabled = model.busy || (action === "round" && !online);
    ui.count.textContent = round && currentDay && !model.blocked ? `${queue.length} stopp i kø` : "";
    renderTime();
    renderRequests();
  }

  async function sync() {
    if (!model.token || model.busy) return;
    model.busy = true;
    render();
    let finished = false;
    try {
      model.blocked = false;
      while (model.outbox.length) {
        const op = model.outbox[0];
        const data = await api(`/jobs/${encodeURIComponent(op.id)}/${op.kind}`, op.body);
        if (!saveState(data, true)) throw new Error("Fekk ikkje stadfesta registreringa.");
        persistOutbox(model.outbox.slice(1));
        finished ||= op.kind === "finish";
      }
      if (!saveState(await api("/state"))) throw new Error("Fekk ikkje lasta vakta.");
      model.connected = true;
      msg(finished ? "Brøytetida er lagra i systemet." : "");
    } catch (error) {
      model.connected = !error.network && !model.blocked && Boolean(model.server);
      if (model.blocked) msg(model.outbox.length ? "Ikkje slett nettlesardata. Be Håvard opne tilgang til vakta før tidene kan synkroniserast." : "Vaktkoden er ugyldig eller utløpt. Logg ut og prøv med rett kode.");
      else if (model.outbox.length) msg(error.network ? "Tidene blir sende på nytt når sambandet er tilbake." : "Ei tid er ikkje stadfesta. Ho er lagra på telefonen; prøv synkronisering eller ta kontakt med Håvard.");
      else msg(error.network ? "Får ikkje kontakt med brøytesystemet akkurat no." : "Fekk ikkje oppdatert vakta. Prøv igjen.");
    } finally { model.busy = false; render(); }
  }

  async function openGrant(token) {
    if (!validToken(token)) { msg("Vaktkoden er ikkje i rett format."); return; }
    model.busy = true;
    render();
    try {
      const key = await outboxKey(token);
      const pending = getJson(localStorage, key);
      sessionStorage.setItem(TOKEN_KEY, token);
      model.key = key;
      model.token = token;
      model.outbox = Array.isArray(pending) ? pending : [];
      const cached = getJson(sessionStorage, CACHE_KEY);
      model.server = cached?.key === key ? cached.data : null;
      ui.code.value = "";
      msg();
    } catch { msg("Telefonen kunne ikkje lagre vakta trygt. Prøv i ein vanleg nettlesarfane."); }
    finally { model.busy = false; render(); }
    if (model.token) await sync();
  }

  async function oneOnlineAction(path, mode, body = {}, requestId = "") {
    if (model.busy || model.blocked || !model.connected) return;
    model.busy = true;
    render();
    try {
      const result = await api(path, body);
      if (mode === "round") saveState(result, true);
      if (mode === "approve") {
        if (requestId) timeDrafts.delete(requestId);
        msg(result.emailStatus === "sent" ? "Oppdraget er lagt i kø. Stadfestinga er sendt på e-post." : "Oppdraget er lagt i kø. E-post til kunden er ikkje stadfesta.");
      }
      try {
        if (!saveState(await api("/state"))) throw new Error("Ugyldig rutesvar");
      } catch {
        msg(mode === "approve" ? "Godkjenninga fekk svar, men ruta blei ikkje oppdatert her. Oppdater før du godkjenner på nytt." : "Fekk ikkje oppdatert ruta. Prøv å oppdatere.");
      }
    } catch (error) {
      msg(mode === "approve" ? "Godkjenninga er ikkje stadfesta her. Oppdater før du prøver igjen; ikkje lov kunden eit oppdrag enno." :
        error.status === 409 ? "Runda kan ikkje startast no. Be Håvard sjå til den førre runda." : "Start av runda er ikkje stadfesta. Oppdater og prøv igjen.");
    } finally { model.busy = false; render(); }
  }

  function approveRequest(id, confirmedTime) {
    if (!id || !isShiftDay() || !model.server?.enquiries?.some((req) => req._id === id)) return;
    return oneOnlineAction(`/enquiries/${encodeURIComponent(id)}/approve`, "approve", { confirmedTime }, id);
  }

  ui.login.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!model.busy) await openGrant(ui.code.value.trim());
  });

  ui.action.addEventListener("click", async () => {
    if (model.busy || model.blocked || !model.server) return;
    const { kind, id } = ui.action.dataset;
    if (kind !== "finish" && !isShiftDay()) { render(); return; }
    if (kind === "round") { await oneOnlineAction("/round/start", "round"); return; }
    if (!id || !["start", "finish"].includes(kind)) return;
    const { active, queue } = route();
    if (kind === "start" ? active || queue[0]?._id !== id : active?._id !== id) return;
    const timestamp = new Date().toISOString();
    try {
      const operationId = crypto.randomUUID();
      const body = kind === "start" ? { operationId, clientStartedAt: timestamp } : { operationId, clientFinishedAt: timestamp };
      persistOutbox([...model.outbox, { kind, id, body }]);
    } catch { msg("Kunne ikkje lagre på telefonen. Tida er ikkje registrert."); return; }
    render();
    if (navigator.onLine) await sync();
    else { model.connected = false; render(); }
  });

  ui.retry.addEventListener("click", sync);
  ui.logout.addEventListener("click", () => {
    if (model.busy || model.outbox.length) return;
    sessionStorage.removeItem(TOKEN_KEY);
    timeDrafts.clear();
    sessionStorage.removeItem(CACHE_KEY);
    Object.assign(model, { token: "", key: "", server: null, blocked: false, connected: false });
    msg();
    render();
  });
  window.addEventListener("online", sync);
  window.addEventListener("offline", () => { model.connected = false; render(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && navigator.onLine) sync(); });
  setInterval(renderTime, 1000);
  setInterval(() => { if (navigator.onLine && !document.hidden) sync(); }, 20000);

  // Never load a credential from a URL. The user pastes it into the password field.
  try {
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (token) openGrant(token);
    else render();
  } catch { render(); }
})();
