(() => {
  "use strict";

  const API = (window.CONFIG && window.CONFIG.API_BASE_URL) || "https://sorgulen-backend-2.onrender.com/api";
  const reviewDate = new URLSearchParams(location.search).get("runde");
  const ADMIN_KEY = "sorgulen_admin_key";
  const CACHE_KEY = "sorgulen_snow_state_v1";
  const PENDING_KEY = "sorgulen_snow_pending_v1";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const uuid = (prefix = "snow") => globalThis.crypto?.randomUUID?.() || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const adminKey = () => (localStorage.getItem(ADMIN_KEY) || "").trim();

  const state = { data: null, knownIds: new Set(), timer: null, poll: null, location: null, flushing: false, searchTimer: null };
  const els = {
    noRound: $("#noRound"), activeRound: $("#activeRound"), otherRound: $("#snowOtherRound"), otherRoundDate: $("#snowOtherRoundDate"), reviewLink: $("#snowReviewLink"), reviewNotice: $("#snowReviewNotice"), reviewDate: $("#snowReviewDate"), notice: $("#snowNotice"), connection: $("#snowConnection"),
    requests: $("#snowRequests"), requestCount: $("#snowRequestCount"), requestList: $("#snowRequestList"), requestMore: $("#snowRequestMore"),
    approved: $("#snowApproved"), approvedCount: $("#snowApprovedCount"), approvedList: $("#snowApprovedList"),
    inbox: $("#snowInbox"), inboxCount: $("#snowInboxCount"), inboxHint: $("#snowInboxHint"),
    inboxList: $("#snowInboxList"), inboxMore: $("#snowInboxMore"),
    prepareRound: $("#snowPrepareRoundBtn"), prepareHelp: $("#snowPrepareHelp"),
    activeJob: $("#activeJobCard"), nextJob: $("#nextJobCard"), queue: $("#snowQueue"), deferred: $("#snowDeferred"), done: $("#snowDone"),
    queueSection: $("#queueSection"), deferredSection: $("#deferredSection"), sumQueued: $("#sumQueued"), sumDone: $("#sumDone"), sumRemaining: $("#sumRemaining"), queueCount: $("#queueCount"),
    modal: $("#snowModal"), modalTitle: $("#snowModalTitle"), modalEyebrow: $("#snowModalEyebrow"), modalBody: $("#snowModalBody"), subline: $("#snowSubline"),
  };

  function setConnection(online = navigator.onLine) {
    els.connection.textContent = online ? "Tilkoblet" : "Offline";
    els.connection.classList.toggle("is-offline", !online);
  }

  function showNotice(message = "", type = "info", timeout = 0) {
    els.notice.textContent = message;
    els.notice.className = `snow-notice${message ? ` is-${type}` : " hidden"}`;
    if (timeout && message) setTimeout(() => { if (els.notice.textContent === message) showNotice(""); }, timeout);
  }

  function readJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch (_) { return fallback; }
  }
  function writeJson(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {} }
  function isNetworkError(error) { return Boolean(error && (error.network || error.name === "TypeError")); }

  async function api(path, options = {}) {
    let response;
    try {
      response = await fetch(`${API}${path}`, { ...options, headers: { "Content-Type": "application/json", "x-admin-key": adminKey(), ...(options.headers || {}) } });
    } catch (error) {
      error.network = true;
      throw error;
    }
    const data = await response.json().catch(() => null);
    if (response.status === 401 || response.status === 403) {
      localStorage.removeItem(ADMIN_KEY);
      location.href = "login.html";
      throw new Error("Logg inn på nytt");
    }
    if (!response.ok) throw Object.assign(new Error(data?.error || `API-feil ${response.status}`), { status: response.status, data });
    return data;
  }

  function openModal(title, html, eyebrow = "Brøyting") {
    els.modalTitle.textContent = title;
    els.modalEyebrow.textContent = eyebrow;
    els.modalBody.innerHTML = html;
    els.modal.classList.remove("hidden");
    document.body.classList.add("modal-open");
  }
  function closeModal() {
    els.modal.classList.add("hidden");
    els.modalBody.innerHTML = "";
    document.body.classList.remove("modal-open");
  }

  function today() {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${map.year}-${map.month}-${map.day}`;
  }
  function isReviewRound(round) {
    return Boolean(round && /^\d{4}-\d{2}-\d{2}$/.test(reviewDate || "") && round.roundDate === reviewDate && round.roundDate !== today());
  }
  function isOtherRound(round) {
    return Boolean(round && round.roundDate !== today() && !isReviewRound(round));
  }
  function formatDuration(seconds) {
    const value = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(value / 3600);
    const minutes = Math.floor((value % 3600) / 60);
    const secs = value % 60;
    return hours ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}` : `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  function formatMinutes(value) {
    const minutes = Math.max(0, Math.round(Number(value) || 0));
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    return minutes % 60 ? `${hours} t ${minutes % 60} min` : `${hours} t`;
  }
  function formatMoney(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "–";
    return `${new Intl.NumberFormat("nb-NO", { minimumFractionDigits: Number.isInteger(number) ? 0 : 2, maximumFractionDigits: 2 }).format(number)} kr`;
  }
  function sourceLabel(value) { return ({ website: "Nett", phone: "Telefon", sms: "SMS", manual: "Manuell", recurring: "Fast kunde" })[value] || "Manuell"; }
  function priorityLabel(value) { return ({ urgent: "HASTER", high: "Høy", normal: "Normal", low: "Lav" })[value] || "Normal"; }
  function navigationUrl(address) {
    const target = encodeURIComponent(address || "");
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ? `https://maps.apple.com/?daddr=${target}` : `https://www.google.com/maps/dir/?api=1&destination=${target}`;
  }

  function elapsed(job) { return Math.max(0, Math.floor((Date.now() - new Date(job?.startedAt || Date.now()).getTime()) / 1000)); }
  function updateClock() {
    const node = $("#snowLiveTimer");
    if (node && state.data?.activeJob) node.textContent = formatDuration(elapsed(state.data.activeJob));
  }
  function restartClock() { clearInterval(state.timer); updateClock(); state.timer = setInterval(updateClock, 1000); }

  function badges(job) {
    const time = job.scheduledTime ? `<span class="snow-source-badge">Kl. ${esc(job.scheduledTime)}</span>` : "";
    return `${time}<span class="snow-source-badge">${esc(sourceLabel(job.sourceType))}</span><span class="snow-priority-badge ${esc(job.priority)}">${esc(priorityLabel(job.priority))}</span>`;
  }
  function activeMarkup(job) {
    if (!job) return "";
    return `<div class="snow-focus-kicker"><span>PÅGÅR NÅ</span><span>${badges(job)}</span></div><h2>${esc(job.customerSnapshot?.name || "Kunde")}</h2><p class="snow-address">${esc(job.customerSnapshot?.address || "Adresse mangler")}</p>${job.note ? `<div class="snow-note">${esc(job.note)}</div>` : ""}<div id="snowLiveTimer" class="snow-timer">${formatDuration(elapsed(job))}</div><div class="snow-focus-actions"><a class="snow-secondary" href="${navigationUrl(job.customerSnapshot?.address)}" target="_blank" rel="noopener">NAVIGASJON</a><button class="snow-primary snow-xl" type="button" data-finish-job="${esc(job._id)}">FERDIG</button></div>`;
  }
  function nextMarkup(job) {
    if (!job) return '<div class="snow-focus-kicker"><span>NESTE</span></div><h2>Ingen i denne runda</h2><p class="snow-address">Bestillingar for andre datoar blir viste under «Nye brøytebestillingar».</p>';
    const travel = job.estimatedTravelMinutes != null ? ` · ca. ${job.estimatedTravelMinutes} min kjøring` : "";
    return `<div class="snow-focus-kicker"><span>NESTE</span><span>${badges(job)}</span></div><h2>${esc(job.customerSnapshot?.name || "Kunde")}</h2><p class="snow-address">${esc(job.customerSnapshot?.address || "Adresse mangler")}${esc(travel)}</p>${job.note ? `<div class="snow-note">${esc(job.note)}</div>` : ""}<div class="snow-focus-actions"><a class="snow-secondary" href="${navigationUrl(job.customerSnapshot?.address)}" target="_blank" rel="noopener">NAVIGER</a><button class="snow-primary snow-xl" type="button" data-start-job="${esc(job._id)}">START BRØYTING</button><button class="snow-secondary" type="button" data-driveway-job="${esc(job._id)}">${job.driveway?.revision ? "Endre innkøyring" : "Kontroller innkøyringa"}</button></div>`;
  }
  function queueMarkup(job, index) {
    const travel = job.estimatedTravelMinutes != null ? ` · ca. ${job.estimatedTravelMinutes} min kjøring` : "";
    return `<button class="snow-queue-item snow-queue-open" type="button" data-manage-job="${esc(job._id)}">
      <span class="snow-queue-number">${index + 2}</span>
      <span class="snow-queue-main">
        <strong>${esc(job.customerSnapshot?.name || "Kunde")}</strong>
        <span class="snow-queue-address">${esc(job.customerSnapshot?.address || "Adresse mangler")}${esc(travel)}</span>
        <span class="snow-queue-meta">${badges(job)}${job.note ? `<span class="snow-muted">${esc(job.note)}</span>` : ""}</span>
      </span>
      <span class="snow-queue-manage">Endre ›</span>
    </button>`;
  }

  function openDrivewayForm(id) {
    const job = (state.data?.queue || []).find(item => String(item._id) === String(id));
    if (!job) return;
    const address = String(job.customerSnapshot?.address || "");
    const pin = job.driveway || {};
    openModal("Kontroller innkøyringa", `
      <form id="snowDrivewayForm">
        <p><strong>${esc(job.customerSnapshot?.name || "Kunde")} · ${esc(address || "Adresse manglar")}</strong></p>
        <p>Sjekk husnummeret og at kjenneteiknet skil innkøyringa frå naboen.</p>
        <label class="snow-field">Kjenneteikn<input name="cue" required minlength="5" maxlength="240" value="${esc(pin.cue || "")}" placeholder="Til høgre for raud garasje"></label>
        <details><summary>Fest kartnål (valfritt)</summary><label class="snow-field">Breiddegrad<input name="lat" inputmode="decimal" value="${esc(pin.lat ?? "")}"></label><label class="snow-field">Lengdegrad<input name="lng" inputmode="decimal" value="${esc(pin.lng ?? "")}"></label></details>
        <p class="snow-error" role="alert"></p>
        <button class="snow-primary" type="submit">Lagre kontrollert innkøyring</button>
      </form>`, "Sjåfør");
    const form = $("#snowDrivewayForm");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      if (button.disabled) return;
      const input = new FormData(form);
      const asCoordinate = name => String(input.get(name) || "").trim() === "" ? null : Number(String(input.get(name)).trim().replace(",", "."));
      const lat = asCoordinate("lat"), lng = asCoordinate("lng");
      if ((lat === null) !== (lng === null) || Number.isNaN(lat) || Number.isNaN(lng)) {
        form.querySelector("[role=alert]").textContent = "Oppgi begge koordinatane, eller la begge stå tomme."; return;
      }
      button.disabled = true;
      try {
        await api(`/admin/snow/jobs/${encodeURIComponent(id)}/driveway`, {
          method:"POST", body: JSON.stringify({ address, cue: String(input.get("cue")).trim(), lat, lng })
        });
        closeModal(); await refresh({ quiet: true }); showNotice("Innkøyringa er kontrollert for sjåføren.", "success");
      } catch (error) { form.querySelector("[role=alert]").textContent = error.message; }
      finally { button.disabled = false; }
    });
  }
  async function openDriverEvidence(id) {
    try {
      const evidence = await api(`/admin/snow/jobs/${encodeURIComponent(id)}/driver-evidence`);
      const photo = typeof evidence.photo === "string" && /^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(evidence.photo) ? evidence.photo : "";
      openModal("Frå sjåføren", `${evidence.note ? `<p>${esc(evidence.note)}</p>` : ""}
        ${photo ? `<img style="max-width:100%;height:auto" alt="Oppdragsbilete frå sjåføren" src="data:image/jpeg;base64,${photo}">` : ""}
        ${!evidence.note && !photo ? "<p>Ingen dokumentasjon lagra.</p>" : ""}`, "Brøyteoppdrag");
    } catch (error) { showNotice(error.message, "error"); }
  }

  function openQueueJobMenu(id) {
    const queue = state.data?.queue || [];
    const job = queue.find((item) => String(item._id) === String(id));
    if (!job) return;
    const index = queue.findIndex((item) => String(item._id) === String(id));
    openModal("Kunde i kø", `
      <div class="snow-manage-job">
        <div class="snow-manage-customer">
          <strong>${esc(job.customerSnapshot?.name || "Kunde")}</strong>
          <span>${esc(job.customerSnapshot?.address || "Adresse mangler")}</span>
          ${job.note ? `<p>${esc(job.note)}</p>` : ""}
        </div>
        <div class="snow-manage-actions">
          <button class="snow-secondary" type="button" data-driveway-job="${esc(job._id)}">${job.driveway?.revision ? "Endre kontrollert innkøyring" : "Kontroller innkøyringa for sjåføren"}</button>
          <button class="snow-secondary" type="button" data-queue-action="up" data-job-id="${esc(job._id)}" ${index <= 0 ? "disabled" : ""}>Flytt én plass opp</button>
          <button class="snow-secondary" type="button" data-queue-action="down" data-job-id="${esc(job._id)}" ${index >= queue.length - 1 ? "disabled" : ""}>Flytt én plass ned</button>
          <button class="snow-secondary" type="button" data-queue-action="priority" data-job-id="${esc(job._id)}">${job.priority === "urgent" ? "Fjern HASTER" : "Merk HASTER"}</button>
          <button class="snow-secondary" type="button" data-queue-action="defer" data-job-id="${esc(job._id)}">Utsett til senere</button>
        </div>
      </div>
    `, "Kø");
  }

  function formatDate(value) {
    const parts = String(value || "").split("-");
    return parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : String(value || "");
  }

  function renderAcceptedEnquiries(data) {
    const items = Array.isArray(data?.unassignedEnquiries?.approved) ? data.unassignedEnquiries.approved : [];
    const total = Number(data?.unassignedEnquiries?.approvedTotal || 0);
    els.approved.classList.toggle("hidden", total === 0);
    if (!total) return;
    els.approvedCount.textContent = String(total);
    els.approvedList.innerHTML = items.map((entry) => {
      const id = encodeURIComponent(String(entry._id || ""));
      return `<article class="snow-inbox-item snow-accepted-item">
        <div>
          <strong>${esc(entry.customerName || "Kunde")}</strong>
          <span>${esc(entry.customerAddress || "Adresse manglar")}</span>
          <span>${entry.snowConfirmedTime ? `Stadfesta ${esc(formatDate(entry.snowRequestedDate))} kl. ${esc(entry.snowConfirmedTime)} · blir lagt i kø når runda blir starta` : `Ønskt ${esc(formatDate(entry.snowRequestedDate))} kl. ${esc(entry.snowRequestedTime || "–")} · manglar stadfesta tid`}</span>
          ${entry.snowDecisionEmailStatus !== "sent" ? '<strong>VIKTIG: Kundesvar ikkje stadfesta sendt. Kontroller e-poststatus.</strong>' : ""}
          <a class="snow-secondary snow-request-action" href="foresporsler.html?open=${id}">Sjå førespurnaden</a>
        </div>
      </article>`;
    }).join("");
  }

  function renderEnquiries(data) {
    const total = Number(data?.unassignedEnquiries?.total || 0);
    const items = Array.isArray(data?.unassignedEnquiries?.items) ? data.unassignedEnquiries.items : [];
    const loadError = data?.unassignedEnquiries?.loadError;
    els.requests.classList.toggle("hidden", !total && !loadError);
    if (loadError) {
      els.requestCount.textContent = "!";
      els.requestList.textContent = "Klarte ikkje hente førespurnadene. Trykk Oppdater, eller sjekk Forespurnader i admin. Vanlege brøytebestillingar er framleis tilgjengelege.";
      els.requestMore.classList.add("hidden");
      return;
    }
    if (!total) return;
    els.requestCount.textContent = String(total);
    els.requestList.innerHTML = items.map((entry) => {
      const phone = String(entry.customerPhone || "").replace(/[^+0-9]/g, "");
      const id = encodeURIComponent(String(entry._id || ""));
      return `<article class="snow-inbox-item snow-request-item">
        <div>
          <strong>${esc(entry.customerName || "Kunde")}</strong>
          <span>NY FØRESPURNAD – ${esc(formatDate(entry.snowRequestedDate))} · ønskt kl. ${esc(entry.snowRequestedTime || "–")}</span>
          <span>${esc(entry.customerAddress || "Adresse manglar")}</span>
          ${entry.intakeSummary ? `<span class="snow-inbox-note">${esc(entry.intakeSummary)}</span>` : ""}
          ${phone ? `<a href="tel:${esc(phone)}">Ring kunden: ${esc(entry.customerPhone)}</a>` : ""}
          ${entry.customerEmail ? `<span>E-post: ${esc(entry.customerEmail)}</span>` : ""}
          ${entry.snowReceiptEmailStatus === "failed" ? "<strong>VIKTIG: Mottaksmelding til kunden feila.</strong>" : ""}
          <a class="snow-secondary snow-request-action" href="foresporsler.html?open=${id}">Behandle førespurnad</a>
        </div>
      </article>`;
    }).join("");
    els.requestMore.classList.toggle("hidden", total <= items.length);
    if (total > items.length) els.requestMore.textContent = `Viser ${items.length} av ${total}. Resten finn du under Forespurnader.`;
  }

  function renderInbox(data) {
    const total = Number(data?.unassignedBookings?.total || 0);
    const items = Array.isArray(data?.unassignedBookings?.items) ? data.unassignedBookings.items : [];
    els.inbox.classList.toggle("hidden", total === 0);
    if (!total) { els.prepareRound.classList.add("hidden"); els.prepareRound.dataset.date = ""; return; }

    els.inboxCount.textContent = String(total);
    els.inboxHint.textContent = "Desse bestillingane er lagra, men ligg ikkje i ei brøyterunde enno. Dei blir ikkje borte sjølv om den aktive runda har ein annan dato.";
    els.inboxList.innerHTML = items.map((booking) => {
      const safePhone = String(booking.customerPhone || "").replace(/[^+0-9]/g, "");
      return `<article class="snow-inbox-item">
        <div>
          <strong>${esc(booking.customerName || "Kunde")}</strong>
          <span>${esc(booking.customerAddress || "Adresse manglar")}</span>
          ${booking.comment ? `<span class="snow-inbox-note">${esc(booking.comment)}</span>` : ""}
          ${safePhone ? `<a href="tel:${esc(safePhone)}">Ring kunden: ${esc(booking.customerPhone)}</a>` : ""}
        </div>
        <time datetime="${esc(booking.date)}">Bestilt ${esc(formatDate(booking.date))} kl. ${esc(booking.time || "–")}</time>
      </article>`;
    }).join("");
    els.inboxMore.classList.toggle("hidden", total <= items.length);
    els.inboxMore.textContent = total > items.length ? `Viser ${items.length} av ${total}. Alle er lagra i systemet.` : "";

    const dates = items.map((booking) => booking.date).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today()).sort();
    const target = dates[0] || "";
    const round = data.round;
    const hasWork = Boolean(data.activeJob) || Number(data.summary?.queued || 0) > 0 || Number(data.summary?.deferred || 0) > 0;
    const canPrepare = Boolean(target) && !hasWork && (!round || round.roundDate <= target);
    els.prepareRound.classList.toggle("hidden", !canPrepare);
    els.prepareRound.dataset.date = canPrepare ? target : "";
    els.prepareRound.textContent = canPrepare ? `KLARGJER BRØYTERUNDE FOR ${formatDate(target)}` : "GJER KLAR BRØYTERUNDE";

    if (!target) els.prepareHelp.textContent = "Bestillingane gjeld tidlegare datoar. Kontroller dei før du opprettar ei ny runde.";
    else if (hasWork) els.prepareHelp.textContent = "Ei anna brøyterunde har uferdige kundar. Desse nye bestillingane blir ståande synlege til runda er avslutta.";
    else if (round?.roundDate > target) els.prepareHelp.textContent = "Ei aktiv runde har ein seinare dato. Kontroller datoane før du byter runde.";
    else if (round && round.roundDate !== target) els.prepareHelp.textContent = `Runda frå ${formatDate(round.roundDate)} blir avslutta, men alle ferdige oppdrag og fakturagrunnlag blir bevarte.`;
    else els.prepareHelp.textContent = "Bestillingane blir lagde i køen for vald dato. Ingen faktura blir sendt.";
  }

  function render(data, { fromServer = true } = {}) {
    if (!data) return;
    const previousIds = state.knownIds;
    const newWebsite = fromServer && state.data?.round ? (data.queue || []).filter((job) => job.sourceType === "website" && !previousIds.has(String(job._id))) : [];
    state.data = data;
    writeJson(CACHE_KEY, data);
    renderAcceptedEnquiries(data);
    renderEnquiries(data);
    renderInbox(data);
    state.knownIds = new Set([...(data.queue || []), ...(data.deferred || []), ...(data.done || []), ...(data.activeJob ? [data.activeJob] : [])].map((job) => String(job._id)));
    const otherRound = isOtherRound(data.round);
    const reviewRound = isReviewRound(data.round);
    $("#snowPageTitle").textContent = reviewRound ? "Avklar brøyterunde" : "Dagens brøyting";
    els.reviewNotice.classList.toggle("hidden", !reviewRound);
    if (reviewRound) els.reviewDate.textContent = formatDate(data.round.roundDate);
    if (newWebsite.length && !otherRound && !reviewRound) showNotice(`${newWebsite.length} ny ${newWebsite.length === 1 ? "nettbestilling" : "nettbestillinger"} lagt i køen.`, "success", 7000);

    const hasRound = Boolean(data.round);
    els.noRound.classList.toggle("hidden", hasRound);
    els.activeRound.classList.toggle("hidden", !hasRound || otherRound);
    els.otherRound.classList.toggle("hidden", !otherRound);
    if (otherRound) {
      clearInterval(state.timer);
      closeModal();
      els.subline.textContent = "Ingen brøyterunde for i dag";
      const date = data.round.roundDate;
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date || "");
      els.otherRoundDate.textContent = validDate ? formatDate(date) : "ukjend dato";
      els.reviewLink.classList.toggle("hidden", !validDate);
      if (validDate) {
        els.reviewLink.href = `broyting.html?runde=${encodeURIComponent(date)}`;
        els.reviewLink.textContent = date < today() ? "Avklar gammal runde" : "Sjå komande runde";
      }
      els.activeJob.innerHTML = "";
      els.nextJob.innerHTML = "";
      els.queue.innerHTML = "";
      els.deferred.innerHTML = "";
      els.done.innerHTML = "";
      return;
    }
    if (!hasRound) { clearInterval(state.timer); els.subline.textContent = "Ingen brøyterunde for i dag"; return; }

    els.subline.textContent = `${reviewRound ? "Anna brøyterunde" : "Brøyterunde"} · ${formatDate(data.round.roundDate)}`;
    els.activeJob.classList.toggle("hidden", !data.activeJob);
    els.activeJob.innerHTML = activeMarkup(data.activeJob);
    els.nextJob.innerHTML = data.activeJob ? `<div class="snow-focus-kicker"><span>NESTE ETTER DENNE</span></div>${data.nextJob ? `<h2>${esc(data.nextJob.customerSnapshot?.name || "Kunde")}</h2><p class="snow-address">${esc(data.nextJob.customerSnapshot?.address || "")}</p>` : "<h2>Køen er tom</h2>"}` : nextMarkup(data.nextJob);

    const nextId = data.nextJob?._id ? String(data.nextJob._id) : "";
    const laterQueue = (data.queue || []).filter((job) => String(job._id) !== nextId);
    els.queueSection.classList.toggle("hidden", laterQueue.length === 0);
    els.queue.innerHTML = laterQueue.map(queueMarkup).join("");
    els.deferredSection.classList.toggle("hidden", !(data.deferred || []).length);
    els.deferred.innerHTML = (data.deferred || []).map((job) => `<article class="snow-queue-item"><span class="snow-queue-number">–</span><div class="snow-queue-main"><strong>${esc(job.customerSnapshot?.name || "Kunde")}</strong><p>${esc(job.customerSnapshot?.address || "")}</p>${job.driverDeferredReason ? `<p>${esc(job.driverDeferredReason)}</p>` : ""}</div><div class="snow-queue-actions"><button class="snow-mini" type="button" data-restore-job="${esc(job._id)}">↩</button></div></article>`).join("");
    els.done.innerHTML = (data.done || []).length ? data.done.map((job) => `<div class="snow-done-item">
      <div><strong>${esc(job.customerSnapshot?.name || "Kunde")}</strong><span>${job.finishedAt ? new Intl.DateTimeFormat("no-NO", { timeZone: "Europe/Oslo", hour: "2-digit", minute: "2-digit" }).format(new Date(job.finishedAt)) : "Ferdig"}</span></div>
      ${job.driverWorkNote || job.driverHasPhoto ? `<button class="snow-secondary" type="button" data-driver-evidence="${esc(job._id)}">Notat / bilete</button>` : ""}
      ${job.workOrderId ? `<button class="snow-done-billing" type="button" data-billing-job="${esc(job._id)}">Pris / faktura</button>` : ""}
    </div>`).join("") : '<p class="snow-muted">Ingen ferdige ennå.</p>';
    els.sumQueued.textContent = data.summary?.queued ?? 0;
    els.sumDone.textContent = data.summary?.done ?? 0;
    els.sumRemaining.textContent = formatMinutes(data.summary?.estimatedMinutesRemaining || 0);
    els.queueCount.textContent = laterQueue.length;
    restartClock();
  }

  async function refresh({ quiet = false, includeLocation = false } = {}) {
    let suffix = "";
    if (includeLocation && state.location) suffix = `?lat=${encodeURIComponent(state.location.lat)}&lng=${encodeURIComponent(state.location.lng)}&accuracy=${encodeURIComponent(state.location.accuracy || "")}`;
    try {
      const data = await api(`/admin/snow/state${suffix}`, { cache: "no-store" });
      setConnection(true);
      render(data);
      if (!quiet) showNotice("");
    } catch (error) {
      if (isNetworkError(error)) {
        setConnection(false);
        const cached = readJson(CACHE_KEY, null);
        if (cached) render(cached, { fromServer: false });
        if (!quiet) showNotice("Offline – siste lagrede kø vises. Start/Ferdig synkroniseres når nettet er tilbake.", "warning");
      } else if (!quiet) showNotice(error.message, "error");
    }
  }

  async function getLocation() {
    if (!navigator.geolocation) return null;
    return new Promise((resolve) => navigator.geolocation.getCurrentPosition((position) => {
      state.location = { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy };
      resolve(state.location);
    }, () => resolve(null), { enableHighAccuracy: true, timeout: 7000, maximumAge: 120000 }));
  }

  function optimisticStart(id, startedAt) {
    const data = structuredClone(state.data || readJson(CACHE_KEY, {}));
    const job = (data.queue || []).find((item) => String(item._id) === String(id));
    if (!job) return;
    data.queue = data.queue.filter((item) => String(item._id) !== String(id));
    job.status = "active"; job.startedAt = startedAt; data.activeJob = job; data.nextJob = data.queue[0] || null;
    if (data.summary) data.summary.queued = Math.max(0, Number(data.summary.queued || 0) - 1);
    render(data, { fromServer: false });
  }
  function optimisticFinish(id, finishedAt) {
    const data = structuredClone(state.data || readJson(CACHE_KEY, {}));
    if (!data.activeJob || String(data.activeJob._id) !== String(id)) return;
    const job = data.activeJob; job.status = "done"; job.finishedAt = finishedAt;
    data.done = [job, ...(data.done || [])]; data.activeJob = null; data.nextJob = (data.queue || [])[0] || null;
    if (data.summary) data.summary.done = Number(data.summary.done || 0) + 1;
    render(data, { fromServer: false });
  }

  function queueOffline(path, body, optimistic) {
    const items = readJson(PENDING_KEY, []);
    if (!items.some((item) => item.body?.operationId === body.operationId)) items.push({ path, method: "POST", body, createdAt: new Date().toISOString() });
    writeJson(PENDING_KEY, items);
    optimistic();
    setConnection(false);
    showNotice("Lagret offline. Synkroniseres automatisk når nettet er tilbake.", "warning");
  }

  async function criticalMutation(path, body, optimistic) {
    try {
      const data = await api(path, { method: "POST", body: JSON.stringify(body) });
      render(data);
      return { data, offline: false };
    } catch (error) {
      if (isNetworkError(error)) {
        queueOffline(path, body, optimistic);
        return { data: null, offline: true };
      }
      showNotice(error.message, "error");
      return { data: null, offline: false, error };
    }
  }

  async function flushPending() {
    if (state.flushing || !navigator.onLine) return;
    state.flushing = true;
    const items = readJson(PENDING_KEY, []);
    const remaining = [];
    let blocked = null;
    try {
      // Start and finish are ordered operations. If one cannot be confirmed,
      // do not execute later operations or discard the customer's work record.
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        try {
          await api(item.path, { method: item.method, body: JSON.stringify(item.body) });
        } catch (error) {
          remaining.push(...items.slice(index));
          blocked = error;
          break;
        }
      }
      writeJson(PENDING_KEY, remaining);
      await refresh({ quiet: true });
      if (blocked && !isNetworkError(blocked)) {
        showNotice(`VIKTIG: ${remaining.length} offline-registrering(er) er ikkje synkroniserte. Ingenting er sletta. Feil: ${blocked.message}. Kontroller før du held fram.`, "error");
      } else if (blocked) {
        showNotice(`${remaining.length} registrering(er) ventar framleis på nett. Dei ligg lagra på denne eininga.`, "warning");
      } else if (items.length) {
        showNotice("Alle offline-registreringane er stadfesta av serveren.", "success", 5000);
      }
    } finally { state.flushing = false; }
  }

  async function startJob(id) {
    const clientStartedAt = new Date().toISOString();
    const body = { clientStartedAt, operationId: uuid("snow-start") };
    const result = await criticalMutation(`/admin/snow/jobs/${encodeURIComponent(id)}/start`, body, () => optimisticStart(id, clientStartedAt));
    if (result?.error) await refresh({ quiet: true });
  }
  function showMissingSnowFee(job, draftInvoiceId = "") {
    openModal("Oppmøtegebyr manglar", `
      <div class="snow-billing-summary">
        <p class="snow-billing-warning"><strong>Feil pris:</strong> Dette eldre brøyteoppdraget er rekna etter feil sats. Riktig standardpris er 350 kr i oppmøte + 650 kr/time for faktisk arbeidstid. ${draftInvoiceId ? "Det eksisterande fakturautkastet blir retta utan å bli utstedt." : "Korrigeringa endrar ikkje timeregistreringa."}</p>
        <button class="snow-primary snow-xl" type="button" data-apply-snow-fee="${esc(job._id)}">KORRIGER TIL 350 KR + 650 KR/TIME</button>
        ${draftInvoiceId ? `<a class="snow-secondary" href="faktura-detalj.html?id=${encodeURIComponent(draftInvoiceId)}&from=snow">Vis fakturautkast</a>` : ""}
        <button class="snow-secondary" type="button" data-close-snow-billing>Seinare</button>
      </div>
    `, "Prisretting");
  }

  async function openBillingSummary(job) {
    const workOrderId = job?.workOrderId;
    if (!workOrderId) {
      showNotice("Oppdraget mangler fakturakobling.", "error", 4500);
      return;
    }

    openModal("Pris etter brøyting", '<div class="snow-billing-loading">Regner ut endelig pris…</div>', "Ferdig");
    try {
      const preview = await api(`/invoices/work-order/${encodeURIComponent(workOrderId)}`);
      if ((job.pricingMode === "hourly" && !(Number(job.fixedPrice) > 0) || (job.pricingMode === "hybrid" && Number(job.hourlyRate) === 850 && job.sourceType !== "recurring"))) {
        showMissingSnowFee(job);
        return;
      }
      const total = Number(preview.totals?.amount);
      const beforeRounding = Number(preview.totals?.amountBeforeRounding);
      const customer = preview.customer?.name || job.customerSnapshot?.name || "Kunde";
      const lineSummary = (preview.lines || []).slice(0, 4).map((line) =>
        `<div class="snow-billing-line"><span>${esc(line.item || "Arbeid")}</span><strong>${formatMoney(line.amount)}</strong></div>`
      ).join("");
      const rounding = Number(preview.totals?.roundingAdjustment || 0);

      openModal("Ferdig hos " + customer, `
        <div class="snow-billing-summary">
          <p class="snow-billing-label">KUNDEN SKAL BETALE</p>
          <div class="snow-billing-total">${formatMoney(total)}</div>
          ${Number.isFinite(beforeRounding) && Math.abs(rounding) >= 0.01 ? `<p class="snow-billing-rounding">Før øreavrunding: ${formatMoney(beforeRounding)} · avrunding ${formatMoney(rounding)}</p>` : ""}
          <div class="snow-billing-lines">${lineSummary || '<p class="snow-muted">Fakturagrunnlaget er klart.</p>'}</div>
          <p class="snow-billing-help">Hvis kunden vil betale med en gang, er dette beløpet du oppgir. Betalingen registreres etter at fakturaen er opprettet og levert.</p>
          <div class="snow-billing-actions">
            <a class="snow-primary snow-xl" href="faktura-ny.html?workOrderId=${encodeURIComponent(workOrderId)}&from=snow">OPPRETT FAKTURA</a>
            <button class="snow-secondary" type="button" data-close-snow-billing>Fakturer senere</button>
          </div>
        </div>
      `, "Ferdig");
    } catch (error) {
      const invoiceId = error.data?.invoiceId;
      if (invoiceId) {
        if ((job.pricingMode === "hourly" && !(Number(job.fixedPrice) > 0) || (job.pricingMode === "hybrid" && Number(job.hourlyRate) === 850 && job.sourceType !== "recurring"))) {
          try {
            const invoiceData = await api(`/invoices/${encodeURIComponent(invoiceId)}`);
            if (invoiceData.invoice?.status === "draft" && !invoiceData.invoice?.invoiceNumber) {
              showMissingSnowFee(job, invoiceId);
              return;
            }
          } catch (_) { /* If draft read fails, keep the normal invoice link. */ }
        }
        openModal("Faktura finnes", `
          <div class="snow-billing-summary">
            <p>Denne brøytingen er allerede koblet til en faktura.</p>
            <a class="snow-primary snow-xl" href="faktura-detalj.html?id=${encodeURIComponent(invoiceId)}&from=snow">ÅPNE FAKTURA</a>
            <button class="snow-secondary" type="button" data-close-snow-billing>Lukk</button>
          </div>
        `, "Ferdig");
        return;
      }
      openModal("Kunne ikke hente pris", `<div class="snow-billing-summary"><p class="snow-error">${esc(error.message)}</p><a class="snow-secondary" href="oppdrag.html?from=field">Åpne oppdrag</a></div>`, "Ferdig");
    }
  }

  async function finishJob(id) {
    const activeJob = state.data?.activeJob && String(state.data.activeJob._id) === String(id)
      ? structuredClone(state.data.activeJob)
      : null;
    const clientFinishedAt = new Date().toISOString();
    const body = { clientFinishedAt, operationId: uuid("snow-finish") };
    const result = await criticalMutation(`/admin/snow/jobs/${encodeURIComponent(id)}/finish`, body, () => optimisticFinish(id, clientFinishedAt));
    if (result?.offline) {
      showNotice("Ferdig lagret offline. Pris og faktura blir tilgjengelig når registreringen er synkronisert.", "warning", 6500);
      return;
    }
    if (!result?.data) {
      if (result?.error) await refresh({ quiet: true });
      return;
    }
    const finishedJob = (result.data.done || []).find((job) => String(job._id) === String(id)) || activeJob;
    if (finishedJob?.workOrderId) await openBillingSummary(finishedJob);
  }

  async function reorder(queue) {
    try { render(await api(`/admin/snow/rounds/${encodeURIComponent(state.data.round._id)}/reorder`, { method: "POST", body: JSON.stringify({ jobIds: queue.map((job) => job._id) }) })); }
    catch (error) { showNotice(error.message, "error"); await refresh({ quiet: true }); }
  }
  async function moveJob(id, delta) {
    const queue = [...(state.data?.queue || [])];
    const index = queue.findIndex((job) => String(job._id) === String(id));
    const target = index + delta;
    if (index < 0 || target < 0 || target >= queue.length) return;
    [queue[index], queue[target]] = [queue[target], queue[index]];
    await reorder(queue);
  }
  async function patchJob(id, payload) {
    try { await api(`/admin/snow/jobs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) }); await refresh({ quiet: true }); }
    catch (error) { showNotice(error.message, "error"); }
  }

  function customerSearchMarkup() {
    return '<div class="snow-field wide"><label>Søk eksisterende kunde</label><input id="snowCustomerSearch" type="search" placeholder="Navn, telefon eller adresse" autocomplete="off"><div id="snowCustomerResults" class="snow-search-results"></div></div><input name="customerId" type="hidden">';
  }

  function bindCustomerSearch(form) {
    const input = $("#snowCustomerSearch", form);
    const results = $("#snowCustomerResults", form);
    input.addEventListener("input", () => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(async () => {
        const query = input.value.trim();
        if (query.length < 2) { results.innerHTML = ""; return; }
        try {
          const data = await api(`/admin/customers?q=${encodeURIComponent(query)}&limit=15`);
          results.innerHTML = (data.customers || []).map((customer) => `<button type="button" class="snow-customer-result" data-customer-id="${esc(customer._id)}" data-name="${esc(customer.name)}" data-phone="${esc(customer.phone || "")}" data-address="${esc(customer.address || "")}"><strong>${esc(customer.name)}</strong><span>${esc([customer.phone, customer.address].filter(Boolean).join(" · "))}</span></button>`).join("") || '<p class="snow-muted">Ingen eksisterende funnet.</p>';
          $$('[data-customer-id]', results).forEach((button) => button.addEventListener("click", () => {
            form.elements.customerId.value = button.dataset.customerId;
            input.value = button.dataset.name;
            results.innerHTML = "";
            if (form.elements.name) form.elements.name.value = button.dataset.name;
            if (form.elements.phone) form.elements.phone.value = button.dataset.phone;
            if (form.elements.address) form.elements.address.value = button.dataset.address;
          }));
        } catch (error) { results.innerHTML = `<p class="snow-error">${esc(error.message)}</p>`; }
      }, 220);
    });
  }

  function openQuickAdd() {
    const round = state.data?.round;
    if (!round) return;
    openModal("Ny brøyting", `<form id="quickSnowForm" class="snow-modal-grid">${customerSearchMarkup()}<label class="snow-field">Kilde<select name="sourceType"><option value="phone">Telefon</option><option value="sms">SMS</option><option value="manual">Manuell</option></select></label><label class="snow-field">Prioritet<select name="priority"><option value="normal">Normal</option><option value="high">Høy</option><option value="urgent">HASTER</option><option value="low">Lav</option></select></label><label class="snow-field">Navn<input name="name" required maxlength="160"></label><label class="snow-field">Telefon<input name="phone" inputmode="tel" maxlength="40"></label><label class="snow-field wide">Adresse<input name="address" required maxlength="220"></label><label class="snow-field">Prismodell<select name="pricingMode"><option value="hybrid" ${round.defaultPricingMode !== "fixed" ? "selected" : ""}>350 kr oppmøte + timepris</option><option value="fixed" ${round.defaultPricingMode === "fixed" ? "selected" : ""}>Avtalt fastpris utan tillegg</option></select></label><label class="snow-field" data-hourly-wrap>Timepris<input name="hourlyRate" type="number" min="1" value="${esc(Number(round.defaultHourlyRate) === 850 ? 650 : (round.defaultHourlyRate || 650))}"></label><label class="snow-field ${round.defaultPricingMode === "fixed" ? "" : "hidden"}" data-fixed-wrap>Fastpris<input name="fixedPrice" type="number" min="1" value="${esc(round.defaultPricingMode === "fixed" ? (round.defaultFixedPrice ?? "") : "")}"></label><label class="snow-field">Estimert tid<input name="estimatedServiceMinutes" type="number" min="1" max="480" value="${esc(round.defaultServiceMinutes || 15)}"></label><label class="snow-field wide">Kommentar<textarea name="note" maxlength="2000" placeholder="F.eks. foran garasje, pass på bil…"></textarea></label><p id="quickSnowError" class="snow-error wide"></p><button class="snow-primary snow-xl wide" type="submit">LEGG I KØ</button></form>`);
    const form = $("#quickSnowForm", els.modalBody);
    bindCustomerSearch(form);
    const togglePrice = () => {
      const fixed = form.elements.pricingMode.value === "fixed";
      $("[data-fixed-wrap]", form).classList.toggle("hidden", !fixed);
      $("[data-hourly-wrap]", form).classList.toggle("hidden", fixed);
    };
    form.elements.pricingMode.addEventListener("change", togglePrice);
    togglePrice();
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const error = $("#quickSnowError", form);
      const button = $("button[type=submit]", form);
      error.textContent = ""; button.disabled = true;
      const payload = {
        roundId: round._id, customerId: form.elements.customerId.value || undefined,
        sourceType: form.elements.sourceType.value, priority: form.elements.priority.value,
        name: form.elements.name.value.trim(), phone: form.elements.phone.value.trim(), address: form.elements.address.value.trim(),
        pricingMode: form.elements.pricingMode.value, hourlyRate: Number(form.elements.hourlyRate.value || round.defaultHourlyRate),
        fixedPrice: form.elements.fixedPrice.value ? Number(form.elements.fixedPrice.value) : null,
        estimatedServiceMinutes: Number(form.elements.estimatedServiceMinutes.value), note: form.elements.note.value.trim(),
      };
      try { await api("/admin/snow/jobs", { method: "POST", body: JSON.stringify(payload) }); closeModal(); showNotice("Kunden er lagt i brøytekøen.", "success", 3500); await refresh({ quiet: true }); }
      catch (err) { error.textContent = err.message; }
      finally { button.disabled = false; }
    });
  }

  async function openAgreements() {
    openModal("Faste brøytekunder", '<div id="snowAgreementsBody"><p class="snow-muted">Henter faste kunder…</p></div>');
    const body = $("#snowAgreementsBody", els.modalBody);
    try {
      const data = await api("/admin/snow/agreements");
      body.innerHTML = `<button id="addAgreementBtn" class="snow-primary" type="button">+ NY FAST KUNDE</button><div style="margin-top:14px">${(data.agreements || []).length ? data.agreements.map((agreement) => `<div class="snow-agreement"><div><strong>${esc(agreement.customerSnapshot?.name || "Kunde")}</strong><p>${esc(agreement.customerSnapshot?.address || "")} · ${esc(priorityLabel(agreement.priority))}${agreement.preferredWindow ? ` · ${esc(agreement.preferredWindow)}` : ""}</p></div><div class="snow-agreement-actions"><span class="snow-priority-badge ${esc(agreement.priority)}">${agreement.active ? "Aktiv" : "Av"}</span><button type="button" class="snow-mini" data-toggle-agreement="${esc(agreement._id)}" data-active="${agreement.active ? "1" : "0"}">${agreement.active ? "Av" : "På"}</button></div></div>`).join("") : '<p class="snow-muted">Ingen faste brøytekunder ennå.</p>'}</div>`;
      $("#addAgreementBtn", body).addEventListener("click", openAgreementForm);
      $$('[data-toggle-agreement]', body).forEach((button) => button.addEventListener("click", async () => {
        button.disabled = true;
        try { await api(`/admin/snow/agreements/${encodeURIComponent(button.dataset.toggleAgreement)}`, { method: "PATCH", body: JSON.stringify({ active: button.dataset.active !== "1" }) }); await openAgreements(); }
        catch (error) { showNotice(error.message, "error"); button.disabled = false; }
      }));
    } catch (error) { body.innerHTML = `<p class="snow-error">${esc(error.message)}</p>`; }
  }

  function openAgreementForm() {
    openModal("Ny fast brøytekunde", `<form id="snowAgreementForm" class="snow-modal-grid">${customerSearchMarkup()}<label class="snow-field wide">Adresse<input name="address" required maxlength="220"></label><label class="snow-field">Prioritet<select name="priority"><option value="normal">Normal</option><option value="high">Høy</option><option value="urgent">HASTER</option><option value="low">Lav</option></select></label><label class="snow-field">Ønsket tidsrom<input name="preferredWindow" placeholder="F.eks. før 06:00"></label><label class="snow-field">Prismodell<select name="pricingMode"><option value="hybrid">350 kr oppmøte + timepris</option><option value="fixed">Avtalt fastpris utan tillegg</option></select></label><label class="snow-field">Timepris<input name="hourlyRate" type="number" min="1" value="650"></label><label class="snow-field hidden" data-agreement-fixed>Fastpris<input name="fixedPrice" type="number" min="1"></label><label class="snow-field">Estimert tid<input name="estimatedServiceMinutes" type="number" min="1" max="480" value="15"></label><label class="snow-check wide"><input name="autoQueue" type="checkbox" checked> Legg automatisk i nye brøyterunder</label><label class="snow-field wide">Notat<textarea name="notes" placeholder="Hva må huskes hos kunden?"></textarea></label><p id="agreementError" class="snow-error wide"></p><button class="snow-primary snow-xl wide" type="submit">LAGRE FAST KUNDE</button></form>`);
    const form = $("#snowAgreementForm", els.modalBody);
    bindCustomerSearch(form);
    form.elements.pricingMode.addEventListener("change", () => $("[data-agreement-fixed]", form).classList.toggle("hidden", form.elements.pricingMode.value !== "fixed"));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const error = $("#agreementError", form);
      if (!form.elements.customerId.value) { error.textContent = "Velg kunden fra søkeresultatet."; return; }
      const button = $("button[type=submit]", form); button.disabled = true; error.textContent = "";
      const payload = {
        customerId: form.elements.customerId.value, address: form.elements.address.value.trim(), priority: form.elements.priority.value,
        preferredWindow: form.elements.preferredWindow.value.trim(), pricingMode: form.elements.pricingMode.value,
        hourlyRate: Number(form.elements.hourlyRate.value), fixedPrice: form.elements.fixedPrice.value ? Number(form.elements.fixedPrice.value) : null,
        estimatedServiceMinutes: Number(form.elements.estimatedServiceMinutes.value), autoQueue: form.elements.autoQueue.checked, notes: form.elements.notes.value.trim(),
      };
      try { await api("/admin/snow/agreements", { method: "POST", body: JSON.stringify(payload) }); showNotice("Fast brøytekunde lagret.", "success", 3500); await openAgreements(); }
      catch (err) { error.textContent = err.message; button.disabled = false; }
    });
  }

  async function optimizeRoute() {
    const button = $("#optimizeBtn"); button.disabled = true; showNotice("Finner smart rekkefølge…", "info");
    try {
      const currentLocation = await getLocation();
      const data = await api(`/admin/snow/rounds/${encodeURIComponent(state.data.round._id)}/optimize`, { method: "POST", body: JSON.stringify({ location: currentLocation }) });
      render(data); showNotice("Køen er optimalisert etter prioritet og nærhet.", "success", 4500);
    } catch (error) { showNotice(error.message, "error"); }
    finally { button.disabled = false; }
  }

  const startForm = $("#startRoundForm");
  const startDate = startForm.elements.roundDate;
  const startDateLabel = $("#snowRoundDateDisplay");
  function showStartDate() {
    startDateLabel.textContent = startDate.value ? `Vald dato: ${formatDate(startDate.value)}` : "Vel ein dato.";
  }
  startDate.value = today();
  showStartDate();
  startDate.addEventListener?.("change", showStartDate);
  startForm.elements.defaultPricingMode.addEventListener("change", () => $("#roundFixedWrap").classList.toggle("hidden", startForm.elements.defaultPricingMode.value !== "fixed"));
  startForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const error = $("#startRoundError"); const button = $("button[type=submit]", startForm); error.textContent = ""; button.disabled = true;
    const payload = {
      roundDate: startForm.elements.roundDate.value,
      defaultServiceMinutes: Number(startForm.elements.defaultServiceMinutes.value),
      defaultPricingMode: startForm.elements.defaultPricingMode.value,
      defaultHourlyRate: Number(startForm.elements.defaultHourlyRate.value),
      defaultFixedPrice: startForm.elements.defaultFixedPrice.value ? Number(startForm.elements.defaultFixedPrice.value) : null,
      autoQueueAgreements: startForm.elements.autoQueueAgreements.checked,
    };
    try {
      render(await api("/admin/snow/rounds", { method: "POST", body: JSON.stringify(payload) }));
      await getLocation();
      if (state.location) await refresh({ quiet: true, includeLocation: true });
      showNotice("Brøyterunden er startet.", "success", 3500);
    } catch (err) { error.textContent = err.message; }
    finally { button.disabled = false; }
  });

  document.addEventListener("click", async (event) => {
    const start = event.target.closest("[data-start-job]");
    if (start) {
      if (isOtherRound(state.data?.round)) { render(state.data, { fromServer: false }); return; }
      const job = state.data?.nextJob;
      const name = job?.customerSnapshot?.name || "kunden";
      if (!confirm(`Ønsker du å starte en ny arbeidsøkt hos ${name}?`)) return;
      start.disabled = true;
      await startJob(start.dataset.startJob);
      return;
    }

    const finish = event.target.closest("[data-finish-job]");
    if (finish) { finish.disabled = true; await finishJob(finish.dataset.finishJob); return; }

    const applyFee = event.target.closest("[data-apply-snow-fee]");
    if (applyFee) {
      const id = applyFee.dataset.applySnowFee;
      const job = (state.data?.done || []).find((item) => String(item._id) === String(id));
      if (!job) return showNotice("Oppdraget blei ikkje funne. Oppdater sida.", "error");
      applyFee.disabled = true;
      try {
        const correction = await api(`/admin/snow/jobs/${encodeURIComponent(id)}/apply-callout-fee`, { method: "POST", body: "{}" });
        closeModal();
        await refresh({ quiet: true });
        if (correction.draftInvoiceId) {
          const refreshed = await api(`/invoices/${encodeURIComponent(correction.draftInvoiceId)}`);
          const draft = refreshed.invoice;
          openModal("Pris korrigert i fakturautkast", `
            <div class="snow-billing-summary">
              <p class="snow-billing-label">OPPMØTE 350 KR + 650 KR/TIME</p>
              <div class="snow-billing-total">${formatMoney(draft.amount)}</div>
              <p class="snow-billing-help">Eksisterande fakturautkast er oppdatert. Det er framleis eit utkast – ingenting er sendt til kunden.</p>
              <a class="snow-primary snow-xl" href="faktura-detalj.html?id=${encodeURIComponent(correction.draftInvoiceId)}&from=snow">OPNE KORRIGERT FAKTURAUTKAST</a>
              <button class="snow-secondary" type="button" data-close-snow-billing>Lukk</button>
            </div>
          `, "Prisretting");
        } else {
          const updatedJob = (state.data?.done || []).find((item) => String(item._id) === String(id)) || { ...job, pricingMode: "hybrid", fixedPrice: 350, hourlyRate: 650 };
          await openBillingSummary(updatedJob);
        }
      } catch (error) {
        showNotice(`Prisretting stoppa: ${error.message}. Ingen pris er endra.`, "error");
        applyFee.disabled = false;
      }
      return;
    }

    const billing = event.target.closest("[data-billing-job]");
    if (billing) {
      const job = (state.data?.done || []).find((item) => String(item._id) === String(billing.dataset.billingJob));
      if (job) await openBillingSummary(job);
      return;
    }

    const closeBilling = event.target.closest("[data-close-snow-billing]");
    if (closeBilling) { closeModal(); return; }

    const driveway = event.target.closest("[data-driveway-job]");
    if (driveway) { openDrivewayForm(driveway.dataset.drivewayJob); return; }
    const evidence = event.target.closest("[data-driver-evidence]");
    if (evidence) { await openDriverEvidence(evidence.dataset.driverEvidence); return; }
    const manage = event.target.closest("[data-manage-job]");
    if (manage) { openQueueJobMenu(manage.dataset.manageJob); return; }

    const queueAction = event.target.closest("[data-queue-action]");
    if (queueAction) {
      const id = queueAction.dataset.jobId;
      const action = queueAction.dataset.queueAction;
      closeModal();
      if (action === "up") await moveJob(id, -1);
      else if (action === "down") await moveJob(id, 1);
      else if (action === "defer") await patchJob(id, { status: "deferred" });
      else if (action === "priority") {
        const job = (state.data?.queue || []).find((item) => String(item._id) === String(id));
        if (job) await patchJob(id, { priority: job.priority === "urgent" ? "normal" : "urgent" });
      }
      return;
    }

    const restore = event.target.closest("[data-restore-job]"); if (restore) { await patchJob(restore.dataset.restoreJob, { status: "queued" }); return; }
  });

  $("#snowModalClose").addEventListener("click", closeModal);
  els.modal.addEventListener("click", (event) => { if (event.target === els.modal) closeModal(); });
  $("#quickAddBtn").addEventListener("click", openQuickAdd);
  $("#agreementsBtn").addEventListener("click", openAgreements);
  $("#optimizeBtn").addEventListener("click", optimizeRoute);
  els.prepareRound.addEventListener("click", async () => {
    const date = els.prepareRound.dataset.date;
    if (!date) return;
    const offlinePending = readJson(PENDING_KEY, []);
    if (offlinePending.length) {
      showNotice("Synkroniser offline-registreringane før du byter brøyterunde. Ingenting blir sletta.", "error");
      return;
    }
    const round = state.data?.round;
    if (round && round.roundDate !== date && !confirm(`Avslutte runda frå ${formatDate(round.roundDate)} og lage ny runde for ${formatDate(date)}? Ferdige oppdrag og fakturagrunnlag blir bevarte.`)) return;
    els.prepareRound.disabled = true;
    try {
      const result = await api("/admin/snow/rounds/rollover", {
        method: "POST", body: JSON.stringify({ roundDate: date }),
      });
      render(result);
      showNotice(`Brøyterunde for ${formatDate(date)} er klar. Nye bestillingar er lagde i køen.`, "success", 6500);
    } catch (error) {
      showNotice(`Kunne ikkje starte ny runde: ${error.message}. Bestillingane ligg framleis lagra.`, "error");
      await refresh({ quiet: true });
    } finally { els.prepareRound.disabled = false; }
  });
  $("#snowRefresh").addEventListener("click", () => refresh());
  $("#finishRoundBtn").addEventListener("click", async () => {
    if (!state.data?.round) return;
    const remaining = Number(state.data.summary?.queued || 0) + Number(state.data.summary?.deferred || 0);
    if (remaining && !confirm(`${remaining} kunder står fortsatt igjen. Avslutte runden likevel?`)) return;
    try { await api(`/admin/snow/rounds/${encodeURIComponent(state.data.round._id)}/complete`, { method: "POST", body: JSON.stringify({ confirmRemaining: remaining > 0, expectedRemaining: remaining }) }); showNotice("Brøyterunden er avsluttet.", "success", 3500); await refresh({ quiet: true }); }
    catch (error) { showNotice(error.message, "error"); }
  });

  window.addEventListener("online", () => { setConnection(true); flushPending(); });
  window.addEventListener("offline", () => { setConnection(false); showNotice("Offline – Start/Ferdig lagres på telefonen.", "warning"); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { flushPending(); refresh({ quiet: true }); } });

  if (!adminKey()) { location.href = "login.html"; return; }
  setConnection();
  const cached = readJson(CACHE_KEY, null);
  if (cached) render(cached, { fromServer: false });
  refresh({ quiet: Boolean(cached) });
  flushPending();
  state.poll = setInterval(() => { if (!document.hidden && navigator.onLine) refresh({ quiet: true }); }, 12000);
})();
