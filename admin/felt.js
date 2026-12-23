(() => {
  "use strict";

  const API_BASE = (window.CONFIG && window.CONFIG.API_BASE_URL) || "https://sorgulen-backend-2.onrender.com/api";
  const KEY = "sorgulen_admin_key";
  const timeTools = window.SorgulenWorkOrderTime;
  const offline = window.SorgulenFieldOffline;
  const el = (id) => document.getElementById(id);

  const state = {
    home: null,
    homeFresh: false,
    board: null,
    boardFresh: false,
    boardLoading: false,
    boardTab: "",
    boardExpanded: false,
    workOrders: [],
    customers: [],
    defaultService: null,
    equipmentRates: [],
    actionExpanded: false,
    serverOffset: 0,
    busy: false,
    currentView: "today",
    modalType: "",
    modalContext: {},
    selectedCustomer: null,
    modalDraftDirty: false,
    popupReturnFocus: null,
    customerSearchTimer: null,
    syncSummary: { total: 0, pending: 0, error: 0, syncing: 0, items: [] },
  };

  const STATUS_LABEL = {
    planned: "Planlagt",
    active: "Aktiv",
    paused: "Pauset",
    stopped: "Mellom økter",
    completed: "Ferdig",
    cancelled: "Avbrutt",
  };

  function adminKey() {
    return (localStorage.getItem(KEY) || "").trim();
  }

  async function api(path, options = {}) {
    const response = await fetch(API_BASE + path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "x-admin-key": adminKey(),
        ...(options.headers || {}),
      },
      cache: "no-store",
    });
    const data = await response.json().catch(() => null);
    if (data?.serverTime) state.serverOffset = new Date(data.serverTime).getTime() - Date.now();
    if (response.status === 401 || response.status === 403) {
      localStorage.removeItem(KEY);
      location.href = "login.html";
      throw new Error("Logg inn på nytt.");
    }
    if (!response.ok) throw Object.assign(new Error(data?.error || "Kunne ikke utføre handlingen."), { status: response.status, data });
    return data;
  }

  function setStatus(text = "", type = "") {
    const node = el("fieldStatus");
    node.textContent = text;
    node.className = "field-status" + (type ? " " + type : "");
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  }

  function fmtDuration(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
      .map((v) => String(v).padStart(2, "0")).join(":");
  }

  function fmtMoney(value) {
    return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(Number(value) || 0) + " kr";
  }

  function osloToday() {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const get = (type) => parts.find((p) => p.type === type)?.value || "";
    return get("year") + "-" + get("month") + "-" + get("day");
  }

  function currentSeconds(order) {
    if (!order) return 0;
    if (timeTools?.calculateWorkSeconds) return timeTools.calculateWorkSeconds(order, Date.now() + state.serverOffset);
    return Number(order.currentWorkSeconds || 0);
  }

  function currentSessionSeconds(order) {
    if (!order) return 0;
    if (timeTools?.calculateCurrentSessionSeconds) return timeTools.calculateCurrentSessionSeconds(order, Date.now() + state.serverOffset);
    return currentSeconds(order);
  }

  function operationId(prefix) {
    const id = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2));
    return (prefix + "-" + id).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 100);
  }

  function retryableMutationError(error) {
    if (navigator.onLine === false) return true;
    const status = Number(error?.status || 0);
    return !status || status === 408 || status === 425 || status === 429 || status >= 500;
  }

  async function submitMutation({ id, type, label, endpoint, method = "POST", body }) {
    const mutation = { id, type, label, endpoint, method, body, createdAt: new Date().toISOString() };
    if (!offline?.supported?.()) {
      return { queued: false, data: await api(endpoint, { method, body: JSON.stringify(body) }) };
    }

    if (navigator.onLine === false) {
      await offline.add(mutation);
      return { queued: true, data: null };
    }

    try {
      return { queued: false, data: await api(endpoint, { method, body: JSON.stringify(body) }) };
    } catch (error) {
      if (!retryableMutationError(error)) throw error;
      await offline.add(mutation);
      return { queued: true, data: null };
    }
  }

  async function sendQueuedMutation(item) {
    try {
      return await api(item.endpoint, {
        method: item.method || "POST",
        body: JSON.stringify(item.body == null ? {} : item.body),
      });
    } catch (error) {
      const status = Number(error?.status || 0);
      error.permanent = Boolean(status && status < 500 && ![408, 425, 429].includes(status));
      throw error;
    }
  }

  function syncItemStatus(item) {
    if (item.status === "error") return item.lastError || "Krever kontroll";
    if (item.status === "syncing") return "Synkroniserer…";
    return navigator.onLine === false ? "Lagret på telefonen" : "Venter på synk";
  }

  function renderSyncSummary(summary = state.syncSummary) {
    state.syncSummary = summary || { total: 0, pending: 0, error: 0, syncing: 0, items: [] };
    const badge = el("fieldSyncBadge");
    const text = el("fieldSyncText");
    if (!badge || !text) return;
    badge.className = "field-sync-badge";

    if (state.syncSummary.error > 0) {
      badge.classList.add("is-error");
      text.textContent = state.syncSummary.error + " trenger kontroll";
    } else if (navigator.onLine === false) {
      badge.classList.add("is-offline");
      text.textContent = state.syncSummary.total
        ? "Frakoblet · " + state.syncSummary.total + " lagret"
        : "Frakoblet · lokal lagring aktiv";
    } else if (state.syncSummary.pending > 0 || state.syncSummary.syncing > 0) {
      badge.classList.add("is-pending");
      text.textContent = (state.syncSummary.pending + state.syncSummary.syncing) + " venter på synk";
    } else {
      badge.classList.add("is-synced");
      text.textContent = "Feltregistreringar synka";
    }

    const itemsRoot = el("fieldSyncItems");
    if (itemsRoot && !el("fieldSyncModal")?.hidden) renderSyncItems();
  }

  function renderSyncItems() {
    const root = el("fieldSyncItems");
    if (!root) return;
    const items = state.syncSummary.items || [];
    root.innerHTML = items.length ? items.map((item) =>
      '<div class="field-sync-item ' + (item.status === "error" ? "error" : "") + '">' +
        '<div><strong>' + esc(item.label || "Feltregistrering") + '</strong>' +
        '<span>' + esc(syncItemStatus(item)) + '</span></div>' +
        '<button type="button" data-sync-delete="' + esc(item.id) + '">Slett</button>' +
      '</div>'
    ).join("") : '<div class="field-sync-empty">Ingen registreringer venter. Alt er synkronisert.</div>';
    root.querySelectorAll("[data-sync-delete]").forEach((button) => {
      button.addEventListener("click", async () => {
        if (!confirm("Slette denne lokale registreringen uten å synkronisere den?")) return;
        await offline.remove(button.dataset.syncDelete);
        renderSyncItems();
      });
    });
    const retry = el("fieldSyncRetryBtn");
    const now = el("fieldSyncNowBtn");
    if (retry) retry.disabled = state.syncSummary.error <= 0 || navigator.onLine === false;
    if (now) now.disabled = state.syncSummary.total <= 0 || navigator.onLine === false;
  }

  async function flushOfflineQueue({ refresh = true } = {}) {
    if (!offline?.supported?.() || navigator.onLine === false) {
      if (offline?.summary) renderSyncSummary(await offline.summary());
      return;
    }
    const before = await offline.summary();
    const after = await offline.flush(sendQueuedMutation);
    renderSyncSummary(after);
    if (refresh && before.total > after.total) {
      await Promise.allSettled([loadField(false), loadCustomers("")]);
    }
  }

  async function cacheSet(key, value) {
    if (!offline?.supported?.()) return;
    try { await offline.setCache(key, value); } catch (_) {}
  }

  async function cacheGet(key) {
    if (!offline?.supported?.()) return null;
    try { return (await offline.getCache(key))?.value ?? null; } catch (_) { return null; }
  }

  function openSyncModal() {
    const modal = el("fieldSyncModal");
    if (!modal) return;
    state.popupReturnFocus = el("fieldSyncBadge");
    setPopupBackground(true);
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    renderSyncItems();
    el("closeFieldSync").focus();
  }

  function closeSyncModal() {
    const modal = el("fieldSyncModal");
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    restorePopupFocus();
  }

  function uniqueOpenJobs() {
    const byId = new Map();
    const all = [
      state.home?.activeWorkOrder,
      state.home?.ongoingProject,
      ...(state.home?.ongoingProjects || []),
      ...state.workOrders.filter((o) => ["planned", "active", "paused", "stopped"].includes(o.status)),
    ].filter(Boolean);
    all.forEach((job) => byId.set(String(job._id), job));
    return [...byId.values()].sort((a, b) => {
      const weight = { active: 0, paused: 1, stopped: 2, planned: 3 };
      return (weight[a.status] ?? 9) - (weight[b.status] ?? 9)
        || String(a.jobDate || "").localeCompare(String(b.jobDate || ""));
    });
  }

  function customerName(job) {
    return job?.customerSnapshot?.name || "Ukjent kunde";
  }

  function fieldTaskHref(href) {
    const value = String(href || "").trim();
    if (!value) return "";
    if (/^(https?:|mailto:|tel:)/i.test(value)) return value;
    if (/[?&]from=field(?:&|$)/.test(value)) return value;
    return value + (value.includes("?") ? "&" : "?") + "from=field";
  }

  function taskWorkOrderId(task) {
    const href = String(task?.href || "").trim();
    if (!href) return "";
    try {
      const url = new URL(href, location.href);
      return url.searchParams.get("workOrderId") || url.searchParams.get("open") || "";
    } catch (_) {
      return "";
    }
  }

  function taskWorkOrder(task) {
    const id = taskWorkOrderId(task);
    if (!id) return null;
    return state.workOrders.find((order) => String(order._id) === String(id)) || null;
  }

  function actionableTasks() {
    const raw = Array.isArray(state.home?.overview?.tasks) ? state.home.overview.tasks : [];
    const activeId = state.home?.activeWorkOrder?._id ? String(state.home.activeWorkOrder._id) : "";
    const seen = new Set();
    return raw.filter((task) => {
      if (!task?.href || !task?.actionLabel) return false;
      if (activeId && task.priority !== "critical" && String(task.href).includes(activeId)) return false;
      const key = [task.href, task.actionLabel, task.title].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function isImmediateFieldTask(task) {
    const descriptor = [task.href, task.statusLabel, task.title].join(" ");
    return task.priority === "critical" && !/faktur|invoice|betal|purring|økonomi/i.test(descriptor);
  }

  const BOARD_KEYS = ["incoming", "overdue", "scheduleToday", "scheduleTomorrow", "later", "needsPlan"];

  function boardDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? value.split("-").reverse().slice(0, 2).join(".") : "";
  }

  function validFieldBoard(data) {
    return data?.ok === true && BOARD_KEYS.every((key) => Array.isArray(data[key]))
      && Boolean(boardDate(data.today)) && Boolean(boardDate(data.tomorrow))
      && Number.isFinite(Date.parse(data.generatedAt));
  }

  function boardRow(item, extra = "") {
    const date = boardDate(item.date);
    const meta = [item.title, date, item.time ? "kl. " + item.time : ""].filter(Boolean).join(" · ");
    // Links are generated from known server-side routes. Reject anything else
    // before interpolating into HTML, even if the cached data was modified.
    const safe = /^(?:order-detail|foresporsler|utleie-bestillinger|broyting|oppdrag|admin-dashboard|kundeportal|faktura-ny|faktura-detalj|fakturaer|innboks)\.html(?:\?[a-zA-Z0-9%=&_-]+)?$/.test(item.href || "");
    const tag = safe ? "a" : "div";
    return '<' + tag + ' class="field-board-row"' + (safe ? ' href="' + esc(fieldTaskHref(item.href)) + '"' : '') + '>' +
      '<div><strong>' + esc(item.customer || "Ukjent kunde") + '</strong><small>' + esc(meta) + '</small>' +
      '<span class="field-board-row-status">' + esc(extra || item.status || "Krev oppfølging") + '</span></div>' +
      (safe ? '<span class="field-board-chevron" aria-hidden="true">›</span>' : '') + '</' + tag + '>';
  }

  function renderFieldBoard() {
    const node = el("fieldBoard");
    if (!node) return;
    const board = state.board;
    const hasData = validFieldBoard(board);
    const incoming = hasData ? board.incoming : [];
    const represented = new Set(hasData ? [
      ...board.incoming, ...board.overdue, ...board.scheduleToday, ...board.scheduleTomorrow, ...board.later, ...board.needsPlan,
    ].map((row) => row.href) : []);
    const visibleWarnings = state.homeFresh ? actionableTasks() : [];
    // The source-board already includes these booking/request reminders.
    // Keep actual additional work (including billing and conflicts) in today's plan.
    const extraWarnings = visibleWarnings.filter((task) => {
      if (task.type === "rental" && incoming.some((row) => row.type === "rental")) return false;
      if (["request", "booking"].includes(task.type) && represented.has(task.href) && task.statusLabel !== "KOLLISJON") return false;
      return true;
    });
    const today = hasData ? [
      ...board.overdue.map((row) => ({ ...row, extra: "Passert dato · " + row.status })),
      ...board.scheduleToday,
      ...board.needsPlan,
      ...extraWarnings.map((task) => ({ customer: task.title, title: task.detail || task.actionLabel, status: task.statusLabel, href: task.href })),
    ] : [];
    const tomorrow = hasData ? board.scheduleTomorrow : [];
    const later = hasData ? board.later : [];
    const tabs = [
      { key: "incoming", label: "Til behandling", rows: incoming },
      { key: "today", label: "I dag", date: boardDate(board?.today), rows: today },
      { key: "tomorrow", label: "I morgon", date: boardDate(board?.tomorrow), rows: tomorrow },
      { key: "later", label: "Seinare", rows: later },
    ];
    if (!state.boardTab && hasData) state.boardTab = incoming.length ? "incoming" : "today";
    const active = tabs.find((tab) => tab.key === state.boardTab) || tabs[0];
    const focused = document.activeElement?.dataset?.boardTab;
    const moreFocused = document.activeElement?.hasAttribute?.("data-board-more");
    const fresh = hasData && state.boardFresh && board.today === osloToday() && Date.now() - Date.parse(board.generatedAt) < 120_000;
    // No data and stale data are deliberately different from a successful zero.
    const status = fresh
      ? "Oppdatert " + new Intl.DateTimeFormat("nb-NO", { timeZone: "Europe/Oslo", hour: "2-digit", minute: "2-digit" }).format(new Date(board.generatedAt))
      : hasData ? "Ikkje oppdatert – viser sist henta plan (" + boardDate(board.today) + "). Nye saker kan mangle."
      : state.boardLoading ? "Hentar arbeidsoversikta…" : "Kunne ikkje hente arbeidsoversikta. Trykk oppdater; bestillingar kan vente.";
    const tasks = state.homeFresh ? extraWarnings.length : null;
    const warningTarget = extraWarnings.some(isImmediateFieldTask) ? "#fieldUrgent" : "#fieldPulse";
    const shown = state.boardExpanded ? active.rows : active.rows.slice(0, 3);
    const emptyText = active.key === "incoming" ? "Ingen ubehandla bestillingar eller førespurnader." :
      active.key === "today" ? "Ingen planlagde eller uavklarte oppdrag i dag." :
      active.key === "tomorrow" ? "Ingen planlagde oppdrag i morgon." : "Ingen seinare oppdrag i planen.";
    node.innerHTML =
      '<div class="field-board-head"><h2>Arbeidsoversikt</h2><span class="field-board-freshness ' + (!fresh && !state.boardLoading ? "is-stale" : "") + '">' + esc(status) + '</span></div>' +
      '<div class="field-board-grid" role="group" aria-label="Vel oversikt">' +
        tabs.map((tab) => '<button type="button" class="field-board-stat ' + (tab.key === active.key ? "is-selected " : "") +
          (tab.key === "incoming" && incoming.length ? "has-incoming" : "") + '" data-board-tab="' + tab.key + '" aria-pressed="' + (tab.key === active.key) + '">' +
          '<strong>' + (hasData ? tab.rows.length + (tab.key === "today" && !state.homeFresh ? "+" : "") : "–") + '</strong><span>' + esc(tab.label) +
          (tab.date ? '<small>' + esc(tab.date) + '</small>' : '') + '</span></button>').join("") +
      '</div>' +
      '<div class="field-board-panel"><div class="field-board-panel-head"><h3>' + esc(active.label) + '</h3>' +
      (hasData ? '<span>' + active.rows.length + ' ' + (active.rows.length === 1 ? "sak" : "saker") + '</span>' : '') + '</div>' +
      (hasData ? (active.rows.length ? '<div class="field-board-rows">' + shown.map((row) => boardRow(row, row.extra)).join("") + '</div>' :
        '<p class="field-board-empty">' + esc(fresh ? (active.key === "today" && !state.homeFresh ? "Ingen planlagde oppdrag. Andre oppfølgingsvarsel er ikkje stadfesta." : emptyText) : "Ingen saker i sist henta oversikt. Kan ikkje stadfeste at lista er tom no.") + '</p>') :
        '<p class="field-board-empty">' + (state.boardLoading ? "Hentar saker…" : "Status ukjend – ikkje stol på tomme lister.") + '</p>') +
      (active.rows.length > 3 ? '<button type="button" class="field-board-more" data-board-more>' + (state.boardExpanded ? "Vis færre" : "Vis alle " + active.rows.length + " saker") + '</button>' : '') +
      '</div>' +
      (active.key === "today" && hasData && (board.overdue.length || board.needsPlan.length) ? '<p class="field-board-empty">' + board.overdue.length + ' med passert dato · ' + board.needsPlan.length + ' treng planlegging</p>' : '') +
      '<div class="field-board-footer">' + (tasks > 0 ? '<a href="' + warningTarget + '">Andre oppfølgingsvarsel <strong>' + tasks + '</strong> ›</a>' : '<span>' + (tasks === null ? "Oppfølgingsvarsel ikkje stadfesta" : "Andre oppfølgingsvarsel: 0") + '</span>') +
      '<a href="broyting.html?from=field">Brøyting ›</a></div>';
    node.querySelectorAll("[data-board-tab]").forEach((button) => button.addEventListener("click", () => {
      state.boardTab = button.dataset.boardTab;
      state.boardExpanded = false;
      renderFieldBoard();
    }));
    node.querySelector("[data-board-more]")?.addEventListener("click", () => {
      state.boardExpanded = !state.boardExpanded;
      renderFieldBoard();
    });
    if (focused) node.querySelector('[data-board-tab="' + focused + '"]')?.focus({ preventScroll: true });
    if (moreFocused) node.querySelector("[data-board-more]")?.focus({ preventScroll: true });
  }

  async function loadFieldBoard() {
    if (state.boardLoading) return;
    state.boardLoading = true;
    if (!state.board) renderFieldBoard();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      if (navigator.onLine === false) throw new Error("Frakoblet");
      const data = await api("/admin/assistant/field-board", { signal: controller.signal });
      if (!validFieldBoard(data)) throw new Error("Ufullstendig arbeidsoversikt");
      state.board = data;
      state.boardFresh = true;
      await cacheSet("field-board", data).catch(() => {});
    } catch (_) {
      state.boardFresh = false;
      if (!state.board) {
        const cached = await cacheGet("field-board").catch(() => null);
        if (validFieldBoard(cached)) state.board = cached;
      }
    } finally {
      clearTimeout(timeout);
      state.boardLoading = false;
      renderFieldBoard();
    }
  }

  function renderPulse() {
    const tasks = actionableTasks();
    renderActionList(el("fieldUrgent"), tasks.filter(isImmediateFieldTask), true);
    renderActionList(el("fieldPulse"), tasks.filter((task) => !isImmediateFieldTask(task)), false);
  }

  function renderActionList(node, tasks, urgent) {
    if (!tasks.length) { node.hidden = true; node.innerHTML = ""; return; }

    const visible = urgent || state.actionExpanded ? tasks : tasks.slice(0, 2);
    node.hidden = false;
    node.innerHTML =
      '<div class="field-action-queue-head"><div><p class="field-kicker">' + (urgent ? "Viktig nå" : "Oppfølging") + '</p><h2>' + tasks.length + ' ting å ordne</h2></div>' +
        (!urgent && tasks.length > 2 ? '<button class="field-text-btn" type="button" data-toggle-field-actions>' + (state.actionExpanded ? "Vis færre" : "Vis alle (" + tasks.length + ")") + '</button>' : '') +
      '</div>' +
      '<div class="field-action-queue">' +
        visible.map((task, index) => {
          const workOrder = taskWorkOrder(task);
          return '<div class="field-action-row">' +
            '<a class="field-action-card ' + esc(task.priority || "medium") + '" href="' + esc(fieldTaskHref(task.href)) + '">' +
              '<span class="field-action-status">' + esc(task.statusLabel || "KREVER HANDLING") + '</span>' +
              '<strong>' + esc(task.title || "Krever handling") + '</strong>' +
              (task.detail ? '<span class="field-action-detail">' + esc(task.detail) + '</span>' : '') +
              '<span class="field-action-go">' + esc(task.actionLabel) + ' <b aria-hidden="true">›</b></span>' +
            '</a>' +
            (workOrder ? '<button class="field-action-override" type="button" data-override-task="' + index + '">Overstyr</button>' : '') +
          '</div>';
        }).join("") +
      '</div>';

    node.querySelector("[data-toggle-field-actions]")?.addEventListener("click", () => {
      state.actionExpanded = !state.actionExpanded;
      renderPulse();
    });
    node.querySelectorAll("[data-override-task]").forEach((button) => {
      button.addEventListener("click", () => {
        const task = visible[Number(button.dataset.overrideTask)];
        const workOrder = taskWorkOrder(task);
        if (workOrder) openModal("override-work-order", { task, workOrder }, button);
      });
    });
  }

  function activeActionButtons(job) {
    if (job.status === "active") {
      return '<button class="field-action-primary" data-job-action="pause" data-id="' + esc(job._id) + '">PAUSE</button>' +
        '<button class="field-action-secondary" data-job-action="stop" data-id="' + esc(job._id) + '">AVSLUTT ØKT</button>';
    }
    if (job.status === "paused") {
      return '<button class="field-action-primary" data-job-action="resume" data-id="' + esc(job._id) + '">FORTSETT</button>' +
        '<button class="field-action-secondary" data-job-action="stop" data-id="' + esc(job._id) + '">AVSLUTT ØKT</button>';
    }
    if (job.status === "stopped") {
      return '<button class="field-action-primary" data-job-action="resume" data-id="' + esc(job._id) + '">FORTSETT ARBEID</button>' +
        '<a class="field-action-secondary" href="oppdrag.html?open=' + encodeURIComponent(job._id) + '&from=field" style="display:grid;place-items:center;text-decoration:none">DETALJER</a>';
    }
    return '<button class="field-action-primary" data-job-action="start" data-id="' + esc(job._id) + '">START OPPDRAG</button>' +
      '<a class="field-action-secondary" href="oppdrag.html?open=' + encodeURIComponent(job._id) + '&from=field" style="display:grid;place-items:center;text-decoration:none">DETALJER</a>';
  }

  function renderActive() {
    const card = el("activeJobCard");
    const job = state.home?.activeWorkOrder || state.home?.ongoingProject || state.home?.nextWorkOrder;
    if (!job) {
      card.className = "field-card field-active-card";
      card.innerHTML = '<p class="field-kicker">Akkurat nå</p><h2 style="margin:5px 0 7px">Ingen aktiv jobb</h2><p style="margin:0;color:var(--field-muted)">Når telefonen ringer kan du opprette eit oppdrag med bare kundenavn.</p><button class="field-primary-action" type="button" data-open="new-job">+ Nytt oppdrag</button>';
      bindDynamic(card);
      return;
    }

    const isRunning = job.status === "active";
    const total = currentSeconds(job);
    const session = currentSessionSeconds(job);
    const expenses = (job.additionalCosts || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const equipmentAmount = (job.equipment || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    card.className = "field-card field-active-card" + (isRunning ? " is-running" : "");
    card.innerHTML =
      '<div class="field-active-top"><div><p class="field-kicker">' + (isRunning ? "Pågår nå" : job.status === "stopped" ? "Pågående prosjekt" : "Neste oppdrag") + '</p>' +
      '<h2>' + esc(customerName(job)) + '</h2><p>' + esc(job.serviceName || "Oppdrag") + '</p></div>' +
      '<span class="field-state ' + esc(job.status) + '">' + esc(STATUS_LABEL[job.status] || job.status) + '</span></div>' +
      '<div class="field-timer" data-live-job="' + esc(job._id) + '" data-mode="' + (isRunning ? "session" : "total") + '">' + fmtDuration(isRunning ? session : total) + '</div>' +
      '<div class="field-timer-label">' + (isRunning ? "Arbeidsøkta pågår" : job.status === "paused" ? "Totalt registrert · arbeidsøkta er pauset" : job.status === "stopped" ? "Totalt registrert · ingen økt går" : "Totalt registrert · ikke startet") + '</div>' +
      (isRunning ? '<p class="field-timer-total">Totalt på oppdraget: <strong data-live-job="' + esc(job._id) + '" data-mode="total">' + fmtDuration(total) + '</strong></p>' : '') +
      '<div class="field-job-meta"><span>' + (job.hourlyRate ? esc(fmtMoney(job.hourlyRate)) + '/t' : "Timesats mangler") + '</span><span>' + esc(fmtMoney(expenses)) + ' utgifter</span><span>' + esc(fmtMoney(equipmentAmount)) + ' utstyr</span><span>' + ((job.projectNotes || []).length) + ' notat</span></div>' +
      '<div class="field-main-actions">' + activeActionButtons(job) + '</div>' +
      '<div class="field-quick-row field-quick-row-simple">' +
        '<button type="button" data-field-quick-register aria-haspopup="dialog" aria-controls="fieldActionSheet" aria-expanded="false">+ Registrer på oppdrag</button>' +
      '</div>';
    bindDynamic(card);
  }

  function jobCard(job, compact = false) {
    const primaryAction = job.status === "planned" ? "start" : ["paused", "stopped"].includes(job.status) ? "resume" : "";
    const primaryLabel = job.status === "planned" ? "Start" : "Fortsett";
    const meta = [job.serviceName || "Oppdrag", job.jobDate || "", STATUS_LABEL[job.status] || job.status].filter(Boolean).join(" · ");
    return '<article class="field-job-card">' +
      '<div class="field-job-card-head"><div><h3>' + esc(customerName(job)) + '</h3><p>' + esc(meta) + '</p></div><span class="field-state ' + esc(job.status) + '">' + esc(STATUS_LABEL[job.status] || job.status) + '</span></div>' +
      (job.customerConfirmation && job.customerConfirmation.status !== "not_requested" ? '<p class="field-job-meta">' + esc(({sent:"Kundebekreftelse sendt",missing_email:"E-post mangler – ikke sendt",failed:"E-post mislyktes",unknown:"E-postlevering ikke avklart",sending:"E-postlevering ikke avklart",pending:"E-post venter"})[job.customerConfirmation.status] || "Ukjent e-poststatus") + '</p>' : "") +
      (compact ? "" : '<div class="field-job-meta"><span>' + fmtDuration(currentSeconds(job)) + ' tid</span><span>' + (job.projectNotes || []).length + ' notat</span></div>') +
      '<div class="field-job-card-actions field-job-card-actions-simple">' +
        (primaryAction ? '<button class="primary" type="button" data-job-action="' + primaryAction + '" data-id="' + esc(job._id) + '">' + primaryLabel + '</button>' : "") +
        '<a href="oppdrag.html?open=' + encodeURIComponent(job._id) + '&from=field">Åpne detaljer</a>' +
      '</div></article>';
  }

  function renderTodayQueue() {
    const root = el("todayQueue");
    const focus = state.home?.activeWorkOrder || state.home?.ongoingProject || state.home?.nextWorkOrder;
    const focusId = String(focus?._id || "");
    const jobs = uniqueOpenJobs().filter((job) => String(job._id) !== focusId).slice(0, 7);
    root.innerHTML = jobs.length ? jobs.map((job) => jobCard(job, true)).join("") : '<div class="field-empty">Ingen andre oppdrag i køen.</div>';
    bindDynamic(root);
  }

  function renderJobs() {
    const q = (el("jobSearch").value || "").trim().toLowerCase();
    const jobs = state.workOrders
      .filter((job) => ["planned", "active", "paused", "stopped"].includes(job.status))
      .filter((job) => !q || [customerName(job), job.serviceName, job.customerSnapshot?.address].join(" ").toLowerCase().includes(q));
    el("fieldJobs").innerHTML = jobs.length ? jobs.map((job) => jobCard(job)).join("") : '<div class="field-empty">Ingen åpne oppdrag funnet.</div>';
    bindDynamic(el("fieldJobs"));
  }

  function customerCard(customer) {
    const info = [customer.phone, customer.address].filter(Boolean).join(" · ") || "Kun navn registrert";
    return '<article class="field-customer-card">' +
      '<div class="field-customer-card-head"><div><h3>' + esc(customer.name) + '</h3><p>' + esc(info) + '</p></div></div>' +
      '<div class="field-customer-actions">' +
        '<button type="button" data-customer-note="' + esc(customer._id) + '">+ Notat</button>' +
        '<button type="button" data-customer-job="' + esc(customer._id) + '">+ Oppdrag</button>' +
        (customer.phone ? '<a href="tel:' + esc(customer.phone.replace(/\s+/g, "")) + '">Ring</a>' : "") +
        '<a href="kunde.html?id=' + encodeURIComponent(customer._id) + '&from=field">Åpne</a>' +
      '</div></article>';
  }

  function renderCustomers() {
    const root = el("fieldCustomers");
    root.innerHTML = state.customers.length ? state.customers.map(customerCard).join("") : '<div class="field-empty">Ingen kunder funnet.</div>';
    root.querySelectorAll("[data-customer-note]").forEach((button) => button.addEventListener("click", () => {
      const customer = state.customers.find((c) => String(c._id) === button.dataset.customerNote);
      openModal("customer-note", { customer }, button);
    }));
    root.querySelectorAll("[data-customer-job]").forEach((button) => button.addEventListener("click", () => {
      const customer = state.customers.find((c) => String(c._id) === button.dataset.customerJob);
      openModal("new-job", { customer }, button);
    }));
  }

  function renderAll() {
    renderFieldBoard();
    renderPulse();
    renderActive();
    renderTodayQueue();
    renderJobs();
    renderCustomers();
  }

  async function loadServices() {
    try {
      const data = await api("/services?includeInactive=1");
      const services = Array.isArray(data.services) ? data.services : Array.isArray(data) ? data : [];
      state.defaultService = services.find((s) => s.key === "diverse-arbeid" && s.active !== false)
        || services.find((s) => s.active !== false)
        || null;
      await cacheSet("default-service", state.defaultService);
    } catch (_) {
      state.defaultService = await cacheGet("default-service");
    }
  }

  async function loadEquipmentRates() {
    try {
      const data = await api("/admin/rates");
      state.equipmentRates = (data.rates || []).filter((rate) =>
        rate.category === "Utstyr" && rate.unit === "hour" && Number(rate.defaultRate) > 0
      );
      await cacheSet("equipment-rates", state.equipmentRates);
    } catch (_) {
      state.equipmentRates = await cacheGet("equipment-rates") || [];
    }
    return state.equipmentRates;
  }

  async function loadCustomers(query = "") {
    const normalized = String(query || "").trim().toLowerCase();
    try {
      const data = await api("/admin/customers?q=" + encodeURIComponent(query) + "&limit=30");
      state.customers = data.customers || [];
      if (!normalized) await cacheSet("customers", state.customers);
      renderCustomers();
      return state.customers;
    } catch (error) {
      const cached = await cacheGet("customers");
      const source = Array.isArray(cached) ? cached : state.customers;
      state.customers = normalized
        ? source.filter((customer) => [customer.name, customer.phone, customer.address, customer.city]
          .join(" ").toLowerCase().includes(normalized)).slice(0, 30)
        : source;
      renderCustomers();
      if (state.currentView === "customers" && !state.customers.length) {
        setStatus("Ingen lagrede kundedata på denne enheten ennå.", "error");
      }
      return state.customers;
    }
  }

  async function loadField(showStatus = true) {
    void loadFieldBoard();
    if (showStatus) setStatus("Oppdaterer feltstatus…");
    try {
      const [home, jobs] = await Promise.all([
        api("/admin/assistant/home"),
        api("/admin/work-orders?limit=100"),
      ]);
      state.home = home;
      state.homeFresh = Array.isArray(home?.overview?.tasks);
      state.workOrders = (jobs.workOrders || []).filter((job) => !job.isTest && !job.trashedAt);
      await Promise.all([
        cacheSet("field-home", state.home),
        cacheSet("field-work-orders", state.workOrders),
      ]);
      renderAll();
      if (showStatus) setStatus("");
    } catch (error) {
      state.homeFresh = false;
      renderFieldBoard();
      const [cachedHome, cachedJobs] = await Promise.all([
        cacheGet("field-home"),
        cacheGet("field-work-orders"),
      ]);
      if (cachedHome || Array.isArray(cachedJobs)) {
        state.home = cachedHome || state.home;
        state.workOrders = Array.isArray(cachedJobs) ? cachedJobs.filter((job) => !job.isTest && !job.trashedAt) : state.workOrders;
        renderAll();
        setStatus("Frakoblet – viser sist lagrede feltdata. Nye registreringer lagres på telefonen.");
      } else {
        setStatus("Ingen nett og ingen feltdata er lagret på denne enheten ennå.", "error");
      }
    }
  }

  function setView(name) {
    state.currentView = name;
    document.querySelectorAll(".field-view").forEach((node) => {
      const active = node.dataset.view === name;
      node.hidden = !active;
      node.classList.toggle("is-active", active);
    });
    document.querySelectorAll("[data-nav]").forEach((button) => button.classList.toggle("is-active", button.dataset.nav === name));
    if (name === "customers") loadCustomers(el("customerSearch").value.trim());
    if (name === "jobs") renderJobs();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setPopupBackground(active) {
    document.querySelectorAll(".field-topbar, .field-main, .field-nav").forEach((node) => { node.inert = active; });
  }

  function restorePopupFocus() {
    setPopupBackground(false);
    const previous = state.popupReturnFocus;
    state.popupReturnFocus = null;
    (previous?.isConnected ? previous : el("fieldPlusBtn"))?.focus();
  }

  function showActionSheet(event) {
    const sheet = el("fieldActionSheet");
    if (!sheet.hidden) return;
    state.popupReturnFocus = event?.currentTarget || document.activeElement;
    state.popupReturnFocus?.setAttribute("aria-expanded", "true");
    setPopupBackground(true);
    el("fieldSheetBackdrop").hidden = false;
    sheet.hidden = false;
    sheet.classList.add("is-open");
    el("fieldActionSheetTitle").focus();
  }

  function closeActionSheet({ restore = true } = {}) {
    const sheet = el("fieldActionSheet");
    if (sheet.hidden) return;
    sheet.classList.remove("is-open");
    sheet.hidden = true;
    el("fieldSheetBackdrop").hidden = true;
    state.popupReturnFocus?.setAttribute("aria-expanded", "false");
    if (restore) restorePopupFocus();
  }

  function handlePopupKeys(event) {
    const sheet = el("fieldActionSheet");
    const modal = el("fieldModal");
    const sync = el("fieldSyncModal");
    const open = !modal.hidden ? modal : !sheet.hidden ? sheet : sync && !sync.hidden ? sync : null;
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (open === modal) dismissModal();
      else if (open === sheet) closeActionSheet();
      else closeSyncModal();
      return;
    }
    if (event.key !== "Tab") return;
    const controls = [...open.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, [tabindex]")].filter(
      (node) => !node.disabled && node.tabIndex >= 0 && !node.closest("[hidden]") && node.getClientRects().length,
    );
    const first = controls[0];
    const last = controls[controls.length - 1];
    const focused = document.activeElement;
    if (!first) { event.preventDefault(); return; }
    if (!controls.includes(focused) || (event.shiftKey ? focused === first : focused === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }

  function jobSelect(selectedId = "") {
    const jobs = uniqueOpenJobs();
    if (!jobs.length) return '<div class="field-empty">Du har ingen åpne oppdrag. Opprett eit oppdrag først.</div>';
    const preferred = selectedId || state.home?.activeWorkOrder?._id || state.home?.ongoingProject?._id || jobs[0]._id;
    return '<label class="field-field"><span>Oppdrag</span><select class="field-select" name="jobId" required>' +
      jobs.map((job) => '<option value="' + esc(job._id) + '"' + (String(job._id) === String(preferred) ? " selected" : "") + '>' +
        esc(customerName(job) + " – " + (job.serviceName || "Oppdrag")) + '</option>').join("") +
      '</select></label>';
  }

  function customerPicker(customer = null) {
    state.selectedCustomer = customer || null;
    return '<div class="field-field"><span>Kunde</span>' +
      '<input id="modalCustomerSearch" class="field-input" name="customerName" autocomplete="off" maxlength="160" placeholder="Søk eller skriv nytt kundenavn" value="' + esc(customer?.name || "") + '" required>' +
      '<div id="modalSelectedCustomer">' + (customer ? selectedCustomerHtml(customer) : "") + '</div>' +
      '<div id="modalCustomerSuggestions" class="field-customer-suggestions"></div></div>';
  }

  function selectedCustomerHtml(customer) {
    return '<div class="field-selected-customer"><div><strong>' + esc(customer.name) + '</strong><small style="display:block;color:var(--field-muted)">' +
      esc([customer.phone, customer.address].filter(Boolean).join(" · ") || "Eksisterende kunde") +
      '</small></div><button type="button" id="clearModalCustomer">Bytt</button></div>';
  }

  function bindCustomerPicker() {
    const input = el("modalCustomerSearch");
    if (!input) return;
    const suggestions = el("modalCustomerSuggestions");
    const selectedRoot = el("modalSelectedCustomer");

    function syncNewCustomerFields() {
      const fields = el("fieldNewCustomerFields");
      if (!fields) return;
      fields.hidden = Boolean(state.selectedCustomer?._id);
      fields.style.display = fields.hidden ? "none" : "";
      if (fields.hidden) fields.querySelectorAll("input").forEach(input => { input.value = ""; });
    }
    syncNewCustomerFields();
    function bindClear() {
      const clear = el("clearModalCustomer");
      if (!clear) return;
      clear.onclick = () => {
        state.modalDraftDirty = true;
        state.selectedCustomer = null;
        selectedRoot.innerHTML = "";
        syncNewCustomerFields();
        input.focus();
      };
    }
    bindClear();

    input.addEventListener("input", () => {
      if (state.selectedCustomer && input.value.trim() !== state.selectedCustomer.name) {
        state.selectedCustomer = null;
        selectedRoot.innerHTML = "";
        syncNewCustomerFields();
      }
      clearTimeout(state.customerSearchTimer);
      const q = input.value.trim();
      if (q.length < 2) { suggestions.innerHTML = ""; return; }
      state.customerSearchTimer = setTimeout(async () => {
        let list = [];
        try {
          if (navigator.onLine !== false) {
            const data = await api("/admin/customers?q=" + encodeURIComponent(q) + "&limit=8");
            list = data.customers || [];
          }
        } catch (_) {}
        if (!list.length) {
          const cached = await cacheGet("customers");
          const source = Array.isArray(cached) ? cached : state.customers;
          const needle = q.toLowerCase();
          list = source.filter((customer) => [customer.name, customer.phone, customer.address, customer.city]
            .join(" ").toLowerCase().includes(needle)).slice(0, 8);
        }
        if (input.value.trim() !== q || state.selectedCustomer?._id) return;
        suggestions.innerHTML = list.map((customer, index) =>
          '<button type="button" data-pick-index="' + index + '"><strong>' + esc(customer.name) + '</strong><span>' +
          esc([customer.phone, customer.address].filter(Boolean).join(" · ") || "Eksisterende kunde") + '</span></button>'
        ).join("");
        suggestions.querySelectorAll("[data-pick-index]").forEach((button) => {
          button.onclick = () => {
            const customer = list[Number(button.dataset.pickIndex)];
            state.modalDraftDirty = true;
            state.selectedCustomer = customer;
            input.value = customer.name;
            selectedRoot.innerHTML = selectedCustomerHtml(customer);
            suggestions.innerHTML = "";
            syncNewCustomerFields();
            bindClear();
          };
        });
      }, 180);
    });
  }

  function openModal(type, context = {}, trigger = document.activeElement) {
    if (el("fieldActionSheet").hidden) state.popupReturnFocus = trigger;
    else closeActionSheet({ restore: false });
    setPopupBackground(true);
    state.modalDraftDirty = false;
    state.modalType = type;
    state.modalContext = context || {};
    state.selectedCustomer = context.customer || null;
    const body = el("fieldFormBody");
    const title = el("fieldModalTitle");
    const kicker = el("fieldModalKicker");
    const save = el("fieldFormSave");
    save.hidden = false;
    el("fieldFormError").textContent = "";

    if (type === "new-job") {
      kicker.textContent = "10 sekunder";
      title.textContent = "Nytt oppdrag";
      save.textContent = "Lagre i kø";
      body.innerHTML = '<div class="field-form-grid">' + customerPicker(context.customer) +
        '<div id="fieldNewCustomerFields" class="field-form-grid"><p>Ny kunde? Fyll inn navn over. Kunden opprettes sammen med oppdraget.</p><label class="field-field"><span>E-post (for automatisk bekreftelse)</span><input class="field-input" name="customerEmail" type="email" autocomplete="email"></label><label class="field-field"><span>Telefon (valgfritt)</span><input class="field-input" name="customerPhone" type="tel" autocomplete="tel"></label><label class="field-field"><span>Adresse (valgfritt)</span><input class="field-input" name="customerAddress" autocomplete="street-address"></label></div>' +
        '<label class="field-field"><span>Hva gjelder det? <small>valgfritt</small></span><input class="field-input" name="serviceName" maxlength="120" placeholder="F.eks. flytte steinheller"></label>' +
        '<label class="field-field"><span>Kort notat <small>valgfritt</small></span><textarea class="field-textarea" name="notes" maxlength="1000" placeholder="Det du vil huske etter telefonsamtalen"></textarea></label>' +
        '<p style="margin:0;color:var(--field-muted);font-size:11px">Bare kundenavn er nødvendig. Kundebekreftelse sendes når oppdraget er lagret på serveren, hvis kunden har e-post.</p></div>';
      bindCustomerPicker();
    } else if (type === "expense") {
      kicker.textContent = "Innkjøp";
      title.textContent = "Registrer utgift";
      save.textContent = "Lagre utgift";
      body.innerHTML = '<div class="field-form-grid">' + jobSelect(context.jobId) +
        '<div class="field-inline-two"><label class="field-field"><span>Beløp</span><input class="field-input" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required autofocus></label>' +
        '<label class="field-field"><span>Leverandør</span><input class="field-input" name="supplier" maxlength="160" placeholder="Valgfritt"></label></div>' +
        '<label class="field-field"><span>Hva kjøpte du?</span><input class="field-input" name="description" maxlength="500" required placeholder="F.eks. fugesand"></label>' +
        '<label class="field-field"><span>Kvittering <small>valgfritt</small></span><input class="field-input" name="receipt" type="file" accept="image/*"><small class="field-help">Velg et eksisterende bilde fra mobilen eller ta et nytt bilde.</small></label>' +
        '<label class="field-check"><input name="billable" type="checkbox" checked> Skal kunden belastes for dette</label></div>';
    } else if (type === "customer-note") {
      kicker.textContent = "Kundelogg";
      title.textContent = "Nytt kundenotat";
      save.textContent = "Lagre notat";
      body.innerHTML = '<div class="field-form-grid">' + customerPicker(context.customer || activeCustomer()) +
        '<label class="field-field"><span>Notat</span><textarea class="field-textarea" name="note" maxlength="2000" required autofocus placeholder="F.eks. ringte og ønsker at eg ser på porten"></textarea></label></div>';
      bindCustomerPicker();
    } else if (type === "job-note") {
      kicker.textContent = "Oppdragslogg";
      title.textContent = "Nytt jobbnotat";
      save.textContent = "Lagre notat";
      body.innerHTML = '<div class="field-form-grid">' + jobSelect(context.jobId) +
        '<label class="field-field"><span>Notat</span><textarea class="field-textarea" name="text" maxlength="2000" required autofocus placeholder="Hva skjedde eller hva må du huske?"></textarea></label></div>';
    } else if (type === "time") {
      kicker.textContent = "Tidslogg";
      title.textContent = "Legg til tid";
      save.textContent = "Lagre tid";
      body.innerHTML = '<div class="field-form-grid">' + jobSelect(context.jobId) +
        '<div class="field-inline-two"><label class="field-field"><span>Minutter</span><input class="field-input" name="minutes" type="number" min="1" max="1440" value="15" inputmode="numeric" required></label>' +
        '<label class="field-field"><span>Type</span><select class="field-select" name="category"><option value="work">Arbeid</option><option value="purchase">Innkjøp</option><option value="transport">Transport</option></select></label></div>' +
        '<label class="field-field"><span>Kommentar <small>valgfritt</small></span><input class="field-input" name="comment" maxlength="1000"></label>' +
        '<label class="field-check"><input name="billable" type="checkbox" checked> Fakturerbar tid</label></div>';
    } else if (type === "equipment") {
      kicker.textContent = "Maskin / utstyr";
      title.textContent = "Registrer utstyrsbruk";
      save.textContent = "Lagre utstyrsbruk";
      const options = state.equipmentRates.map((rate) =>
        '<option value="' + esc(rate.code) + '">' + esc(rate.name) + ' · ' + esc(fmtMoney(rate.defaultRate)) + '/t</option>'
      ).join("");
      const firstValue = state.equipmentRates.length ? state.equipmentRates[0].code : "__new__";
      body.innerHTML = '<div class="field-form-grid">' + jobSelect(context.jobId) +
        '<label class="field-field"><span>Utstyr</span><select id="equipmentRateCode" class="field-select" name="rateCode" required>' +
          options + '<option value="__new__"' + (state.equipmentRates.length ? "" : " selected") + '>+ Legg til nytt utstyr</option></select></label>' +
        '<div id="equipmentNewFields" class="field-form-grid" hidden>' +
          '<label class="field-field"><span>Navn på utstyr</span><input id="equipmentName" class="field-input" name="equipmentName" maxlength="120" placeholder="F.eks. Gressklipper"></label>' +
          '<label class="field-field"><span>Fast sats per time</span><input id="equipmentHourlyRate" class="field-input" name="equipmentHourlyRate" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="kr/time"></label>' +
        '</div>' +
        '<label class="field-field"><span>Brukstid i minutter</span><input id="equipmentMinutes" class="field-input" name="durationMinutes" type="number" min="1" max="10080" value="30" inputmode="numeric" required></label>' +
        '<div id="equipmentAmountPreview" class="field-equipment-preview">Velg utstyr og brukstid.</div>' +
        '<label class="field-field"><span>Notat <small>valgfritt</small></span><input class="field-input" name="note" maxlength="500" placeholder="F.eks. lånt gressklipper"></label>' +
        '<label class="field-check"><input name="billable" type="checkbox" checked> Skal med på kundens fakturagrunnlag</label></div>';
      el("equipmentRateCode").value = firstValue;
      bindEquipmentForm();
    } else if (type === "material") {
      kicker.textContent = "Forbruk";
      title.textContent = "Registrer materiale";
      save.textContent = "Lagre materiale";
      body.innerHTML = '<div class="field-form-grid">' + jobSelect(context.jobId) +
        '<label class="field-field"><span>Materiale</span><input class="field-input" name="item" maxlength="300" required autofocus placeholder="F.eks. fugesand 20 kg"></label>' +
        '<div class="field-inline-two"><label class="field-field"><span>Antall</span><input class="field-input" name="quantity" type="number" min="0.01" step="0.01" value="1" required></label>' +
        '<label class="field-field"><span>Enhet</span><input class="field-input" name="unit" value="stk" maxlength="40"></label></div>' +
        '<div class="field-inline-two"><label class="field-field"><span>Innkjøpspris/stk</span><input class="field-input" name="purchaseUnitPrice" type="number" min="0" step="0.01"></label>' +
        '<label class="field-field"><span>Kundepris/stk</span><input class="field-input" name="unitPrice" type="number" min="0" step="0.01"></label></div>' +
        '<label class="field-field"><span>Kommentar <small>valgfritt</small></span><input class="field-input" name="comment" maxlength="500"></label>' +
        '<label class="field-check"><input name="billable" type="checkbox" checked> Skal med på kundens fakturagrunnlag</label></div>';
    } else if (type === "override-work-order") {
      const order = context.workOrder;
      kicker.textContent = "ADMIN · OVERSTYR";
      title.textContent = customerName(order);
      save.hidden = true;
      const canRemove = !order.invoiceId && !["active", "paused"].includes(order.status);
      const canComplete = !["completed", "cancelled"].includes(order.status);
      body.innerHTML =
        '<div class="field-override-summary"><strong>' + esc(order.serviceName || "Oppdrag") + '</strong><span>' + esc(STATUS_LABEL[order.status] || order.status) + '</span></div>' +
        '<p class="field-override-help">Dette er admin-overstyring. Handlingene oppdaterer systemet med en gang og fjerner varsler når årsaken til varslet er borte.</p>' +
        '<div class="field-override-grid">' +
          '<a href="oppdrag.html?open=' + encodeURIComponent(order._id) + '&from=field" class="field-override-btn">Åpne oppdrag</a>' +
          (canComplete ? '<button type="button" class="field-override-btn" data-override-action="complete">Marker ferdig · skal faktureres</button>' : '') +
          (canComplete && !order.invoiceId ? '<button type="button" class="field-override-btn" data-override-action="complete-no-invoice">Marker ferdig · ingen faktura</button>' : '') +
          (order.status === "completed" && order.billingRequired !== false && !order.invoiceId ? '<button type="button" class="field-override-btn" data-override-action="no-invoice">Ingen faktura nødvendig</button>' : '') +
          (!order.invoiceId && !order.isTest ? '<button type="button" class="field-override-btn" data-override-action="test">Marker som test · fjern varsler</button>' : '') +
          (canRemove ? '<button type="button" class="field-override-btn danger" data-override-action="trash">Flytt til papirkurv</button>' : '') +
          (canRemove ? '<button type="button" class="field-override-btn danger" data-override-action="delete-test">Slett testoppdrag permanent</button>' : '') +
        '</div>';
      bindOverrideWorkOrderActions(order);
    }

    el("fieldModal").hidden = false;
    el("fieldModal").setAttribute("aria-hidden", "false");
    (body.querySelector("[autofocus]") || title).focus();
  }

  function selectedEquipmentRate() {
    const select = el("equipmentRateCode");
    if (!select || select.value === "__new__") return null;
    return state.equipmentRates.find((rate) => rate.code === select.value) || null;
  }

  function updateEquipmentPreview() {
    const select = el("equipmentRateCode");
    const newFields = el("equipmentNewFields");
    const nameInput = el("equipmentName");
    const rateInput = el("equipmentHourlyRate");
    const minutesInput = el("equipmentMinutes");
    const preview = el("equipmentAmountPreview");
    if (!select || !preview) return;

    const isNew = select.value === "__new__";
    if (newFields) newFields.hidden = !isNew;
    if (nameInput) nameInput.required = isNew;
    if (rateInput) rateInput.required = isNew;

    const rate = isNew ? Number(rateInput?.value || 0) : Number(selectedEquipmentRate()?.defaultRate || 0);
    const minutes = Number(minutesInput?.value || 0);
    if (!(rate > 0) || !(minutes > 0)) {
      preview.textContent = isNew ? "Skriv inn sats og brukstid." : "Velg utstyr og brukstid.";
      return;
    }
    const amount = Math.round(((minutes * rate) / 60 + Number.EPSILON) * 100) / 100;
    preview.textContent = minutes + " min × " + fmtMoney(rate) + "/t = " + fmtMoney(amount);
  }

  function bindEquipmentForm() {
    const select = el("equipmentRateCode");
    const rate = el("equipmentHourlyRate");
    const minutes = el("equipmentMinutes");
    select?.addEventListener("change", updateEquipmentPreview);
    rate?.addEventListener("input", updateEquipmentPreview);
    minutes?.addEventListener("input", updateEquipmentPreview);
    updateEquipmentPreview();
  }

  async function runOverrideAction(order, action) {
    if (state.busy || navigator.onLine === false) {
      if (navigator.onLine === false) setStatus("Admin-overstyring krever nett.", "error");
      return;
    }

    const name = customerName(order);
    let confirmText = "";
    if (action === "complete") confirmText = "Markere oppdraget for " + name + " som FERDIG?\n\nDet skal fortsatt faktureres.";
    if (action === "complete-no-invoice") confirmText = "Markere oppdraget som FERDIG og samtidig registrere at INGEN FAKTURA skal lages?";
    if (action === "no-invoice") confirmText = "Fjerne fakturabehovet for dette oppdraget?\n\nBruk dette bare når oppdraget faktisk ikke skal faktureres.";
    if (action === "test") confirmText = "Markere dette som TESTOPPDRAG?\n\nDet forsvinner fra varslinger, økonomioversikt og AI.";
    if (action === "trash") confirmText = "Flytte dette oppdraget til papirkurven?\n\nKunden beholdes, og oppdraget kan gjenopprettes.";
    if (action === "delete-test") confirmText = "Slette dette TESTOPPDRAGET permanent?\n\nDette kan ikke angres. Kunden beholdes.";
    if (!window.confirm(confirmText)) return;

    state.busy = true;
    const errorEl = el("fieldFormError");
    errorEl.textContent = "";
    try {
      const id = encodeURIComponent(order._id);
      if (action === "complete" || action === "complete-no-invoice") {
        await api("/admin/work-orders/" + id + "/admin-override", {
          method: "POST",
          body: JSON.stringify({ action: "complete", reason: "Ferdigstilt fra Feltadmin-overstyring" }),
        });
        if (action === "complete-no-invoice") {
          await api("/admin/work-orders/" + id + "/admin-override", {
            method: "POST",
            body: JSON.stringify({ action: "no_invoice", reason: "Ingen faktura valgt fra Feltadmin-overstyring" }),
          });
        }
      } else if (action === "no-invoice") {
        await api("/admin/work-orders/" + id + "/admin-override", {
          method: "POST",
          body: JSON.stringify({ action: "no_invoice", reason: "Ingen faktura valgt fra Feltadmin-overstyring" }),
        });
      } else if (action === "test") {
        await api("/admin/work-orders/" + id + "/test", {
          method: "POST",
          body: JSON.stringify({ isTest: true }),
        });
      } else if (action === "trash") {
        await api("/admin/work-orders/" + id + "/trash", {
          method: "POST",
          body: JSON.stringify({ reason: "Ryddet bort fra Feltadmin-overstyring" }),
        });
      } else if (action === "delete-test") {
        await api("/admin/work-orders/" + id + "/test", {
          method: "POST",
          body: JSON.stringify({ isTest: true }),
        });
        await api("/admin/work-orders/" + id + "/trash", {
          method: "POST",
          body: JSON.stringify({ reason: "Testoppdrag slettes permanent fra Feltadmin" }),
        });
        await api("/admin/work-orders/" + id + "/permanent", {
          method: "DELETE",
          body: JSON.stringify({ confirmation: "SLETT" }),
        });
      }
      closeModal();
      await loadField(false);
      setStatus(action === "delete-test" ? "Testoppdraget er slettet permanent." : "Oppdraget er oppdatert. Varsellisten er ryddet.", "success");
    } catch (error) {
      errorEl.textContent = error.message || "Kunne ikke overstyre oppdraget.";
    } finally {
      state.busy = false;
    }
  }

  function bindOverrideWorkOrderActions(order) {
    const body = el("fieldFormBody");
    body.querySelectorAll("[data-override-action]").forEach((button) => {
      button.addEventListener("click", () => runOverrideAction(order, button.dataset.overrideAction));
    });
  }

  function dismissModal() {
    if (state.busy) return;
    if (state.modalDraftDirty && !window.confirm("Registreringen er ikke lagret. Vil du forkaste det du har fylt inn?")) return;
    closeModal();
  }

  function closeModal() {
    el("fieldModal").hidden = true;
    el("fieldModal").setAttribute("aria-hidden", "true");
    state.modalType = "";
    state.modalContext = {};
    state.selectedCustomer = null;
    el("fieldForm").reset();
    state.modalDraftDirty = false;
    restorePopupFocus();
  }

  function activeCustomer() {
    const job = state.home?.activeWorkOrder || state.home?.ongoingProject;
    if (!job?.customerId) return null;
    return {
      _id: job.customerId,
      name: job.customerSnapshot?.name || "",
      phone: job.customerSnapshot?.phone || "",
      address: job.customerSnapshot?.address || "",
    };
  }

  function fileData(file) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve("");
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Kunne ikke lese kvitteringen."));
      reader.readAsDataURL(file);
    });
  }

  async function submitFieldForm(event) {
    event.preventDefault();
    if (state.busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const save = el("fieldFormSave");
    const errorEl = el("fieldFormError");
    errorEl.textContent = "";
    state.busy = true;
    save.disabled = true;
    const old = save.textContent;
    save.textContent = "Lagrer…";

    try {
      let result = null;
      let successText = "";

      if (state.modalType === "new-job") {
        const name = String(data.get("customerName") || "").trim();
        if (!name) throw new Error("Skriv kundenavn.");
        const serviceName = String(data.get("serviceName") || "").trim()
          || state.defaultService?.name
          || "Diverse arbeid";
        const hourlyRate = Number(state.defaultService?.price || 650);
        let resolvedCustomer = state.selectedCustomer;
        const email = String(data.get("customerEmail") || "").trim();
        const phone = String(data.get("customerPhone") || "").trim();
        const address = String(data.get("customerAddress") || "").trim();

        if (!resolvedCustomer?._id && !email && !phone && navigator.onLine !== false) {
          try {
            const lookup = await api("/admin/customers?q=" + encodeURIComponent(name) + "&limit=8");
            const exact = (lookup.customers || []).filter((customer) =>
              String(customer.name || "").trim().toLocaleLowerCase("nb-NO") === name.toLocaleLowerCase("nb-NO")
            );
            if (exact.length === 1) resolvedCustomer = exact[0];
            if (exact.length > 1) throw new Error("Det finnes flere kunder med dette navnet. Velg riktig kunde fra forslagene.");
          } catch (error) {
            if (!retryableMutationError(error)) throw error;
          }
        }

        const id = operationId("job");
        const payload = {
          operationId: id,
          sendCustomerConfirmation: true,
          jobDate: osloToday(),
          serviceName,
          hourlyRate: hourlyRate > 0 ? hourlyRate : 650,
          pricingMode: "hourly",
          notes: String(data.get("notes") || "").trim(),
          ...(resolvedCustomer?._id
            ? { customerId: resolvedCustomer._id }
            : { customer: { name, email, phone, address } }),
        };
        result = await submitMutation({
          id,
          type: "new-job",
          label: "Nytt oppdrag · " + name,
          endpoint: "/admin/work-orders",
          body: payload,
        });
        successText = "Oppdraget er lagret i køen. " + (({sent:"E-postbekreftelse sendt.",missing_email:"Kunden mangler e-post. Ingen bekreftelse sendt.",failed:"E-post mislyktes.",sending:"E-postlevering ikke avklart.",unknown:"E-postlevering ikke avklart.",pending:"E-postbekreftelse venter."})[result?.data?.workOrder?.customerConfirmation?.status] || "E-poststatus ikke bekreftet.");
      } else if (state.modalType === "expense") {
        const jobId = String(data.get("jobId") || "");
        if (!jobId) throw new Error("Velg oppdrag.");
        const receipt = form.querySelector('input[name="receipt"]')?.files?.[0];
        const id = operationId("expense");
        const payload = {
          operationId: id,
          amount: Number(data.get("amount")),
          description: String(data.get("description") || "").trim(),
          supplier: String(data.get("supplier") || "").trim(),
          billable: data.get("billable") === "on",
          receiptImage: receipt ? await fileData(receipt) : "",
        };
        result = await submitMutation({
          id,
          type: "expense",
          label: "Utgift · " + (payload.description || fmtMoney(payload.amount)),
          endpoint: "/admin/work-orders/" + encodeURIComponent(jobId) + "/expenses",
          body: payload,
        });
        successText = "Utgiften er registrert på oppdraget.";
      } else if (state.modalType === "customer-note") {
        if (!state.selectedCustomer?._id) throw new Error("Velg ein eksisterende kunde før notatet lagres.");
        const id = operationId("customer-note");
        const textValue = String(data.get("note") || "").trim();
        result = await submitMutation({
          id,
          type: "customer-note",
          label: "Kundenotat · " + state.selectedCustomer.name,
          endpoint: "/admin/customers/" + encodeURIComponent(state.selectedCustomer._id) + "/notes",
          body: { operationId: id, text: textValue },
        });
        successText = "Kundenotatet er lagret.";
      } else if (state.modalType === "job-note") {
        const jobId = String(data.get("jobId") || "");
        if (!jobId) throw new Error("Velg oppdrag.");
        const id = operationId("note");
        const payload = { operationId: id, text: String(data.get("text") || "").trim() };
        result = await submitMutation({
          id,
          type: "job-note",
          label: "Jobbnotat",
          endpoint: "/admin/work-orders/" + encodeURIComponent(jobId) + "/notes",
          body: payload,
        });
        successText = "Notatet er lagt i oppdragsloggen.";
      } else if (state.modalType === "time") {
        const jobId = String(data.get("jobId") || "");
        if (!jobId) throw new Error("Velg oppdrag.");
        const minutes = Number(data.get("minutes"));
        if (!Number.isFinite(minutes) || minutes <= 0) throw new Error("Skriv antall minutter.");
        const id = operationId("time");
        const payload = {
          operationId: id,
          startedAt: new Date(Date.now() - minutes * 60_000).toISOString(),
          durationMinutes: minutes,
          category: String(data.get("category") || "work"),
          comment: String(data.get("comment") || "").trim(),
          billable: data.get("billable") === "on",
        };
        result = await submitMutation({
          id,
          type: "time",
          label: "Tid · " + minutes + " min",
          endpoint: "/admin/work-orders/" + encodeURIComponent(jobId) + "/time-entries",
          body: payload,
        });
        successText = "Tiden er registrert.";
      } else if (state.modalType === "equipment") {
        const jobId = String(data.get("jobId") || "");
        if (!jobId) throw new Error("Velg oppdrag.");
        const minutes = Number(data.get("durationMinutes"));
        if (!Number.isFinite(minutes) || minutes <= 0) throw new Error("Skriv brukstid i minutter.");

        let rate = selectedEquipmentRate();
        if (String(data.get("rateCode") || "") === "__new__") {
          if (navigator.onLine === false) throw new Error("Nytt utstyr må opprettes mens du har nett. Eksisterende utstyr kan registreres offline.");
          const name = String(data.get("equipmentName") || "").trim();
          const hourlyRate = Number(data.get("equipmentHourlyRate"));
          if (!name) throw new Error("Skriv navn på utstyret.");
          if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) throw new Error("Skriv fast sats per time.");
          const created = await api("/admin/rates/equipment", {
            method: "POST",
            body: JSON.stringify({ name, defaultRate: hourlyRate }),
          });
          rate = created.rate;
          state.equipmentRates = [
            ...state.equipmentRates.filter((item) => item.code !== rate.code),
            rate,
          ].sort((a, b) => String(a.name).localeCompare(String(b.name), "nb"));
          await cacheSet("equipment-rates", state.equipmentRates);
        }
        if (!rate?.code || !(Number(rate.defaultRate) > 0)) throw new Error("Velg en gyldig utstyrssats.");

        const id = operationId("equipment");
        const amount = Math.round(((minutes * Number(rate.defaultRate)) / 60 + Number.EPSILON) * 100) / 100;
        const payload = {
          operationId: id,
          rateCode: rate.code,
          durationMinutes: minutes,
          hourlyRateSnapshot: Number(rate.defaultRate),
          note: String(data.get("note") || "").trim(),
          billable: data.get("billable") === "on",
        };
        result = await submitMutation({
          id,
          type: "equipment",
          label: "Utstyr · " + rate.name + " · " + minutes + " min",
          endpoint: "/admin/work-orders/" + encodeURIComponent(jobId) + "/equipment",
          body: payload,
        });
        successText = rate.name + " er registrert: " + minutes + " min · " + fmtMoney(amount) + ".";
      } else if (state.modalType === "material") {
        const jobId = String(data.get("jobId") || "");
        if (!jobId) throw new Error("Velg oppdrag.");
        const id = operationId("material");
        const payload = {
          operationId: id,
          item: String(data.get("item") || "").trim(),
          quantity: Number(data.get("quantity") || 1),
          unit: String(data.get("unit") || "stk").trim(),
          purchaseUnitPrice: data.get("purchaseUnitPrice") ? Number(data.get("purchaseUnitPrice")) : null,
          unitPrice: data.get("unitPrice") ? Number(data.get("unitPrice")) : null,
          comment: String(data.get("comment") || "").trim(),
          billable: data.get("billable") === "on",
        };
        result = await submitMutation({
          id,
          type: "material",
          label: "Materiale · " + (payload.item || "registrering"),
          endpoint: "/admin/work-orders/" + encodeURIComponent(jobId) + "/materials",
          body: payload,
        });
        successText = "Materialet er registrert.";
      }

      closeModal();
      if (result?.queued) {
        setStatus("Lagret på telefonen – venter på synk.", "success");
        if (offline?.summary) renderSyncSummary(await offline.summary());
      } else {
        setStatus(successText || "Registreringen er lagret.", "success");
        await Promise.allSettled([loadField(false), loadCustomers(el("customerSearch").value.trim())]);
      }
    } catch (error) {
      errorEl.textContent = error.message;
    } finally {
      state.busy = false;
      save.disabled = false;
      save.textContent = old;
    }
  }

  async function jobAction(id, action) {
    if (state.busy) return;
    if (navigator.onLine === false) {
      setStatus("START/PAUSE/FORTSETT krever nett for sikker tidsføring. Andre feltregistreringer lagres offline.", "error");
      return;
    }
    state.busy = true;
    setStatus(action === "pause" ? "Pauser arbeid…" : action === "stop" ? "Avslutter økta…" : "Starter arbeid…");
    try {
      await api("/admin/work-orders/" + encodeURIComponent(id) + "/action", {
        method: "POST",
        body: JSON.stringify({ action, sessionType: "work" }),
      });
      await loadField(false);
      setStatus(action === "pause" ? "Arbeidet er pauset." : action === "stop" ? "Arbeidsøkta er avsluttet." : "Arbeidstida går.", "success");
    } catch (error) {
      setStatus(error.message, "error");
    } finally {
      state.busy = false;
    }
  }

  function requestSafeJobAction(button) {
    const action = button.dataset.jobAction;
    if (["start", "resume"].includes(action)) {
      const confirmed = window.confirm("Ønsker du å starte en ny arbeidsøkt?");
      if (!confirmed) return;
    }
    jobAction(button.dataset.id, action);
  }

  function bindDynamic(root = document) {
    root.querySelectorAll("[data-open]").forEach((button) => {
      if (button.dataset.fieldBound) return;
      button.dataset.fieldBound = "1";
      button.addEventListener("click", () => openModal(button.dataset.open, { jobId: button.dataset.jobId || "" }, button));
    });
    root.querySelectorAll("[data-job-action]").forEach((button) => {
      if (button.dataset.fieldBound) return;
      button.dataset.fieldBound = "1";
      button.addEventListener("click", () => requestSafeJobAction(button));
    });
    root.querySelectorAll("[data-field-quick-register]").forEach((button) => {
      if (button.dataset.fieldBound) return;
      button.dataset.fieldBound = "1";
      button.addEventListener("click", showActionSheet);
    });
  }

  function updateTimers() {
    document.querySelectorAll("[data-live-job]").forEach((node) => {
      const job = uniqueOpenJobs().find((item) => String(item._id) === String(node.dataset.liveJob));
      if (!job) return;
      node.textContent = fmtDuration(node.dataset.mode === "session" ? currentSessionSeconds(job) : currentSeconds(job));
    });
  }

  document.querySelectorAll("[data-nav]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.nav)));
  el("fieldPlusBtn").addEventListener("click", showActionSheet);
  el("closeActionSheet").addEventListener("click", () => closeActionSheet());
  el("fieldSheetBackdrop").addEventListener("click", () => closeActionSheet());
  el("closeFieldModal").addEventListener("click", dismissModal);
  document.querySelectorAll("[data-close-modal]").forEach((node) => node.addEventListener("click", dismissModal));
  document.addEventListener("keydown", handlePopupKeys);
  el("fieldForm").addEventListener("submit", submitFieldForm);
  for (const event of ["input", "change"]) el("fieldForm").addEventListener(event, () => { state.modalDraftDirty = true; });
  el("refreshFieldBtn").addEventListener("click", async () => {
    await flushOfflineQueue({ refresh: false });
    await loadField(true);
  });
  el("jobSearch").addEventListener("input", renderJobs);
  el("customerSearch").addEventListener("input", () => {
    clearTimeout(state.customerSearchTimer);
    state.customerSearchTimer = setTimeout(() => loadCustomers(el("customerSearch").value.trim()), 220);
  });
  el("fieldSyncBadge")?.addEventListener("click", openSyncModal);
  el("closeFieldSync")?.addEventListener("click", closeSyncModal);
  document.querySelectorAll("[data-close-sync]").forEach((node) => node.addEventListener("click", closeSyncModal));
  el("fieldSyncNowBtn")?.addEventListener("click", async () => {
    setStatus("Synkroniserer lagrede feltregistreringer…");
    await flushOfflineQueue();
    setStatus(state.syncSummary.total ? "Noen registreringer venter fortsatt." : "Alt er synkronisert.", state.syncSummary.error ? "error" : "success");
    renderSyncItems();
  });
  el("fieldSyncRetryBtn")?.addEventListener("click", async () => {
    if (!offline?.supported?.() || navigator.onLine === false) return;
    await offline.retryErrors();
    await flushOfflineQueue();
    renderSyncItems();
  });
  el("fullAdminLink").addEventListener("click", () => localStorage.setItem("sorgulen_admin_mode", "full"));

  window.addEventListener("online", async () => {
    if (offline?.summary) renderSyncSummary(await offline.summary());
    setStatus("Nettet er tilbake – synkroniserer feltregistreringer…");
    await flushOfflineQueue();
    await loadFieldBoard();
    if (!state.syncSummary.total) setStatus("Feltregistreringar er synkroniserte.", "success");
  });
  window.addEventListener("offline", async () => {
    if (offline?.summary) renderSyncSummary(await offline.summary());
    state.boardFresh = false;
    state.homeFresh = false;
    renderFieldBoard();
    setStatus("Frakoblet – nye registreringer lagres på telefonen.");
  });

  localStorage.setItem("sorgulen_admin_mode", "field");
  bindDynamic(document);
  if (offline?.onChange) offline.onChange(renderSyncSummary);
  Promise.all([loadServices(), loadEquipmentRates(), loadCustomers(""), loadField(true)])
    .then(() => flushOfflineQueue())
    .catch((error) => setStatus(error.message, "error"));
  // Newly received orders appear without a manual refresh while the app is open.
  // A foreground return also refreshes immediately (iOS may suspend intervals).
  function refreshOnReturn() {
    if (!state.busy && !state.modalType && state.currentView === "today") void loadField(false);
    else void loadFieldBoard();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshOnReturn();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) refreshOnReturn();
  });
  setInterval(() => {
    if (document.visibilityState !== "hidden") void loadFieldBoard();
  }, 30_000);
  setInterval(updateTimers, 1000);
  setInterval(() => flushOfflineQueue(), 30_000);
})();
