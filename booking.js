(function () {
  const API_BASE = (window.CONFIG && window.CONFIG.API_BASE_URL) || "https://sorgulen-backend-2.onrender.com/api";
  const serviceSelect = document.getElementById("serviceSelect");
  const bookingDate = document.getElementById("bookingDate");
  const slotsWrap = document.getElementById("slotsWrap");
  const slotsEl = document.getElementById("slots");
  const formWrap = document.getElementById("formWrap");
  const successWrap = document.getElementById("successWrap");
  const messageEl = document.getElementById("message");
  const submitBtn = document.getElementById("submitBooking");
  const bookingTitle = document.getElementById("bookingTitle");
  const bookingLead = document.getElementById("bookingLead");
  const bookingHours = document.getElementById("bookingHours");
  const bookingCancellation = document.getElementById("bookingCancellation");
  const bookingStepTime = document.getElementById("bookingStepTime");
  const bookingStepDate = document.getElementById("bookingStepDate");
  const bookingStages = [1,2,3].map(n => document.getElementById("bookingStage" + n));
  const serviceChoice = document.getElementById("serviceChoice");
  const serviceSummary = document.getElementById("serviceSummary");
  const serviceName = document.getElementById("serviceName");
  const servicePrice = document.getElementById("servicePrice");
  const bookingOtherService = document.getElementById("bookingOtherService");
  const bookingFields = document.getElementById("bookingFields");
  const bookingDateShortcuts = document.getElementById("bookingDateShortcuts");
  const bookingToday = document.getElementById("bookingToday");
  const bookingTomorrow = document.getElementById("bookingTomorrow");
  const bookingStepSend = document.getElementById("bookingStepSend");
  const bookingSteps = document.getElementById("bookingSteps");
  const bookingSelection = document.getElementById("bookingSelection");
  const bookingModeNotice = document.getElementById("bookingModeNotice");
  const slotHeading = document.getElementById("slotHeading");
  const slotHint = document.getElementById("slotHint");
  const formTitle = document.getElementById("formTitle");
  const successTitle = document.getElementById("successTitle");
  const successText = document.getElementById("successText");
  const bookingRequestWarning = document.getElementById("bookingRequestWarning");
  const bookingFreeInfo = document.getElementById("bookingFreeInfo");
  const requestAcknowledgment = document.getElementById("bookingRequestAcknowledgment");
  const requestAcknowledged = document.getElementById("requestAcknowledged");
  const bookingChangeHint = document.getElementById("bookingChangeHint");

  const params = new URLSearchParams(window.location.search);
  const requestedServiceName = (params.get("service") || "").trim().toLowerCase();
  const requestedServiceKey = ({ "brøyting": "broyting", "broyting": "broyting", "dekkskift": "dekkskift" })[requestedServiceName] || "";

  let services = [];
  let allowedServices = [];
  let selectedService = null;
  let selectedTime = null;
  let availabilityRequest = 0;
  let bookingPending = false;
  let bookingSucceeded = false;
  let bookingMode = "booking"; // Set only from validated backend availability.

  function osloParts(value = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(value);
    const get = (type) => parts.find((part) => part.type === type)?.value || "00";
    return { date: [get("year"), get("month"), get("day")].join("-"),
      minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
  }

  function getOperationId(payload) {
    const key = [payload.serviceId, payload.date, payload.time].join("|");
    let previous = null;
    try { previous = JSON.parse(sessionStorage.getItem("sorgulen_booking_retry") || "null"); } catch (_) {}
    if (previous?.key === key && /^[A-Za-z0-9_-]{16,128}$/.test(previous.id || "")) return previous.id;
    const id = window.crypto?.randomUUID?.()
      || "booking_" + Date.now().toString(36) + "_" + Array.from(window.crypto.getRandomValues(new Uint32Array(4)), v => v.toString(36)).join("");
    try { sessionStorage.setItem("sorgulen_booking_retry", JSON.stringify({ key, id })); } catch (_) {}
    return id;
  }

  function showMessage(text, type) {
    messageEl.textContent = text;
    messageEl.className = `notice ${type || ''}`.trim();
    messageEl.classList.remove('hidden');
  }
  function hideMessage() { messageEl.classList.add('hidden'); }

  function setVisible(el, visible) {
    if (el) el.classList[visible ? "remove" : "add"]("hidden");
  }
  function setStage(active) {
    bookingStages.forEach((stage, index) => {
      if (!stage) return;
      stage.classList[index + 1 === active ? "add" : "remove"]("active");
      if (index + 1 === active) stage.setAttribute("aria-current", "step");
      else stage.removeAttribute("aria-current");
    });
  }
  function publicPrice(service) {
    // Preserve the agreed public snow price until the catalogue contains both components.
    return service.key === "broyting" ? "350 kr oppmøte + 650 kr/time" : (service.priceText || "");
  }
  function updateDateShortcuts() {
    [[bookingToday, todayOslo()], [bookingTomorrow, maxDateOslo(1)]].forEach(([button, date]) => {
      if (!button) return;
      button.disabled = bookingDate.disabled;
      button.setAttribute("aria-pressed", String(bookingDate.value === date));
    });
  }
  function renderServiceChoice() {
    const single = allowedServices.length === 1;
    serviceSelect.disabled = allowedServices.length <= 1;
    setVisible(serviceChoice, allowedServices.length > 1);
    setVisible(serviceSummary, single && !!selectedService);
    setVisible(bookingDateShortcuts, !!selectedService);
    if (single && selectedService) {
      if (serviceName) serviceName.textContent = selectedService.name;
      if (servicePrice) {
        servicePrice.textContent = publicPrice(selectedService);
        setVisible(servicePrice, !!servicePrice.textContent);
      }
    }
    if (bookingStepDate) bookingStepDate.textContent = allowedServices.length > 1 ? "Vel teneste og dato" : "Vel dato";
    bookingDate.disabled = !selectedService;
    updateDateShortcuts();
  }

  function renderModeCopy(mode) {
    const request = mode === "request";
    const direct = mode === "booking";
    bookingTitle.textContent = request ? "Be om brøyting"
      : direct && selectedService ? "Bestill " + selectedService.name
      : selectedService?.key === "broyting" ? "Sjekk brøytedato" : "Bestilling og førespurnad";
    if (bookingLead) bookingLead.textContent = request
      ? "Send inn ønsket ditt. Brøyting er ikkje avtalt før du får ei stadfesting."
      : direct ? "Vel ei ledig tid og send bestillinga. Du får kvittering på e-post."
      : allowedServices.length === 1 && selectedService
        ? "Vel dato for å sjå om du kan bestille direkte eller sende ei førespurnad."
        : "Vel ei teneste og dato for å sjå om du kan bestille direkte eller sende ei førespurnad.";
    if (bookingStepTime) bookingStepTime.textContent = request ? "Vel ønskt tid" : direct ? "Vel ledig tid" : "Vel tidspunkt";
    if (bookingStepSend) bookingStepSend.textContent = request ? "Send førespurnad" : direct ? "Send bestilling" : "Send inn";
    bookingHours?.classList.toggle("hidden", !direct);
    bookingCancellation?.classList.toggle("hidden", !direct);
  }

  function todayOslo() { return osloParts().date; }
  function maxDateOslo(days) {
    const day = todayOslo();
    return new Date(Date.parse(day + "T12:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  }

  function setDateLimits() {
    bookingDate.min = todayOslo();
    bookingDate.max = maxDateOslo(30);
  }

  async function loadServices() {
    const res = await fetch(`${API_BASE}/services`, { cache: "no-store" });
    if (!res.ok) throw new Error("Tenestene kunne ikkje hentast.");
    const data = await res.json();
    if (!Array.isArray(data.services)) throw new Error("Ugyldig svar frå tenestelista.");
    services = data.services;
    const allowed = allowedServices = services.filter((service) => service.active !== false && service.bookable === true);
    serviceSelect.replaceChildren();
    // Tenestenamn er data frå serveren, aldri HTML som skal tolkast.
    for (const service of allowed) {
      const option = document.createElement("option");
      option.value = String(service._id);
      // The live service catalogue still contains incomplete snow priceText ("Fra 350 kr").
      // Show both agreed components without changing how backend pricing is calculated.
      const price = publicPrice(service);
      option.textContent = service.name + (price ? " – " + price : "");
      serviceSelect.appendChild(option);
    }
    if (!allowed.length) {
      renderServiceChoice();
      setVisible(bookingFields, false);
      showMessage("Ingen tenester er opne for direkte bestilling. Send gjerne ei prisførespurnad i staden.", "error");
      return;
    }
    const pre = allowed.find((service) => String(service.key || "") === requestedServiceKey)
      || allowed.find((service) => String(service.name).trim().toLowerCase() === requestedServiceName);
    if (requestedServiceName && !pre) {
      const unavailable = document.createElement("option");
      unavailable.value = "";
      unavailable.textContent = "Vel ei anna teneste";
      serviceSelect.appendChild(unavailable);
      serviceSelect.value = "";
      selectedService = null;
      renderServiceChoice();
      renderModeCopy(null);
      setVisible(bookingOtherService, allowed.length === 1);
      showMessage(allowed.length === 1
        ? "Tenesta i lenka er ikkje tilgjengeleg for bestilling. Du kan sjå den tilgjengelege tenesta i staden."
        : "Tenesta i lenka er ikkje tilgjengeleg for bestilling. Du kan velje ei anna teneste.", "error");
      return;
    }
    selectedService = pre || allowed[0];
    serviceSelect.value = String(selectedService._id);
    renderServiceChoice();
    renderModeCopy(null);
    hideMessage();
    if (bookingDate.value) await loadAvailability();
  }

  function isPastSlot(dateStr, timeStr) {
    const now = osloParts();
    if (dateStr < now.date) return true;
    if (dateStr > now.date) return false;
    const [hh, mm] = String(timeStr).split(":").map(Number);
    return hh * 60 + mm <= now.minutes;
  }

  function renderSlots(data) {
    bookingMode = data.bookingMode === "request" ? "request" : "booking";
    const isRequest = bookingMode === "request";
    renderModeCopy(bookingMode);
    const isSnow = selectedService?.key === "broyting" || /(brøy|broy|snø|sno|plog)/i.test(selectedService?.name || "");
    // Legacy cached HTML may lack these explanatory nodes; booking still works.
    // An older backend can lack bookingMode; never falsely label a day as free.
    const modeKnown = data.bookingMode === "request" || data.bookingMode === "booking";
    if (bookingModeNotice) {
      // Preserve visible static warning markup instead of replacing it with a
      // generic status message. Legacy cached HTML gets the safe fallback.
      if (bookingRequestWarning && bookingFreeInfo) {
        bookingRequestWarning.classList.toggle("hidden", !isRequest);
        bookingFreeInfo.classList.toggle("hidden", isRequest);
      } else {
        bookingModeNotice.textContent = isRequest
          ? "Berre førespurnad. Ingen tid blir reservert før du får ei stadfesting."
          : "Denne dagen er åpen for direkte bestilling.";
      }
      bookingModeNotice.classList.toggle("hidden", !isSnow || !modeKnown);
    }
    if (requestAcknowledgment) requestAcknowledgment.classList.toggle("hidden", !isRequest);
    if (requestAcknowledged) requestAcknowledged.checked = false;
    if (bookingChangeHint) bookingChangeHint.textContent = isRequest
      ? "Ingen tid blir reservert før du får ei stadfesting."
      : "For å avbestille eller flytte time må du kontakte oss direkte.";
    if (slotHeading) slotHeading.textContent = isRequest ? "Når ønsker du brøyting?" : "Ledige tider";
    if (slotHint) slotHint.textContent = isRequest
      ? "Vel ønskt tidspunkt. Det blir ikkje halde av."
      : "Opptatte tidspunkt kan ikkje bestillast.";
    if (formTitle) formTitle.textContent = isRequest ? "Kontaktopplysningar for førespurnaden" : "Fullfør bestilling";
    submitBtn.textContent = isRequest ? "Send førespurnad" : "Send bestilling";
    slotsEl.innerHTML = '';
    selectedTime = null;
    formWrap.classList.add('hidden');

    const allSlots = Array.isArray(data.allSlots) ? data.allSlots : [];
    const bookedTimes = new Set(Array.isArray(data.bookedTimes) ? data.bookedTimes : []);

    if (!allSlots.length) {
      showMessage('Ingen tider tilgjengelige for valgt dato.', 'error');
      return;
    }
    hideMessage();
    slotsWrap.classList.remove('hidden');
    setStage(2);

    const futureSlots = allSlots.filter(t => !isPastSlot(bookingDate.value, t));
    if (!futureSlots.length) {
      slotsWrap.classList.add("hidden");
      setStage(1);
      showMessage('Ingen ledige tider igjen i dag. Velg en annen dato.', 'error');
      return;
    }

    futureSlots.forEach(time => {
      const disabled = !isRequest && bookedTimes.has(time);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `slot-btn${disabled ? ' disabled' : ''}`;
      btn.textContent = time;
      if (disabled) {
        btn.disabled = true;
      } else {
        btn.addEventListener('click', () => {
          document.querySelectorAll('.slot-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          selectedTime = time;
          formWrap.classList.remove('hidden');
          setStage(3);
        });
      }
      slotsEl.appendChild(btn);
    });
  }

  async function loadAvailability() {
    const seq = ++availabilityRequest;
    setStage(1);
    updateDateShortcuts();
    selectedTime = null;
    bookingMode = "booking";
    renderModeCopy(null);
    if (bookingModeNotice) bookingModeNotice.classList.add("hidden");
    if (requestAcknowledgment) requestAcknowledgment.classList.add("hidden");
    if (requestAcknowledged) requestAcknowledged.checked = false;
    slotsEl.replaceChildren();
    slotsWrap.classList.add("hidden");
    formWrap.classList.add("hidden");
    if (!selectedService || !bookingDate.value) { hideMessage(); return; }
    const serviceId = String(selectedService._id);
    const day = bookingDate.value;
    setDateLimits();
    if (day < bookingDate.min || day > bookingDate.max) {
      showMessage("Vel ein dato innanfor dei neste 30 dagane.", "error");
      return;
    }
    showMessage("Hentar ledige tider …");
    try {
      const res = await fetch(`${API_BASE}/availability?serviceId=${encodeURIComponent(serviceId)}&date=${encodeURIComponent(day)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (seq !== availabilityRequest) return;
      if (!res.ok || !Array.isArray(data.allSlots) || !Array.isArray(data.bookedTimes)) {
        throw new Error(data.error || "Kunne ikkje hente ledige tider. Prøv igjen.");
      }
      if (!selectedService || String(selectedService._id) !== serviceId || bookingDate.value !== day) return;
      renderSlots(data);
    } catch (error) {
      if (seq !== availabilityRequest) return;
      showMessage(error.message || "Kunne ikkje hente ledige tider. Prøv igjen.", "error");
    }
  }

  async function submitBooking() {
    if (bookingPending || bookingSucceeded) return;
    if (!selectedService || !selectedTime) {
      showMessage("Vel ei teneste, dato og ledig tid først.", "error");
      return;
    }
    const isRequest = bookingMode === "request";
    if (isRequest && (!requestAcknowledged || !requestAcknowledged.checked)) {
      showMessage("Kryss av for at du forstår at dette er ei førespurnad, ikkje ei bestilling.", "error");
      requestAcknowledged?.focus?.();
      return;
    }
    const payload = {
      serviceId: selectedService._id,
      serviceName: selectedService.name,
      date: bookingDate.value,
      time: selectedTime,
      customerName: document.getElementById("customerName").value.trim(),
      customerPhone: document.getElementById("customerPhone").value.trim(),
      customerEmail: document.getElementById("customerEmail").value.trim(),
      customerAddress: document.getElementById("customerAddress").value.trim(),
      comment: document.getElementById("comment").value.trim(),
    };
    if (!payload.customerName || !payload.customerPhone || !payload.customerEmail || !payload.customerAddress || !payload.date || !payload.time) {
      showMessage("Fyll inn namn, telefon, e-post, adresse, dato og tid.", "error");
      return;
    }
    if (isRequest) payload.acknowledgedNonBinding = true;
    payload.operationId = getOperationId(payload);
    bookingPending = true;
    submitBtn.disabled = true;
    const originalText = submitBtn.textContent;
    submitBtn.textContent = isRequest ? "Sender førespurnad …" : "Sender bestilling …";
    try {
      const res = await fetch(`${API_BASE}${isRequest ? "/requests/snow" : "/bookings"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && (isRequest ? data.requestId : data.bookingId)) {
        bookingSucceeded = true;
        if (isRequest) {
          // A request must never display the confirmed booking page.
          try { sessionStorage.removeItem("sorgulen_booking_retry"); } catch (_) {}
          successTitle.textContent = "Førespurnaden er motteken";
          successText.textContent = "Ingen tid er reservert. Vi gir deg beskjed om vi kan ta oppdraget.";
          bookingSelection?.classList.add("hidden");
          bookingSteps?.classList.add("hidden");
          bookingTitle.textContent = "Brøyteførespurnad";
          if (bookingLead) bookingLead.textContent = "Innsendinga er ferdig.";
          slotsWrap.classList.add("hidden");
          formWrap.classList.add("hidden");
          successWrap.classList.remove("hidden");
          successTitle.focus?.();
          return;
        }
        const summary = {
          serviceName: payload.serviceName, date: payload.date, time: payload.time,
          customerName: payload.customerName, customerPhone: payload.customerPhone,
          customerEmail: payload.customerEmail, comment: payload.comment,
        };
        try {
          sessionStorage.setItem("lastBookingSummary", JSON.stringify(summary));
          sessionStorage.removeItem("sorgulen_booking_retry");
        } catch (_) {
          try { localStorage.setItem("lastBookingSummary", JSON.stringify(summary)); } catch (_) {}
        }
        window.location.href = "booking-bekreftelse.html";
        return;
      }
      if (res.status === 409) {
        showMessage(data.error || "Tida er ikkje ledig lenger. Vel ei ny tid.", "error");
        await loadAvailability();
        return;
      }
      showMessage(data.error || (isRequest ? "Førespurnaden kunne ikkje sendast." : "Bestillinga kunne ikkje stadfestast. Prøv igjen."), "error");
    } catch (error) {
      // Retrying uses the *same* operationId, so an accepted request is
      // recognized instead of generating another booking and another email.
      showMessage("Nettverksfeil. Vi veit ikkje om innsendinga vart motteken. Prøv same knapp igjen – den same førespurnads-/bestillings-ID-en hindrar duplikat.", "error");
    } finally {
      bookingPending = false;
      if (!bookingSucceeded) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalText;
      }
    }
  }

  serviceSelect.addEventListener('change', () => {
    selectedService = allowedServices.find(s => String(s._id) === serviceSelect.value) || null;
    renderServiceChoice();
    setVisible(bookingOtherService, false);
    loadAvailability();
  });
  bookingDate.addEventListener('change', loadAvailability);
  [[bookingToday, todayOslo], [bookingTomorrow, () => maxDateOslo(1)]].forEach(([button, date]) => {
    button?.addEventListener("click", () => {
      if (bookingDate.disabled || !selectedService) return;
      bookingDate.value = date();
      loadAvailability();
    });
  });
  submitBtn.addEventListener('click', submitBooking);

  setDateLimits();
  bookingDate.disabled = true;
  serviceSelect.disabled = true;
  showMessage("Hentar tilgjengelege tenester …");
  loadServices().catch(() => {
    renderServiceChoice();
    setVisible(bookingFields, false);
    showMessage("Kunne ikkje hente tenester akkurat no. Last inn sida på nytt eller kontakt oss.", "error");
  });
})();