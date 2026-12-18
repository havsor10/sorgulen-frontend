(() => {
  "use strict";

  function boot() {
    if (window.SorgulenOperations) return;
    const API = (window.CONFIG && window.CONFIG.API_BASE_URL) || "https://sorgulen-backend-2.onrender.com/api";
    const KEY = "sorgulen_admin_key";
    const state = { modalMode: null, currentOrderId: new URLSearchParams(location.search).get("open") || null, currentOrder: null };

    const esc = (value) => String(value ?? "")
      .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
    const money = (value) => new Intl.NumberFormat("no-NO", { style: "currency", currency: "NOK", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(value) || 0);
    const dateValue = (value) => {
      if (!value) return "";
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return "";
      const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
      return local.toISOString().slice(0, 10);
    };
    const today = () => {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
      const get = (type) => parts.find((part) => part.type === type)?.value || "";
      return `${get("year")}-${get("month")}-${get("day")}`;
    };
    const osloClock = (value = new Date()) => {
      const date = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(date.getTime())) return "";
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Oslo",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(date);
      const get = (type) => parts.find((part) => part.type === type)?.value || "";
      return `${get("hour")}:${get("minute")}`;
    };
    const grossIntervalSeconds = (entry) => {
      const explicit = Number(entry?.durationSeconds);
      if (entry?.source === "manual" && explicit > 0) return Math.floor(explicit);
      const start = new Date(entry?.startedAt).getTime();
      const end = entry?.endedAt ? new Date(entry.endedAt).getTime() : Date.now();
      return Number.isFinite(start) && Number.isFinite(end) && end >= start ? Math.floor((end - start) / 1000) : 0;
    };
    const intervalSeconds = (entry) => Math.max(0, grossIntervalSeconds(entry) - Math.max(0, Number(entry?.breakMinutes || 0)) * 60);
    const durationText = (seconds) => {
      const total = Math.max(0, Math.floor(Number(seconds) || 0));
      const hours = Math.floor(total / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      if (hours && minutes) return `${hours} t ${minutes} min`;
      if (hours) return `${hours} t`;
      return `${minutes} min`;
    };
    const categoryName = (value) => value === "purchase" ? "Innkjøp" : value === "transport" ? "Transport" : "Arbeid";

    async function api(path, options = {}) {
      const response = await fetch(`${API}${path}`, {
        ...options,
        headers: { "Content-Type": "application/json", "x-admin-key": localStorage.getItem(KEY) || "", ...(options.headers || {}) },
      });
      const data = await response.json().catch(() => null);
      if (response.status === 401 || response.status === 403) {
        localStorage.removeItem(KEY);
        location.href = "login.html";
        throw new Error("Logg inn på nytt");
      }
      if (!response.ok) throw Object.assign(new Error(data?.error || `API-feil ${response.status}`), { status: response.status, data });
      return data;
    }

    const modal = document.createElement("div");
    modal.className = "operation-modal";
    modal.hidden = true;
    modal.innerHTML = '<div class="operation-sheet" id="operationSheet"></div>';
    document.body.appendChild(modal);
    const sheet = modal.querySelector("#operationSheet");

    function closeModal() {
      modal.hidden = true;
      state.modalMode = null;
      state.currentOrder = null;
      document.body.classList.remove("modal-open");
      sheet.onclick = null;
      sheet.innerHTML = "";
    }
    modal.addEventListener("click", (event) => { if (event.target === modal) closeModal(); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !modal.hidden) closeModal(); });

    function showModal({ title, subtitle = "", wide = false, body = "" }) {
      modal.hidden = false;
      document.body.classList.add("modal-open");
      sheet.onclick = null;
      sheet.className = `operation-sheet${wide ? " operation-sheet-wide" : ""}`;
      sheet.innerHTML = `<div class="operation-head"><div><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ""}</div><button type="button" class="admin-icon-button" data-operation-close aria-label="Lukk">×</button></div>${body}`;
      sheet.querySelector("[data-operation-close]").addEventListener("click", closeModal);
    }

    async function getOrder(orderId) {
      const data = await api(`/admin/work-orders/${encodeURIComponent(orderId)}`);
      return data.workOrder;
    }

    function registrationEndpoint(kind) {
      return ({ time: "time", expense: "expenses", equipment: "equipment", material: "materials", note: "notes" })[kind] || "";
    }

    function projectRegistrationsLocked(order) {
      return order?.billingLocks?.projectLocked === true;
    }

    function registrationBillingLock(order, kind, entryId) {
      if (!entryId) return null;
      return order?.billingLocks?.entries?.[`${kind}:${entryId}`] || null;
    }

    function billingLockMessage(lock, fallback = "Oppdraget er låst av en utstedt sluttfaktura.") {
      if (!lock) return fallback;
      return lock.invoiceNumber
        ? `Registreringen er låst fordi den inngår i faktura ${lock.invoiceNumber}.`
        : "Registreringen er låst fordi den inngår i en utstedt faktura.";
    }

    function assertRegistrationEditable(order, kind = "", entryId = "") {
      const lock = registrationBillingLock(order, kind, entryId);
      if (projectRegistrationsLocked(order) || lock?.locked) {
        throw new Error(billingLockMessage(lock));
      }
    }

    async function deleteExistingRegistration({ kind, orderId, entryId, label = "registreringen" }) {
      const endpoint = registrationEndpoint(kind);
      if (!endpoint || !orderId || !entryId) throw new Error("Registreringen kunne ikke identifiseres.");
      const order = await getOrder(orderId);
      assertRegistrationEditable(order, kind, entryId);
      if (!confirm(`Slette ${label}? Denne endringen lagres med en gang.`)) return false;
      await api(`/admin/operations/work-orders/${encodeURIComponent(orderId)}/${endpoint}/${encodeURIComponent(entryId)}`, { method: "DELETE" });
      closeModal();
      await window.SorgulenAdminShell?.refreshBadges?.();
      location.reload();
      return true;
    }

    function timeFormMarkup({ orderId = "", customerId = "", entry = null, rate = 850 } = {}) {
      const seconds = entry ? grossIntervalSeconds(entry) : 0;
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const workDate = entry?.workDate || dateValue(entry?.startedAt) || today();
      const startTime = entry?.startedAt ? osloClock(entry.startedAt) : osloClock();
      const selectedRate = Number(entry?.hourlyRateSnapshot ?? rate ?? 850) || 850;
      return `<form id="operationTimeForm" data-order-id="${esc(orderId)}" data-customer-id="${esc(customerId)}" data-entry-id="${esc(entry?.entryId || "")}">
        <div class="operation-grid">
          <div class="operation-field"><label for="opWorkDate">Dato</label><input id="opWorkDate" name="workDate" type="date" value="${esc(workDate)}" required></div>
          <div class="operation-field"><label for="opStartTime">Starttid</label><input id="opStartTime" name="startTime" type="time" value="${esc(startTime)}" ${entry?.source === "timer" ? "disabled" : ""} required></div>
          <div class="operation-field"><label for="opCategory">Type</label><select id="opCategory" name="category"><option value="work" ${entry?.category === "work" || !entry ? "selected" : ""}>Arbeid</option><option value="purchase" ${entry?.category === "purchase" ? "selected" : ""}>Innkjøp</option><option value="transport" ${entry?.category === "transport" ? "selected" : ""}>Transport</option></select></div>
          <div class="operation-field wide"><label for="opDescription">Hva gjorde du?</label><input id="opDescription" name="description" maxlength="1000" value="${esc(entry?.comment || "")}" placeholder="For eksempel hentet og monterte deler" required></div>
          <div class="operation-field wide"><span class="operation-label">Varighet inkl. pause</span><div class="operation-duration"><label class="operation-field">Timer<input id="opHours" name="hours" type="number" inputmode="numeric" min="0" max="168" step="1" value="${hours}"></label><label class="operation-field">Minutter<input id="opMinutes" name="minutes" type="number" inputmode="numeric" min="0" max="59" step="1" value="${minutes || (!entry ? 20 : 0)}"></label></div></div>
          <div class="operation-field wide"><label for="opBreak">Pause som skal trekkast frå (min)</label><input id="opBreak" name="breakMinutes" type="number" inputmode="numeric" min="0" max="10080" step="1" value="${esc(entry?.breakMinutes || 0)}" required><small>Berre pause som er inkludert i denne økta. Pausar som allereie er stoppa i takstameteret skal ikkje trekkast frå igjen.</small></div>
          <div class="operation-field"><label for="opRate">Timesats</label><input id="opRate" name="hourlyRate" type="number" inputmode="decimal" min="0.01" max="100000" step="0.01" value="${esc(selectedRate)}" required></div>
          <label class="operation-check"><input id="opBillable" name="billable" type="checkbox" ${entry?.billable === false ? "" : "checked"}> Fakturerbar</label>
          <div class="operation-preview"><span><span id="operationNetTime">Netto arbeidstid</span> · Beregnet beløp</span><strong id="operationAmount">0 kr</strong></div>
        </div>
        <p id="operationError" class="operation-error" role="alert"></p>
        <div class="operation-actions">${entry?.entryId ? `<button type="button" class="secondary-btn operation-danger" data-operation-delete>Slett registrering</button>` : ""}<button type="button" class="secondary-btn" data-operation-close-2>Avbryt</button><button id="operationSaveTime" type="submit" class="primary-btn">Lagre</button></div>
      </form>`;
    }

    function bindTimeForm({ orderId = "", customerId = "", entry = null }) {
      const form = sheet.querySelector("#operationTimeForm");
      sheet.querySelector("[data-operation-close-2]").addEventListener("click", closeModal);
      const deleteButton = sheet.querySelector("[data-operation-delete]");
      if (deleteButton && entry?.entryId) {
        deleteButton.addEventListener("click", async () => {
          deleteButton.disabled = true;
          try {
            await deleteExistingRegistration({
              kind: "time",
              orderId,
              entryId: entry.entryId,
              label: entry.comment || "tidsregistreringen",
            });
          } catch (error) {
            sheet.querySelector("#operationError").textContent = error.message;
            deleteButton.disabled = false;
          }
        });
      }
      const grossSeconds = () => {
        const minutes = Number(form.elements.hours.value) * 60 + Number(form.elements.minutes.value);
        // Retain the original seconds when only the pause or description changes.
        const original = entry ? grossIntervalSeconds(entry) : 0;
        return entry && minutes === Math.floor(original / 60) ? original : minutes * 60;
      };
      const netSeconds = () => grossSeconds() - Number(form.elements.breakMinutes.value || 0) * 60;
      const preview = () => {
        const rate = Math.max(0, Number(form.elements.hourlyRate.value) || 0);
        const seconds = Math.max(0, netSeconds());
        sheet.querySelector("#operationNetTime").textContent = durationText(seconds) + " netto";
        sheet.querySelector("#operationAmount").textContent = money(form.elements.billable.checked ? Math.round(seconds / 3600 * 1000000) / 1000000 * rate : 0);
      };
      ["hours", "minutes", "hourlyRate", "breakMinutes", "billable"].forEach((name) => form.elements[name].addEventListener("input", preview));
      preview();
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const error = sheet.querySelector("#operationError");
        const save = sheet.querySelector("#operationSaveTime");
        error.textContent = "";
        const hours = Math.max(0, Number(form.elements.hours.value) || 0);
        const minutes = Math.max(0, Number(form.elements.minutes.value) || 0);
        const durationMinutes = hours * 60 + minutes;
        const breakMinutes = Number(form.elements.breakMinutes.value);
        if (!(grossSeconds() > 0) || !Number.isInteger(breakMinutes) || breakMinutes < 0 || netSeconds() <= 0) {
          error.textContent = "Pause må vere kortare enn økta og oppgitt i heile minutt."; return;
        }
        const payload = {
          workDate: form.elements.workDate.value,
          startTime: form.elements.startTime.value,
          description: form.elements.description.value.trim(),
          durationMinutes,
          breakMinutes,
          category: form.elements.category.value,
          hourlyRate: Number(form.elements.hourlyRate.value),
          billable: form.elements.billable.checked,
          operationId: globalThis.crypto?.randomUUID?.() || `time-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        };
        if (entry) {
          if (durationMinutes === Math.floor(grossIntervalSeconds(entry) / 60)) delete payload.durationMinutes;
          if (payload.workDate === (entry.workDate || dateValue(entry.startedAt))) delete payload.workDate;
          if (entry.source === "timer" || payload.startTime === osloClock(entry.startedAt)) delete payload.startTime;
        }
        save.disabled = true;
        try {
          let result;
          if (entry?.entryId) {
            result = await api(`/admin/operations/work-orders/${encodeURIComponent(orderId)}/time/${encodeURIComponent(entry.entryId)}`, { method: "PATCH", body: JSON.stringify(payload) });
          } else if (customerId) {
            result = await api(`/admin/operations/customers/${encodeURIComponent(customerId)}/time`, { method: "POST", body: JSON.stringify(payload) });
          } else {
            result = await api(`/admin/operations/work-orders/${encodeURIComponent(orderId)}/time`, { method: "POST", body: JSON.stringify(payload) });
          }
          if (result?.overlapWarning) alert(result.overlapWarning);
          closeModal();
          await window.SorgulenAdminShell?.refreshBadges?.();
          location.reload();
        } catch (err) { error.textContent = err.message; }
        finally { save.disabled = false; }
      });
    }

    async function openManualTime({ orderId = "", customerId = "", rate = null, entry = null } = {}) {
      try {
        let selectedRate = rate;
        if (orderId) {
          const order = await getOrder(orderId);
          assertRegistrationEditable(order, "time", entry?.entryId || "");
          selectedRate = entry?.hourlyRateSnapshot ?? selectedRate ?? order.hourlyRate;
        }
        showModal({ title: entry ? "Rediger tid" : "Legg til arbeid", subtitle: entry?.source === "timer" ? "Takstameterøkt – korriger varighet ved behov" : "Dato, hva du gjorde og hvor lenge det tok", body: timeFormMarkup({ orderId, customerId, entry, rate: selectedRate ?? 850 }) });
        bindTimeForm({ orderId, customerId, entry });
      } catch (error) {
        showModal({ title: "Kunne ikke åpne tidsregistrering", body: `<p class="operation-error">${esc(error.message)}</p>` });
      }
    }

    // Kvitteringer styres separat fra økonomisk redigering, slik at også gamle
    // og fakturerte oppdrag kan få dokumentasjon uten å omskrive en utstedt faktura.
    async function openReceipt({ orderId, entryId }) {
      const order = await getOrder(orderId);
      const item = (order.additionalCosts || []).find((entry) => entry.entryId === entryId);
      if (!item) throw new Error("Innkjøpet finnes ikke lenger.");
      const existing = String(item.receiptUrl || "");
      const receiptLink = existing.startsWith("https://res.cloudinary.com/")
        ? '<a href="' + esc(existing) + '" target="_blank" rel="noopener noreferrer">Se eksisterende kvittering</a>'
        : "";
      showModal({
        title: "Kvittering – " + item.item,
        subtitle: "Legg til, erstatt eller fjern bilag uten å slette utgiften.",
        body: '<form id="operationReceiptForm">'
          + '<div class="operation-field wide"><strong>' + esc(item.item) + '</strong>'
          + '<p>' + (existing ? "Kvittering registrert. " + receiptLink : "Ingen kvittering registrert.") + '</p></div>'
          + '<div class="operation-field wide"><label>Velg kvitteringsbilde</label>'
          + '<input name="receiptImage" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif">'
          + '<small>Velg fra bildebiblioteket eller ta et bilde. Maks 10 MB.</small></div>'
          + '<p class="operation-source">En tidligere utstedt faktura endres ikke når du endrer bilag på oppdraget. Bilag som er overført til Fiken kan ikke endres her.</p>'
          + '<p id="operationReceiptError" class="operation-error" role="alert"></p>'
          + '<div class="operation-actions">'
          + (existing ? '<button type="button" class="secondary-btn operation-danger" data-receipt-remove>Fjern kvittering</button>' : "")
          + '<button type="button" class="secondary-btn" data-operation-close-2>Avbryt</button>'
          + '<button type="submit" class="primary-btn">Lagre kvittering</button></div></form>',
      });
      const form = sheet.querySelector("#operationReceiptForm");
      form.querySelector("[data-operation-close-2]").addEventListener("click", closeModal);
      const error = form.querySelector("#operationReceiptError");
      let saving = false;
      async function updateReceipt(payload) {
        if (saving) return;
        saving = true;
        const buttons = [...form.querySelectorAll("button")];
        buttons.forEach((button) => { button.disabled = true; });
        error.textContent = "";
        try {
          await api("/admin/operations/work-orders/" + encodeURIComponent(orderId)
            + "/expenses/" + encodeURIComponent(entryId) + "/receipt", {
            method: "PATCH", body: JSON.stringify(payload),
          });
          closeModal();
          await window.SorgulenAdminShell?.refreshBadges?.();
          location.reload();
        } catch (problem) {
          error.textContent = problem.message || "Kvitteringen kunne ikke lagres.";
          buttons.forEach((button) => { button.disabled = false; });
        } finally { saving = false; }
      }
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (saving) return;
        const file = form.elements.receiptImage.files?.[0];
        if (!file) { error.textContent = "Velg et bilde først."; return; }
        if (file.size > 10 * 1024 * 1024) {
          error.textContent = "Bildet er for stort (maks 10 MB).";
          return;
        }
        try {
          const image = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error("Kunne ikke lese kvitteringsbildet."));
            reader.readAsDataURL(file);
          });
          await updateReceipt({ receiptImage: image });
        } catch (problem) { error.textContent = problem.message || "Kunne ikke lese bildet."; }
      });
      form.querySelector("[data-receipt-remove]")?.addEventListener("click", async () => {
        if (!confirm("Fjerne kvitteringen fra dette innkjøpet? Beløp og utgift blir beholdt.")) return;
        await updateReceipt({ removeReceipt: true });
      });
    }

    function expenseFormMarkup(orderId, item) {
      return `<form id="operationEditForm" data-kind="expense" data-order-id="${esc(orderId)}" data-entry-id="${esc(item.entryId)}"><div class="operation-grid">
        <div class="operation-field wide"><label>Beskrivelse</label><input name="description" value="${esc(item.item)}" required></div>
        <div class="operation-field"><label>Beløp</label><input name="amount" type="number" min="0.01" max="1000000" step="0.01" value="${esc(item.amount)}" required></div>
        <div class="operation-field"><label>Leverandør</label><input name="supplier" value="${esc(item.supplier || "")}"></div>
        <div class="operation-field"><label>Dato</label><input name="occurredAt" type="date" value="${esc(dateValue(item.occurredAt) || today())}" required></div>
        <div class="operation-field wide"><label>Legg ved kvittering</label><input name="receiptImage" type="file" accept="image/jpeg,image/png,image/webp,image/heic">${item.receiptUrl ? `<small>Kvittering finst allereie. Last opp berre om ho skal erstattast.</small>` : ""}</div>
        <label class="operation-check"><input name="billable" type="checkbox" ${item.billable === false ? "" : "checked"}> Fakturerbar</label>
      </div><p id="operationError" class="operation-error"></p><div class="operation-actions"><button type="button" class="secondary-btn operation-danger" data-operation-delete>Slett registrering</button><button type="button" class="secondary-btn" data-operation-close-2>Avbryt</button><button type="submit" class="primary-btn">Lagre</button></div></form>`;
    }
    function materialFormMarkup(orderId, item) {
      return `<form id="operationEditForm" data-kind="material" data-order-id="${esc(orderId)}" data-entry-id="${esc(item.entryId)}"><div class="operation-grid">
        <div class="operation-field wide"><label>Materiale</label><input name="item" value="${esc(item.item)}" required></div>
        <div class="operation-field"><label>Antall</label><input name="quantity" type="number" min="0.01" max="100000" step="0.01" value="${esc(item.quantity)}" required></div>
        <div class="operation-field"><label>Enhet</label><input name="unit" value="${esc(item.unit || "stk")}"></div>
        <div class="operation-field"><label>Innkjøpspris</label><input name="purchaseUnitPrice" type="number" min="0" max="1000000" step="0.01" value="${esc(item.purchaseUnitPrice ?? "")}"></div>
        <div class="operation-field"><label>Kundepris</label><input name="unitPrice" type="number" min="0" max="1000000" step="0.01" value="${esc(item.unitPrice ?? "")}"></div>
        <div class="operation-field wide"><label>Kommentar</label><input name="comment" value="${esc(item.comment || "")}"></div>
        <label class="operation-check"><input name="billable" type="checkbox" ${item.billable === false ? "" : "checked"}> Fakturerbar</label>
      </div><p id="operationError" class="operation-error"></p><div class="operation-actions"><button type="button" class="secondary-btn operation-danger" data-operation-delete>Slett registrering</button><button type="button" class="secondary-btn" data-operation-close-2>Avbryt</button><button type="submit" class="primary-btn">Lagre</button></div></form>`;
    }
    function equipmentCreateFormMarkup(orderId, rates) {
      const options = rates.map((rate) => `<option value="${esc(rate.code)}" data-rate="${esc(rate.defaultRate)}">${esc(rate.name)} · ${esc(money(rate.defaultRate))}/t</option>`).join("");
      return `<form id="operationEquipmentCreateForm" data-order-id="${esc(orderId)}"><div class="operation-grid">
        <div class="operation-field wide"><label>Prisform</label><select name="pricingMode"><option value="hourly" ${rates.length ? "" : "disabled"}>Timesats frå satslista</option><option value="fixed" ${rates.length ? "" : "selected"}>Fastpris / samla tillegg</option></select></div>
        <div class="operation-field wide" data-hourly><label>Utstyr</label><select name="rateCode" required>${options}</select></div>
        <div class="operation-field wide" data-fixed><label>Utstyr eller tillegg</label><input name="item" maxlength="160" placeholder="F.eks. Bruk av ATV"></div>
        <div class="operation-field wide" data-fixed><label>Fastpris (kr)</label><input name="amount" type="number" min="0.01" max="1000000" step="0.01" inputmode="decimal"></div>
        <div class="operation-field" data-hourly><label>Brukstid (min)</label><input name="durationMinutes" type="number" min="0.01" max="10080" step="0.01" value="60" required></div>
        <div class="operation-field" data-hourly><label>Timesats</label><input name="hourlyRateSnapshot" type="number" min="0.01" max="1000000" step="0.01" required></div>
        <div class="operation-field wide"><label>Kommentar</label><input name="note" maxlength="500" placeholder="Valgfritt"></div>
        <label class="operation-check"><input name="billable" type="checkbox" checked> Fakturerbar</label>
      </div><p id="operationError" class="operation-error"></p><div class="operation-actions"><button type="button" class="secondary-btn" data-operation-close-2>Avbryt</button><button type="submit" class="primary-btn">Legg til utstyr</button></div></form>`;
    }

    async function openEquipmentAdd(orderId) {
      try {
        const order = await getOrder(orderId);
        assertRegistrationEditable(order);
        const data = await api("/admin/rates");
        const rates = (data.rates || []).filter((rate) => rate.category === "Utstyr" && Number(rate.defaultRate) > 0);
        showModal({ title: "Legg til utstyr", subtitle: "Timesats eller fastpris for bruk av eige utstyr", body: equipmentCreateFormMarkup(orderId, rates) });
        const form = sheet.querySelector("#operationEquipmentCreateForm");
        const select = form.elements.rateCode;
        const rateInput = form.elements.hourlyRateSnapshot;
        const syncRate = () => {
          const option = select.selectedOptions[0];
          rateInput.value = option?.dataset.rate || "";
        };
        const syncMode = () => {
          const fixed = form.elements.pricingMode.value === "fixed";
          form.querySelectorAll("[data-hourly], [data-fixed]").forEach((field) => {
            const disabled = field.hasAttribute("data-hourly") === fixed;
            field.style.display = disabled ? "none" : "";
            field.querySelectorAll("input, select").forEach((input) => { input.disabled = disabled; input.required = !disabled; });
          });
        };
        syncRate();
        syncMode();
        form.elements.pricingMode.addEventListener("change", syncMode);
        select.addEventListener("change", syncRate);
        sheet.querySelector("[data-operation-close-2]").addEventListener("click", closeModal);
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          const error = sheet.querySelector("#operationError");
          const button = form.querySelector('button[type="submit"]');
          error.textContent = "";
          button.disabled = true;
          try {
            const payload = {
              pricingMode: form.elements.pricingMode.value,
              ...(form.elements.pricingMode.value === "fixed"
                ? { item: form.elements.item.value.trim(), amount: Number(form.elements.amount.value) }
                : { rateCode: select.value, durationMinutes: Number(form.elements.durationMinutes.value), hourlyRateSnapshot: Number(rateInput.value) }),
              note: form.elements.note.value.trim(),
              billable: form.elements.billable.checked,
              operationId: globalThis.crypto?.randomUUID?.() || `equipment-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            };
            await api(`/admin/work-orders/${encodeURIComponent(orderId)}/equipment`, { method: "POST", body: JSON.stringify(payload) });
            closeModal();
            await window.SorgulenAdminShell?.refreshBadges?.();
            location.reload();
          } catch (err) {
            error.textContent = err.message;
            button.disabled = false;
          }
        });
      } catch (error) {
        showModal({ title: "Kunne ikke legge til utstyr", body: `<p class="operation-error">${esc(error.message)}</p>` });
      }
    }

    function equipmentFormMarkup(orderId, item) {
      return `<form id="operationEditForm" data-kind="equipment" data-order-id="${esc(orderId)}" data-entry-id="${esc(item.entryId)}"><div class="operation-grid">
        <div class="operation-field wide"><label>Utstyr</label><input name="item" value="${esc(item.item || "")}" required></div>
        ${item.pricingMode === "fixed"
          ? `<div class="operation-field wide"><label>Fastpris (kr)</label><input name="amount" type="number" min="0.01" max="1000000" step="0.01" value="${esc(item.amount ?? "")}" required></div>`
          : `<div class="operation-field"><label>Brukstid (min)</label><input name="durationMinutes" type="number" min="0.01" max="10080" step="0.01" value="${esc(item.durationMinutes ?? "")}" required></div>
        <div class="operation-field"><label>Timesats</label><input name="hourlyRateSnapshot" type="number" min="0" max="1000000" step="0.01" value="${esc(item.hourlyRateSnapshot ?? "")}" required></div>`}
        <div class="operation-field wide"><label>Kommentar</label><input name="note" value="${esc(item.note || "")}"></div>
        <label class="operation-check"><input name="billable" type="checkbox" ${item.billable === false ? "" : "checked"}> Fakturerbar</label>
      </div><p id="operationError" class="operation-error"></p><div class="operation-actions"><button type="button" class="secondary-btn operation-danger" data-operation-delete>Slett registrering</button><button type="button" class="secondary-btn" data-operation-close-2>Avbryt</button><button type="submit" class="primary-btn">Lagre</button></div></form>`;
    }

    function noteFormMarkup(orderId, item) {
      return `<form id="operationEditForm" data-kind="note" data-order-id="${esc(orderId)}" data-entry-id="${esc(item.entryId)}"><div class="operation-field"><label>Notat</label><textarea name="text" maxlength="2000" required>${esc(item.text)}</textarea></div><p id="operationError" class="operation-error"></p><div class="operation-actions"><button type="button" class="secondary-btn operation-danger" data-operation-delete>Slett registrering</button><button type="button" class="secondary-btn" data-operation-close-2>Avbryt</button><button type="submit" class="primary-btn">Lagre</button></div></form>`;
    }

    function bindGenericEdit(kind) {
      const form = sheet.querySelector("#operationEditForm");
      sheet.querySelector("[data-operation-close-2]").addEventListener("click", closeModal);
      const deleteButton = sheet.querySelector("[data-operation-delete]");
      if (deleteButton) {
        deleteButton.addEventListener("click", async () => {
          deleteButton.disabled = true;
          try {
            await deleteExistingRegistration({
              kind,
              orderId: form.dataset.orderId,
              entryId: form.dataset.entryId,
              label: kind === "expense" ? "utgiften" : kind === "equipment" ? "utstyrsregistreringen" : kind === "material" ? "materialet" : "notatet",
            });
          } catch (error) {
            sheet.querySelector("#operationError").textContent = error.message;
            deleteButton.disabled = false;
          }
        });
      }
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const payload = Object.fromEntries(new FormData(form).entries());
        if (kind !== "note") payload.billable = form.elements.billable.checked;
        if (kind === "expense") payload.occurredAt = `${payload.occurredAt}T12:00:00.000Z`;
        const endpoint = registrationEndpoint(kind);
        const button = form.querySelector("button[type=submit]");
        button.disabled = true;
        try {
          if (kind === "expense") {
            const receipt = new FormData(form).get("receiptImage");
            delete payload.receiptImage;
            if (receipt instanceof File && receipt.size > 0) {
              if (receipt.size > 10 * 1024 * 1024) throw new Error("Kvitteringen er for stor (maks 10 MB).");
              payload.receiptImage = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(new Error("Kunne ikkje lese kvitteringen."));
                reader.readAsDataURL(receipt);
              });
            }
          }
          await api(`/admin/operations/work-orders/${encodeURIComponent(form.dataset.orderId)}/${endpoint}/${encodeURIComponent(form.dataset.entryId)}`, { method: "PATCH", body: JSON.stringify(payload) });
          closeModal();
          await window.SorgulenAdminShell?.refreshBadges?.();
          location.reload();
        } catch (error) { sheet.querySelector("#operationError").textContent = error.message; }
        finally { button.disabled = false; }
      });
    }

    function projectFormMarkup(order) {
      return `<form id="operationProjectForm" data-order-id="${esc(order._id)}"><div class="operation-grid">
        <div class="operation-field wide"><label>Oppdrag / tjeneste</label><input name="serviceName" value="${esc(order.serviceName)}" required></div>
        <div class="operation-field"><label>Dato</label><input name="jobDate" type="date" value="${esc(order.jobDate)}" required></div>
        <div class="operation-field"><label>Timesats</label><input name="hourlyRate" type="number" min="0.01" step="0.01" value="${esc(order.hourlyRate)}" required></div>
        <div class="operation-field"><label>Prismodell</label><select name="pricingMode"><option value="hourly" ${order.pricingMode === "hourly" ? "selected" : ""}>Timespris</option><option value="fixed" ${order.pricingMode === "fixed" ? "selected" : ""}>Fastpris</option><option value="hybrid" ${order.pricingMode === "hybrid" ? "selected" : ""}>Fastpris + tillegg</option></select></div>
        <div class="operation-field"><label>Fastpris</label><input name="fixedPrice" type="number" min="0" step="0.01" value="${esc(order.fixedPrice ?? "")}"></div>
        <div class="operation-field wide"><label>Prosjektbeskrivelse</label><textarea name="notes" maxlength="5000">${esc(order.notes || "")}</textarea></div>
      </div><p id="operationError" class="operation-error"></p><div class="operation-actions"><button type="button" class="secondary-btn" data-operation-close-2>Avbryt</button><button type="submit" class="primary-btn">Lagre prosjekt</button></div></form>`;
    }

    async function openProjectEdit(orderId) {
      try {
        const order = await getOrder(orderId);
        showModal({ title: "Rediger prosjekt", subtitle: order.customerSnapshot?.name || "", body: projectFormMarkup(order) });
        sheet.querySelector("[data-operation-close-2]").addEventListener("click", closeModal);
        const form = sheet.querySelector("#operationProjectForm");
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          const payload = Object.fromEntries(new FormData(form).entries());
          if (!payload.fixedPrice) payload.fixedPrice = null;
          const save = form.querySelector("button[type=submit]");
          save.disabled = true;
          try {
            await api(`/admin/work-orders/${encodeURIComponent(orderId)}`, { method: "PATCH", body: JSON.stringify(payload) });
            closeModal();
            location.reload();
          } catch (error) { sheet.querySelector("#operationError").textContent = error.message; }
          finally { save.disabled = false; }
        });
      } catch (error) { showModal({ title: "Kunne ikke åpne prosjektet", body: `<p class="operation-error">${esc(error.message)}</p>` }); }
    }

    function managerMarkup(order) {
      const intervals = order.workIntervals || [];
      const expenses = order.additionalCosts || [];
      const equipment = order.equipment || [];
      const materials = order.materials || [];
      const notes = order.projectNotes || [];
      const projectLocked = projectRegistrationsLocked(order);
      const list = (items, mapper, empty) => items.length ? items.map(mapper).join("") : `<p class="empty-state">${esc(empty)}</p>`;
      const lockedMarkup = (kind, entryId) => {
        const lock = registrationBillingLock(order, kind, entryId);
        if (!projectLocked && !lock?.locked) return "";
        return `<span class="operation-source">${esc(billingLockMessage(lock, "Låst av sluttfaktura"))}</span>`;
      };
      const editActions = (kind, entryId, label) => {
        const locked = lockedMarkup(kind, entryId);
        if (locked) return locked;
        return `<button class="secondary-btn" data-op-edit="${esc(kind)}" data-entry-id="${esc(entryId)}">Rediger</button><button class="secondary-btn operation-danger" data-op-delete="${esc(kind)}" data-entry-id="${esc(entryId)}" data-label="${esc(label)}">Slett</button>`;
      };

      const timeRows = list(intervals, (entry) => {
        const seconds = intervalSeconds(entry);
        const rate = Number(entry.hourlyRateSnapshot ?? order.hourlyRate ?? 0);
        const amount = (seconds / 3600) * rate;
        const openTimer = entry.source !== "manual" && !entry.endedAt;
        const actions = openTimer
          ? '<span class="operation-source">Pågår – stopp eller pause før redigering</span>'
          : editActions("time", entry.entryId, entry.comment || "tidsregistreringen");
        return `<div class="operations-entry"><div class="operations-entry-main"><strong>${esc(entry.comment || categoryName(entry.category))}<span class="operation-source">${entry.source === "manual" ? "Manuell" : "Takstameter"}</span></strong><p>${esc(entry.workDate || dateValue(entry.startedAt))} · ${esc(durationText(seconds))}${entry.breakMinutes > 0 ? ` · ${esc(entry.breakMinutes)} min pause fråtrekt` : ""} · ${esc(categoryName(entry.category))} · ${esc(money(rate))}/t · ${esc(money(amount))}${entry.billable === false ? " · Intern" : ""}</p></div><div class="operations-entry-actions">${actions}</div></div>`;
      }, "Ingen tid registrert.");
      const expenseRows = list(expenses, (item) => `<div class="operations-entry"><div class="operations-entry-main"><strong>${esc(item.item)}</strong><p>${esc(dateValue(item.occurredAt))} · ${esc(money(item.amount))}${item.supplier ? ` · ${esc(item.supplier)}` : ""}${item.billable === false ? " · Intern" : ""}</p></div><div class="operations-entry-actions"><button type="button" class="secondary-btn" data-op-receipt="${esc(item.entryId)}">${item.receiptUrl ? "Vis / endre kvittering" : "+ Kvittering"}</button>${editActions("expense", item.entryId, item.item)}</div></div>`, "Ingen utgifter registrert.");
      const equipmentRows = list(equipment, (item) => `<div class="operations-entry"><div class="operations-entry-main"><strong>${esc(item.item || "Utstyr")}</strong><p>${item.pricingMode === "fixed" ? "Fastpris" : `${esc(item.durationMinutes || 0)} min · ${esc(money(item.hourlyRateSnapshot || 0))}/t`} · ${esc(money(item.amount || 0))}${item.billable === false ? " · Intern" : ""}</p></div><div class="operations-entry-actions">${editActions("equipment", item.entryId, item.item || "utstyrsregistreringen")}</div></div>`, "Ingen utstyrsbruk registrert.");
      const materialRows = list(materials, (item) => `<div class="operations-entry"><div class="operations-entry-main"><strong>${esc(item.item)}</strong><p>${esc(item.quantity)} ${esc(item.unit || "stk")}${item.unitPrice != null ? ` · ${esc(money(Number(item.quantity) * Number(item.unitPrice)))}` : " · Pris ikke satt"}${item.billable === false ? " · Intern" : ""}</p></div><div class="operations-entry-actions">${editActions("material", item.entryId, item.item)}</div></div>`, "Ingen materialer registrert.");
      const noteRows = list(notes, (item) => `<div class="operations-entry"><div class="operations-entry-main"><strong>${esc(item.text)}</strong><p>${esc(dateValue(item.createdAt))}</p></div><div class="operations-entry-actions">${editActions("note", item.entryId, "notatet")}</div></div>`, "Ingen notater registrert.");
      const topActions = projectLocked
        ? '<span class="operation-source">Prosjektet er låst av utstedt sluttfaktura.</span>'
        : '<button class="primary-btn" data-op-add-time>+ Tid</button><button class="secondary-btn" data-op-add-equipment>+ Utstyr</button><button class="secondary-btn" data-op-edit-project>Rediger prosjekt</button>';
      return `<div class="customer-ops-actions" style="margin-bottom:18px">${topActions}</div><div class="operations-manager-list"><section class="operations-manager-section"><h3>Tid</h3>${timeRows}</section><section class="operations-manager-section"><h3>Utgifter</h3>${expenseRows}</section><section class="operations-manager-section"><h3>Utstyr</h3>${equipmentRows}</section><section class="operations-manager-section"><h3>Materialer</h3>${materialRows}</section><section class="operations-manager-section"><h3>Notater</h3>${noteRows}</section></div>`;
    }

    async function openManager(orderId) {
      try {
        const order = await getOrder(orderId);
        state.currentOrder = order;
        state.currentOrderId = orderId;
        showModal({ title: "Rediger registreringer", subtitle: `${order.customerSnapshot?.name || "Kunde"} · ${order.serviceName}`, wide: true, body: managerMarkup(order) });
        sheet.querySelector("[data-op-add-time]")?.addEventListener("click", () => openManualTime({ orderId, rate: order.hourlyRate }));
        sheet.querySelector("[data-op-add-equipment]")?.addEventListener("click", () => openEquipmentAdd(orderId));
        sheet.querySelector("[data-op-edit-project]")?.addEventListener("click", () => openProjectEdit(orderId));
        sheet.onclick = async (event) => {
          const edit = event.target.closest("[data-op-edit]");
          const receipt = event.target.closest("[data-op-receipt]");
          if (receipt) {
            try { await openReceipt({ orderId, entryId: receipt.dataset.opReceipt }); }
            catch (problem) { alert(problem.message); }
            return;
          }
          const del = event.target.closest("[data-op-delete]");
          if (edit) {
            const kind = edit.dataset.opEdit;
            const id = edit.dataset.entryId;
            try { assertRegistrationEditable(order, kind, id); }
            catch (error) { alert(error.message); return; }
            if (kind === "time") {
              const item = (order.workIntervals || []).find((entry) => entry.entryId === id);
              if (item) openManualTime({ orderId, entry: item, rate: order.hourlyRate });
            } else if (kind === "expense") {
              const item = (order.additionalCosts || []).find((entry) => entry.entryId === id);
              if (item) { showModal({ title: "Rediger utgift", body: expenseFormMarkup(orderId, item) }); bindGenericEdit("expense"); }
            } else if (kind === "equipment") {
              const item = (order.equipment || []).find((entry) => entry.entryId === id);
              if (item) { showModal({ title: "Rediger utstyr", body: equipmentFormMarkup(orderId, item) }); bindGenericEdit("equipment"); }
            } else if (kind === "material") {
              const item = (order.materials || []).find((entry) => entry.entryId === id);
              if (item) { showModal({ title: "Rediger materiale", body: materialFormMarkup(orderId, item) }); bindGenericEdit("material"); }
            } else {
              const item = (order.projectNotes || []).find((entry) => entry.entryId === id);
              if (item) { showModal({ title: "Rediger notat", body: noteFormMarkup(orderId, item) }); bindGenericEdit("note"); }
            }
          }
          if (del) {
            const kind = del.dataset.opDelete;
            const id = del.dataset.entryId;
            const label = del.dataset.label || "registreringen";
            try { assertRegistrationEditable(order, kind, id); }
            catch (error) { alert(error.message); return; }
            if (!confirm(`Slette ${label}? Denne endringen lagres.`)) return;
            const endpoint = registrationEndpoint(kind);
            try {
              await api(`/admin/operations/work-orders/${encodeURIComponent(orderId)}/${endpoint}/${encodeURIComponent(id)}`, { method: "DELETE" });
              closeModal();
              await window.SorgulenAdminShell?.refreshBadges?.();
              location.reload();
            } catch (error) { alert(error.message); }
          }
        };
      } catch (error) { showModal({ title: "Kunne ikke hente registreringene", body: `<p class="operation-error">${esc(error.message)}</p>` }); }
    }

    async function openRegistration({ orderId, kind, entryId }) {
      if (!orderId || !kind || !entryId) throw new Error("Registreringen kunne ikke identifiseres.");
      const order = await getOrder(orderId);
      assertRegistrationEditable(order, kind, entryId);
      state.currentOrder = order;
      state.currentOrderId = orderId;
      if (kind === "time") {
        const item = (order.workIntervals || []).find((entry) => entry.entryId === entryId);
        if (!item) throw new Error("Tidsregistreringen finnes ikke lenger.");
        return openManualTime({ orderId, entry: item, rate: order.hourlyRate });
      }
      if (kind === "expense") {
        const item = (order.additionalCosts || []).find((entry) => entry.entryId === entryId);
        if (!item) throw new Error("Utgiften finnes ikke lenger.");
        showModal({ title: "Rediger utgift", body: expenseFormMarkup(orderId, item) });
        bindGenericEdit("expense");
        return;
      }
      if (kind === "equipment") {
        const item = (order.equipment || []).find((entry) => entry.entryId === entryId);
        if (!item) throw new Error("Utstyrsregistreringen finnes ikke lenger.");
        showModal({ title: "Rediger utstyr", body: equipmentFormMarkup(orderId, item) });
        bindGenericEdit("equipment");
        return;
      }
      if (kind === "material") {
        const item = (order.materials || []).find((entry) => entry.entryId === entryId);
        if (!item) throw new Error("Materialet finnes ikke lenger.");
        showModal({ title: "Rediger materiale", body: materialFormMarkup(orderId, item) });
        bindGenericEdit("material");
        return;
      }
      if (kind === "note") {
        const item = (order.projectNotes || []).find((entry) => entry.entryId === entryId);
        if (!item) throw new Error("Notatet finnes ikke lenger.");
        showModal({ title: "Rediger notat", body: noteFormMarkup(orderId, item) });
        bindGenericEdit("note");
        return;
      }
      throw new Error("Ukjent registreringstype.");
    }

    function enhanceDetailModal() {
      const content = document.getElementById("detailModalContent");
      if (!content || !state.currentOrderId) return;
      if (content.querySelector("[data-field-workspace]")) {
        content.querySelectorAll(".operations-edit-button").forEach((node) => node.remove());
        return;
      }
      if (content.querySelector("[data-operations-manager]")) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary-btn operations-edit-button";
      button.dataset.operationsManager = state.currentOrderId;
      button.textContent = "Rediger registreringer";
      content.prepend(button);
    }

    function enhanceHomeFocus() {
      const focus = document.getElementById("focusContent");
      if (!focus) return;
      const stop = focus.querySelector('[data-confirm="stop"]');
      if (stop && stop.textContent.trim() !== "STOPP ARBEID") stop.textContent = "STOPP ARBEID";
      const start = focus.querySelector('[data-action="start"][data-session="work"], [data-action="resume"][data-session="work"]');
      if (start) start.textContent = start.dataset.action === "start" ? "START ARBEID" : "FORTSETT ARBEID";
    }

    async function enhanceInvoiceDetail() {
      if (!location.pathname.endsWith("/faktura-detalj.html")) return;
      const invoiceId = new URLSearchParams(location.search).get("id");
      const content = document.getElementById("fdContent");
      if (!invoiceId || !content) return;
      try {
        const data = await api(`/admin/operations/invoices/${encodeURIComponent(invoiceId)}/basis-status`);
        if (data.status !== "draft" || !data.outdated) return;
        if (document.getElementById("invoiceBasisWarning")) return;
        const warning = document.createElement("div");
        warning.id = "invoiceBasisWarning";
        warning.className = "billing-draft-warning";
        warning.innerHTML = `<strong>Fakturagrunnlaget er endret</strong><span>${data.added?.length || 0} nye, ${data.removed?.length || 0} fjernede og ${data.modified?.length || 0} endrede registreringer. Kontroller utkastet før sending.</span><div class="customer-ops-actions" style="margin-top:9px"><button type="button" class="secondary-btn" id="syncInvoiceBasis">Oppdater fakturautkast</button></div>`;
        content.parentNode.insertBefore(warning, content);
        warning.querySelector("#syncInvoiceBasis").addEventListener("click", async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          try { await api(`/admin/operations/invoices/${encodeURIComponent(invoiceId)}/sync-basis`, { method: "POST", body: "{}" }); location.reload(); }
          catch (error) { alert(error.message); button.disabled = false; }
        });
      } catch (error) {
        if (![400, 404].includes(error.status)) console.warn("Kunne ikke kontrollere fakturagrunnlag:", error.message);
      }
    }

    document.addEventListener("click", (event) => {
      const timeButton = event.target.closest('[data-entry="time"],[data-quick="time"]');
      if (timeButton) {
        event.preventDefault();
        event.stopImmediatePropagation();
        openManualTime({ orderId: timeButton.dataset.id });
        return;
      }
      const equipmentButton = event.target.closest('[data-quick="equipment"]');
      if (equipmentButton) {
        event.preventDefault();
        event.stopImmediatePropagation();
        openEquipmentAdd(equipmentButton.dataset.id);
        return;
      }
      const customerTime = event.target.closest("[data-customer-time]");
      if (customerTime) {
        event.preventDefault();
        openManualTime({ customerId: customerTime.dataset.customerTime, rate: Number(customerTime.dataset.rate) || 850 });
        return;
      }
      const detailButton = event.target.closest(".open-job-detail");
      if (detailButton?.dataset.id) state.currentOrderId = detailButton.dataset.id;
      const managerButton = event.target.closest("[data-operations-manager]");
      if (managerButton) { event.preventDefault(); openManager(managerButton.dataset.operationsManager); }
    }, true);

    const detailContent = document.getElementById("detailModalContent");
    if (detailContent) new MutationObserver(enhanceDetailModal).observe(detailContent, { childList: true, subtree: true });
    const focusContent = document.getElementById("focusContent");
    if (focusContent) new MutationObserver(enhanceHomeFocus).observe(focusContent, { childList: true, subtree: true });
    enhanceDetailModal();
    enhanceHomeFocus();
    setTimeout(enhanceInvoiceDetail, 300);

    window.SorgulenOperations = { api, openManualTime, openEquipmentAdd, openManager, openRegistration, openReceipt, refreshBadges: () => window.SorgulenAdminShell?.refreshBadges?.() };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();

