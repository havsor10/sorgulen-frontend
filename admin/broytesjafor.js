(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const TOKEN_KEY = "snow-driver-grant";
  const CACHE_KEY = "snow-driver-shift-cache";
  const BASE = String(window.CONFIG?.API_BASE_URL || "").replace(/\/$/, "");
  const ui = Object.fromEntries([
    "date", "sync", "message", "login", "code", "work", "name", "address", "notes", "elapsed",
    "nav", "action", "count", "enquiries", "request-list", "retry", "logout",
    "stop", "context", "driveway", "arrival", "location", "gps", "defer",
    "details", "call", "notebtn", "worknote", "camera", "file", "docstatus", "removephoto",
  ].map((id) => [id, byId(`driver-${id}`)]));
  const title = byId("route-title");
  const model = { token: "", key: "", server: null, outbox: [], busy: false, connected: false, blocked: false, pendingServerStart: "", rejectedStart: "" };
  const PHOTO_MAX = 75000;
  let noteOpen = false, displayedJob = "", locationCheck = {}, photoBusy = "";
  const draftKey = id => model.key + ":job:" + id;
  const evidence = id => id ? (getJson(localStorage, draftKey(id)) || {}) : {};
  const saveEvidence = (id, fields) => localStorage.setItem(draftKey(id), JSON.stringify({ ...evidence(id), ...fields }));
  const verifiedDriveway = job => Boolean(job?.driveway?.revision && job?.driveway?.cue && job?.customerSnapshot?.address);
  const activeId = () => route().active?._id || "";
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
      throw Object.assign(new Error(data?.error || "Brøytesystemet avviste handlinga."), { status: response.status, code: data?.code });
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
        if (op.id === model.pendingServerStart || op.id === model.rejectedStart) continue;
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
    ui.address.textContent = showJob ? customer?.address || "Adresse manglar" : "";
    ui.stop.dataset.active = String(Boolean(showJob && active));
    ui.context.textContent = active && showJob ? "Aktivt oppdrag" : "Dagens runde";
    ui.arrival.hidden = !showJob || Boolean(active);
    const confirmed = verifiedDriveway(job);
    ui.driveway.hidden = !showJob;
    ui.driveway.textContent = !showJob ? "" : confirmed ? job.driveway.cue :
      active ? "" : "Innkøyringa er ikkje kontrollert. Ring Håvard eller hopp over.";
    if (active && !confirmed) ui.driveway.hidden = true;
    const pin = confirmed && Number.isFinite(job.driveway.lat) && Number.isFinite(job.driveway.lng);
    ui.gps.hidden = !pin || Boolean(active) || !navigator.geolocation;
    ui.location.hidden = !showJob || Boolean(active) || !locationCheck[job._id]?.message;
    ui.location.textContent = showJob ? locationCheck[job._id]?.message || "" : "";
    ui.defer.disabled = model.busy || !online || pending > 0;
    ui.details.hidden = !showJob || !active;
    const phone = String(customer?.phone || "").replace(/[^+0-9]/g, "");
    ui.call.hidden = ui.details.hidden || !/^\+?[0-9]{5,15}$/.test(phone);
    if (ui.call.hidden) ui.call.removeAttribute("href"); else ui.call.href = "tel:" + phone;
    const id = active?._id || "";
    const draft = evidence(id);
    if (displayedJob !== id) {
      displayedJob = id; noteOpen = false;
      ui.worknote.value = draft.workNote || "";
    }
    ui.notebtn.setAttribute("aria-expanded", String(noteOpen));
    ui.worknote.hidden = ui.details.hidden || !noteOpen;
    ui.worknote.disabled = Boolean(photoBusy) || model.busy;
    ui.camera.disabled = Boolean(photoBusy) || model.busy;
    ui.removephoto.hidden = ui.details.hidden || !draft.workPhoto;
    ui.docstatus.textContent = photoBusy === id && id ? "Gjer klart biletet …" :
      [draft.workNote ? "Notat" : "", draft.workPhoto ? "Bilete" : ""].filter(Boolean).join(" og ") + (draft.workNote || draft.workPhoto ? " lagra her. Blir sendt med Ferdig." : "");
    ui.notes.textContent = showJob ? [job.scheduledTime ? `Avtalt kl. ${job.scheduledTime}` : "", job.note].filter(Boolean).join(" · ") : blockedRound ? "Be Håvard sjå til den førre runda. Ingen gamle stopp vert starta her." : "";
    ui.nav.hidden = !(showJob && customer?.address);
    if (ui.nav.hidden) ui.nav.removeAttribute("href");
    else {
      const address = encodeURIComponent(pin ? job.driveway.lat + "," + job.driveway.lng : customer.address);
      ui.nav.href = /iPhone|iPad|iPod/.test(navigator.userAgent) ? `https://maps.apple.com/?daddr=${address}` : `https://www.google.com/maps/dir/?api=1&destination=${address}`;
    }
    const action = showJob ? (active ? "finish" : "start") : model.server && currentDay && !round && !blockedRound && !model.blocked ? "round" : "";
    ui.action.hidden = !action;
    ui.action.dataset.kind = action;
    ui.action.dataset.id = showJob ? String(job._id) : "";
    ui.action.textContent = { start: "Rett innkøyring – start brøyting", finish: "Ferdig – stopp og lagre", round: "Start runda" }[action] || "";
    ui.action.disabled = model.busy || Boolean(model.rejectedStart) || Boolean(photoBusy) || (action === "round" && !online) ||
      (action === "start" && (!confirmed || locationCheck[job._id]?.far === true || locationCheck[job._id]?.checking === true));
    ui.count.textContent = round && currentDay && !model.blocked ? `${queue.length} stopp i kø` : "";
    renderTime();
    renderRequests();
    if (active) ui.enquiries.hidden = true;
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
        if (op.kind === "start") { model.pendingServerStart = ""; model.rejectedStart = ""; }
        if (op.kind === "finish") {
          try { localStorage.removeItem(draftKey(op.id)); } catch { /* already saved server-side */ }
        }
        finished ||= op.kind === "finish";
      }
      if (!saveState(await api("/state"))) throw new Error("Fekk ikkje lasta vakta.");
      model.connected = true;
      msg(finished ? "Brøytetida er lagra i systemet." : "");
    } catch (error) {
      model.connected = !error.network && !model.blocked && Boolean(model.server);
      if (model.outbox[0]?.kind === "start" && !error.network && !model.blocked) {
        model.rejectedStart = model.outbox[0].id;
      }
      if (error.code === "driveway_confirmation_required") {
        msg("Innkøyringa har endra seg. Stopp før du brøytar, og ring Håvard. Registreringa ligg framleis på telefonen.");
      } else if (model.blocked) msg(model.outbox.length ? "Ikkje slett nettlesardata. Be Håvard opne tilgang til vakta før tidene kan synkroniserast." : "Vaktkoden er ugyldig eller utløpt. Logg ut og prøv med rett kode.");
      else if (model.outbox.length) msg(error.network ? "Tidene blir sende på nytt når sambandet er tilbake." : "Ei tid er ikkje stadfesta. Ho er lagra på telefonen; prøv synkronisering eller ta kontakt med Håvard.");
      else msg(error.network ? "Får ikkje kontakt med brøytesystemet akkurat no." : "Fekk ikkje oppdatert vakta. Prøv igjen.");
    } finally { model.pendingServerStart = ""; model.busy = false; render(); }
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

  ui.notebtn.addEventListener("click", () => {
    noteOpen = !noteOpen; render(); if (noteOpen) ui.worknote.focus();
  });
  ui.worknote.addEventListener("input", () => {
    const id = activeId(); if (!id) return;
    try { saveEvidence(id, { workNote: ui.worknote.value.slice(0, 800) }); }
    catch { ui.worknote.value = evidence(id).workNote || ""; msg("Notatet blei ikkje lagra. Telefonen har for lite plass."); }
  });
  ui.camera.addEventListener("click", () => { if (activeId()) ui.file.click(); });
  ui.removephoto.addEventListener("click", () => {
    const id = activeId(); if (!id || photoBusy) return;
    try { saveEvidence(id, { workPhoto: "" }); render(); }
    catch { msg("Fekk ikkje fjerna biletet."); }
  });
  async function makeWorkPhoto(file) {
    if (!file || (file.type && !file.type.startsWith("image/")) || file.size > 25_000_000) throw new Error("Vel eit bilete under 25 MB.");
    const url = URL.createObjectURL(file);
    try {
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Kameraformatet kunne ikkje lesast.");
      for (const size of [960, 760, 580, 420]) {
        const scale = Math.min(1, size / Math.max(picture.naturalWidth, picture.naturalHeight));
        canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/jpeg", .66);
        if (data.startsWith("data:image/jpeg;base64,") && data.length <= PHOTO_MAX) return data.split(",")[1];
      }
      throw new Error("Biletet er for stort. Prøv eit nytt.");
    } finally { URL.revokeObjectURL(url); }
  }
  ui.file.addEventListener("change", async () => {
    const id = activeId(), key = model.key, file = ui.file.files?.[0];
    ui.file.value = "";
    if (!id || !file || photoBusy) return;
    photoBusy = id; render();
    try {
      const workPhoto = await makeWorkPhoto(file);
      if (model.key !== key || activeId() !== id) throw new Error("Oppdraget er endra. Biletet blei ikkje lagra.");
      saveEvidence(id, { workPhoto }); msg();
    } catch (error) { msg(error.message || "Biletet blei ikkje lagra."); }
    finally { photoBusy = ""; render(); }
  });
  ui.gps.addEventListener("click", () => {
    const job = route().queue[0], driveway = job?.driveway;
    if (!job || !navigator.geolocation || !Number.isFinite(driveway?.lat) || !Number.isFinite(driveway?.lng)) return;
    locationCheck[job._id] = { checking: true, message: "Sjekkar posisjonen …" }; render();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const rad = Math.PI / 180, dlat = (driveway.lat - coords.latitude) * rad, dlng = (driveway.lng - coords.longitude) * rad;
      const h = Math.sin(dlat / 2) ** 2 + Math.cos(coords.latitude * rad) * Math.cos(driveway.lat * rad) * Math.sin(dlng / 2) ** 2;
      const distance = 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
      const far = coords.accuracy <= 55 && distance > Math.max(120, 3 * coords.accuracy);
      locationCheck[job._id] = { far, message: far ? "GPS viser at du er langt frå kartnåla. Hopp over eller ring Håvard." :
        "GPS kan ikkje skilje naboane. Sjekk husnummeret og kjenneteiknet." };
      render();
    }, () => {
      locationCheck[job._id] = { far: locationCheck[job._id]?.far === true, message: "Fekk ikkje sikker GPS-posisjon. Sjekk husnummer og kjenneteikn." };
      render();
    }, { maximumAge: 0, timeout: 4500, enableHighAccuracy: false });
  });
  ui.defer.addEventListener("click", async () => {
    const job = route().queue[0];
    if (!job || route().active || model.busy || model.outbox.length || !navigator.onLine) return;
    if (!window.confirm("Hopp over denne kunden? Håvard ser at innkøyringa må avklarast.")) return;
    await oneOnlineAction(`/jobs/${encodeURIComponent(job._id)}/defer`, "round");
  });

  ui.action.addEventListener("click", async () => {
    if (model.busy || model.blocked || !model.server) return;
    const { kind, id } = ui.action.dataset;
    if (kind !== "finish" && !isShiftDay()) { render(); return; }
    if (kind === "round") { await oneOnlineAction("/round/start", "round"); return; }
    if (!id || !["start", "finish"].includes(kind)) return;
    const { active, queue } = route();
    if (model.rejectedStart || photoBusy || (kind === "start" ? active || queue[0]?._id !== id : active?._id !== id)) return;
    if (kind === "start" && (!verifiedDriveway(queue[0]) || locationCheck[id]?.far || locationCheck[id]?.checking)) return;
    const timestamp = new Date().toISOString();
    try {
      const operationId = crypto.randomUUID();
      const body = kind === "start" ? { operationId, clientStartedAt: timestamp, drivewayRevision: queue[0].driveway.revision } :
        { operationId, clientFinishedAt: timestamp, ...evidence(id) };
      persistOutbox([...model.outbox, { kind, id, body }]);
      if (kind === "start" && navigator.onLine) model.pendingServerStart = id;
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
