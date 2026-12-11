(() => {
  "use strict";
  const API_BASE = (window.CONFIG && window.CONFIG.API_BASE_URL) || "https://sorgulen-backend-2.onrender.com/api";
  const KEY_STORAGE = "sorgulen_admin_key";

  const content = document.getElementById("invContent");
  const summary = document.getElementById("invSummary");
  const controls = document.getElementById("invControls");
  const search = document.getElementById("invSearch");
  const count = document.getElementById("invCount");
  const refreshBtn = document.getElementById("refreshBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  const newInvoiceBtn = document.getElementById("newInvoiceBtn");
  const filterButtons = Array.from(controls.querySelectorAll("[data-inv-filter]"));
  let invoices = [];
  let filter = "all";

  function getAdminKey() {
    let key = localStorage.getItem(KEY_STORAGE) || "";
    if (!key) {
      key = prompt("Skriv inn admin-nøkkel:") || "";
      if (key) localStorage.setItem(KEY_STORAGE, key.trim());
    }
    return key.trim();
  }

  function headers() {
    return { "Content-Type": "application/json", "x-admin-key": getAdminKey() };
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  const statusLabels = { draft: "Utkast", issued: "Utstedt", sent: "Sendt", paid: "Betalt", credited: "Kreditert" };
  const osloDateFormatter = new Intl.DateTimeFormat("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Oslo",
  });
  const moneyFormatter = new Intl.NumberFormat("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function osloDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const parts = Object.fromEntries(osloDateFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function renderDate(value) {
    const key = osloDate(value);
    return key ? `<time datetime="${key}">${key.split("-").reverse().join(".")}</time>` : "–";
  }

  function fmtMoney(value) {
    const amount = Number(value);
    return moneyFormatter.format(Number.isFinite(amount) ? amount : 0);
  }

  // Issued and sent invoice states stay unchanged. Forfalt is a follow-up
  // indicator, based on the Oslo calendar date (not time of day or sync state).
  const isOpen = (inv) => ["issued", "sent"].includes(inv.status) && !inv.isCreditNote;
  const outstandingFor = (inv) => {
    const ore = inv.fiken?.outstandingBalanceOre;
    return ore != null ? Number(ore) / 100 || 0 : Number(inv.amount) || 0;
  };
  const isOverdue = (inv, today) => {
    const due = osloDate(inv.dueDate);
    return isOpen(inv) && outstandingFor(inv) > 0 && !!due && due < today;
  };

  function syncBadge(inv) {
    if (inv.status === "draft") return "–";
    const state = inv.fiken?.syncStatus;
    if (state === "synced" && inv.fiken?.saleId) return '<span class="invoice-sync is-synced">Synkronisert</span>';
    if (state === "error") return '<span class="invoice-sync is-warning">Synkfeil</span>';
    if (state === "manual_required") return '<span class="invoice-sync is-warning">Må kontrolleres</span>';
    if (state === "pending") return '<span class="invoice-sync">Venter på synk</span>';
    return '<span class="invoice-sync">Ikke koblet</span>';
  }

  function stats(today) {
    const open = invoices.filter(isOpen);
    const metrics = [
      [`${fmtMoney(open.reduce((total, inv) => total + outstandingFor(inv), 0))} kr`, "Utestående"],
      [invoices.filter((inv) => isOverdue(inv, today)).length, "Forfalte"],
      [open.filter((inv) => inv.status === "issued").length, "Utstedt, ikke sendt"],
      [open.filter((inv) => inv.status === "sent").length, "Sendt, betaling ikke registrert"],
      [invoices.filter((inv) => inv.status === "draft").length, "Utkast"],
      [invoices.filter((inv) => inv.status === "paid" && !inv.isCreditNote).length, "Betalt"],
    ];
    summary.innerHTML = metrics.map(([amount, label]) =>
      `<div class="invoice-overview-stat"><strong>${amount}</strong><span>${label}</span></div>`).join("");
  }

  function matchesFilter(inv, today) {
    if (filter === "overdue") return isOverdue(inv, today);
    if (filter === "open") return isOpen(inv) && outstandingFor(inv) > 0;
    if (filter === "paid") return inv.status === "paid" && !inv.isCreditNote;
    if (filter === "draft") return inv.status === "draft";
    return true;
  }

  const normalizeSearch = (v) => String(v ?? "").toLocaleLowerCase("nb-NO").replace(/^#/, "");
  function render() {
    const today = osloDate(new Date());
    stats(today);
    const terms = search.value.trim().split(/\s+/).filter(Boolean).map(normalizeSearch);
    const visible = invoices.filter((inv) => {
      const searchable = [inv.customerName, inv.invoiceNumber, inv.sourceRef].map(normalizeSearch).join(" ");
      return matchesFilter(inv, today) && terms.every((term) => searchable.includes(term));
    });
    count.textContent = `${visible.length} av ${invoices.length} dokumenter`;
    if (!visible.length) {
      content.innerHTML = invoices.length
        ? '<p class="invoice-overview-empty">Ingen treff. Prøv et annet søk eller statusfilter.</p>'
        : '<p class="invoice-overview-empty">Ingen fakturaer ennå. Velg «Ny faktura» for å lage den første.</p>';
      return;
    }

    const cell = (area, label, html) => `<td role="cell" class="inv-cell-${area}"><span class="inv-cell-label" aria-hidden="true">${label}</span>${html}</td>`;
    const rows = visible.map((inv) => {
      const doc = inv.invoiceNumber
        ? `${inv.isCreditNote ? "Kreditnota " : "#"}${escapeHtml(inv.invoiceNumber)}`
        : (inv.isCreditNote ? "Kreditutkast" : "Utkast");
      const customer = escapeHtml(inv.customerName || "Ukjent kunde");
      const ref = inv.sourceRef ? ` · Ref. #${escapeHtml(inv.sourceRef)}` : (inv.sourceType === "manual" ? " · Manuell" : "");
      const knownStatus = Object.hasOwn(statusLabels, inv.status);
      const statusBadge = `<span class="inv-badge${knownStatus ? ` badge-${inv.status}` : ""}">${escapeHtml(knownStatus ? statusLabels[inv.status] : "Ukjent status")}</span>`;
      const overdue = isOverdue(inv, today);
      const href = `faktura-detalj.html?id=${encodeURIComponent(inv._id ?? "")}`;
      return `<tr role="row">
        ${cell("doc", "Dokument", `<strong>${customer}</strong><span class="invoice-document-meta">${doc}${ref}</span>`)}
        ${cell("issued", "Dato", renderDate(inv.issuedAt || inv.createdAt))}
        ${cell("due", "Forfall", `<span class="${overdue ? "invoice-due-overdue" : ""}">${renderDate(inv.dueDate)}</span>`)}
        ${cell("amount", "Beløp", `<strong>${fmtMoney(inv.amount)} kr</strong>`)}
        ${cell("status", "Status", `<span class="invoice-status-badges">${overdue ? '<span class="inv-badge invoice-overdue">Forfalt</span>' : ''}${statusBadge}</span>`)}
        ${cell("sync", "Fiken-synk", syncBadge(inv))}
        ${cell("action", "Detaljer", inv._id ? `<a href="${href}" aria-label="Åpne ${doc}, ${customer}">Åpne<span aria-hidden="true"> →</span></a>` : "–")}
      </tr>`;
    }).join("");

    content.innerHTML = `<table class="invoice-overview-table" role="table" aria-label="Fakturaer">
      <thead role="rowgroup"><tr role="row">
        <th role="columnheader" scope="col">Kunde / dokument</th><th role="columnheader" scope="col">Dato</th>
        <th role="columnheader" scope="col">Forfall</th><th role="columnheader" scope="col">Beløp</th>
        <th role="columnheader" scope="col">Status</th><th role="columnheader" scope="col">Fiken-synk</th><th role="columnheader" scope="col">Detaljer</th>
      </tr></thead>
      <tbody role="rowgroup">${rows}</tbody>
    </table>`;
  }

  async function load() {
    refreshBtn.disabled = true;
    controls.hidden = true;
    content.setAttribute("aria-busy", "true");
    content.innerHTML = '<p class="invoice-overview-empty">Laster fakturaer…</p>';
    try {
      const res = await fetch(`${API_BASE}/invoices`, { headers: headers() });
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem(KEY_STORAGE);
        throw new Error("Feil admin-nøkkel. Last siden på nytt og prøv igjen.");
      }
      if (!res.ok) throw new Error("Kunne ikke hente fakturaer. Prøv å oppdatere.");
      const data = await res.json();
      invoices = Array.isArray(data.invoices) ? data.invoices : [];
      controls.hidden = !invoices.length;
      render();
    } catch (err) {
      summary.replaceChildren();
      content.innerHTML = `<p class="invoice-overview-empty" role="alert">${escapeHtml(err.message || "Noe gikk galt")}</p>`;
    } finally {
      refreshBtn.disabled = false;
      content.removeAttribute("aria-busy");
    }
  }

  search.addEventListener("input", render);
  filterButtons.forEach((button) => button.addEventListener("click", () => {
    filter = button.dataset.invFilter;
    filterButtons.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    render();
  }));
  refreshBtn.addEventListener("click", load);
  newInvoiceBtn.addEventListener("click", () => { window.location.href = "faktura-ny.html"; });
  if (logoutBtn) logoutBtn.addEventListener("click", (e) => {
    e.preventDefault();
    localStorage.removeItem(KEY_STORAGE);
    window.location.href = "login.html";
  });
  load();
})();
