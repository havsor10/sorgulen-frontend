(function () {
  "use strict";
  const API_BASE = (window.CONFIG && window.CONFIG.API_BASE_URL) || "https://sorgulen-backend-2.onrender.com/api";
  const byId = function (id) { return document.getElementById(id); };
  const match = window.location.pathname.match(/\/utleie\/bestill\/([a-z0-9-]+)\/?$/i);
  const slug = (match ? match[1] : new URLSearchParams(location.search).get("produkt") || "").toLowerCase();
  const el = {
    loading: byId("rentalLoading"), error: byId("rentalError"), layout: byId("rentalLayout"),
    heading: byId("rentalHeading"), name: byId("rentalProductName"), image: byId("rentalImage"),
    prices: byId("rentalPrices"), link: byId("rentalProductLink"),
    form: byId("rentalForm"), start: byId("rentalStart"), end: byId("rentalEnd"),
    quantity: byId("rentalQuantity"), quantityLabel: byId("rentalQuantityLabel"),
    calendar: byId("rentalCalendarStatus"), quote: byId("rentalQuote"),
    quoteNote: byId("rentalQuoteNote"), submit: byId("rentalSubmit"), disabledReason: byId("rentalDisabledReason"),
    message: byId("rentalFormMessage"), consent: byId("rentalConsent"),
    success: byId("rentalSuccess"), successText: byId("rentalSuccessText"),
  };
  // Design-forhåndsvisning på Netlifys PR-domene; kan aldri sende ekte forespørsler.
  const demoMode = /^deploy-preview-\d+--/.test(location.hostname) &&
    new URLSearchParams(location.search).get("demo") === "1";

  async function demoProductFromPage() {
    const response = await fetch("/utleie/" + encodeURIComponent(slug) + ".html");
    if (!response.ok) throw new Error("Kunne ikkje hente produkt for førehandsvising.");
    const html = await response.text();
    const page = new DOMParser().parseFromString(html, "text/html");
    const name = page.querySelector(".product-panel h1");
    if (!name) throw new Error("Dette produktet har ikkje ei fast produktside.");
    function price(text) {
      const numbers = String(text || "").replace(/[^0-9]/g, "");
      return numbers ? Number(numbers) : null;
    }
    const titles = { Døgnleie: "day", Dagleie: "day" };
    const prices = {};
    page.querySelectorAll(".price-card").forEach(function (card) {
      const key = titles[card.querySelector("small")?.textContent.trim()];
      if (key) prices[key] = price(card.querySelector("strong")?.textContent);
    });
    const variants = Array.from(page.querySelectorAll(".variant-price-table tbody tr")).map(function (tr, index) {
      const cells = Array.from(tr.querySelectorAll("td"));
      if (cells.length < 2) return null;
      return { quantity: index + 1,
        prices: { day: price(cells[1].textContent) } };
    }).filter(Boolean);
    if (variants.length) Object.assign(prices, variants[0].prices);
    const image = page.querySelector(".product-main-image")?.getAttribute("src");
    const imageUrl = image ? new URL(image, new URL("/utleie/" + slug + ".html", location.origin)).pathname : "/assets/logo.png";
    return {
      slug: slug, title: name.textContent.trim(), capacity: variants.length || 1,
      prices: prices, variants: variants, imageUrl: imageUrl,
      productUrl: "/utleie/" + slug + ".html",
    };
  }

  let product = null;
  let policy = null;
  let serverQuote = null;
  let available = false;
  let checking = 0;
  let isChecking = false;
  let sending = false;

  function osloToday() {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const value = function (key) { return parts.find(function (p) { return p.type === key; }).value; };
    return value("year") + "-" + value("month") + "-" + value("day");
  }
  function addDays(iso, days) {
    const date = new Date(iso + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }
  function periodDays() {
    const start = el.start.value, end = el.end.value;
    if (!start || !end || start > end) return 0;
    return Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000);
  }
  function periodType() { return "overnight"; }
  function quantity() {
    return Number(el.quantity.value || 1);
  }
  function currency(value) {
    return Number(value).toLocaleString("nb-NO") + " kr";
  }
  function setMessage(message) {
    el.message.textContent = message || "";
    el.message.hidden = !message;
  }
  function setCalendar(message, good) {
    el.calendar.textContent = message;
    el.calendar.className = "rental-info" + (good === true ? " rental-success-status" : good === false ? " rental-error" : "");
  }
  function lockSend() {
    let reason = "";
    if (demoMode) reason = "Førehandsvising: Ingen førespurnad kan sendast.";
    else if (sending) reason = "Sender førespurnaden. Vent litt.";
    else if (!product) reason = "Vent til produktet er lasta.";
    else if (!datesValid()) reason = "Vel gyldig hente- og returdato.";
    else if (isChecking) reason = "Vent til pris og kalender er sjekka.";
    else if (!available) reason = "Kan ikkje sende: " + el.calendar.textContent;
    else if (!el.consent.checked) reason = "Kryss av at du har lese vilkåra for å kunne sende.";
    el.submit.disabled = Boolean(reason);
    if (el.disabledReason) {
      el.disabledReason.textContent = reason;
      el.disabledReason.hidden = !reason;
    }
  }
  function shortDate(iso) {
    return new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
      .format(new Date(iso + "T12:00:00Z"));
  }
  function rate() {
    if (!product) return null;
    const variant = (product.variants || []).find(function (v) { return v.quantity === quantity(); });
    const prices = variant ? variant.prices : product.prices || {};
    const n = prices.day;
    return Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : null;
  }
  function updateQuote() {
    const valid = datesValid(), days = periodDays(), price = rate();
    const total = demoMode ? (price == null ? null : price * days) : serverQuote?.estimatedPrice;
    el.quote.textContent = !valid ? "Velg datoer" : !demoMode && !serverQuote && isChecking ? "Beregner pris" : total == null ? "Pris ikke tilgjengelig" : currency(total);
    el.quoteNote.textContent = !valid ? "Retur må være minst dagen etter henting." : total == null ? "Pris må avklares før innsending." : days + " leiedøgn" + " × " + currency(demoMode ? price : serverQuote.dailyPrice);
    byId("rentalHandover").textContent = !policy ? "" : valid
      ? "Henting " + shortDate(el.start.value) + " kl. " + policy.handoverTime +
        " · Retur " + shortDate(el.end.value) + " senest kl. " + policy.handoverTime
      : "Henting og retur kl. " + policy.handoverTime + ". Retur tidlegast dagen etter henting.";
  }
  function showPrices() {
    el.prices.replaceChildren();
    const prices = product.prices || {};
    const labels = [["day", "Pris per leiedøgn"]];
    labels.forEach(function (pair) {
      const price = prices[pair[0]];
      if (!(Number(price) > 0)) return;
      const row = document.createElement("div");
      row.className = "rental-price-row";
      const label = document.createElement("span");
      label.textContent = pair[1] + (product.variants && product.variants.length ? " frå (1 drill)" : "");
      const value = document.createElement("strong");
      value.textContent = currency(price);
      row.append(label, value);
      el.prices.appendChild(row);
    });
    if (!el.prices.children.length) {
      const note = document.createElement("p");
      note.className = "rental-muted";
      note.textContent = product.priceNote || "Pris avtalast før bestilling.";
      el.prices.appendChild(note);
    }
    el.quantityLabel.hidden = product.capacity <= 1;
    el.quantity.replaceChildren();
    for (let i = 1; i <= Math.min(3, product.capacity); i++) {
      const option = document.createElement("option");
      option.value = String(i);
      option.textContent = i + (i === 1 ? " drill" : " driller");
      el.quantity.appendChild(option);
    }
    updateQuote();
  }
  function adjustDates() {
    const start = el.start.value;
    el.end.min = addDays(start || policy?.earliestStart || osloToday(), 1);
    el.end.max = start ? addDays(start, 60) : addDays(osloToday(), 424);
    if (start && el.end.value && el.end.value <= start) el.end.value = addDays(start, 1);
  }
  function datesValid() {
    const start = el.start.value;
    const end = el.end.value;
    if (!start || !end || start >= end || start < (policy?.earliestStart || osloToday()) || start > addDays(policy?.earliestStart || osloToday(), 365)) return false;
    const days = periodDays();
    return days >= 1 && days <= 60;
  }
  async function checkAvailability() {
    if (demoMode) {
      available = false;
      lockSend();
      updateQuote();
      return;
    }
    const current = ++checking;
    available = false;
    serverQuote = null;
    isChecking = false;
    lockSend();
    setMessage("");
    updateQuote();
    if (!el.start.value || !el.end.value) {
      setCalendar("Velg fra- og til-dato for å sjekke kalenderen.");
      return;
    }
    if (!datesValid()) {
      setCalendar("Velg gyldige datoer. Du kan forespørre inntil 60 dager om gongen.", false);
      return;
    }
    isChecking = true;
    setCalendar("Kontrollerer leigekalenderen …");
    updateQuote();
    lockSend();
    try {
      const qs = new URLSearchParams({
        startDate: el.start.value, endDate: el.end.value,
        periodType: periodType(), quantity: String(quantity()),
      });
      const response = await fetch(API_BASE + "/rentals/" + encodeURIComponent(slug) + "/availability?" + qs.toString());
      const data = await response.json().catch(function () { return {}; });
      if (current !== checking) return;
      if (!response.ok) throw new Error(data.error || "Kan ikkje kontrollere datoane akkurat no.");
      if (data.handoverTime !== policy.handoverTime || data.rentalDays !== periodDays()) throw new Error("Pris og dato kunne ikke bekreftes. Oppdater siden.");
      isChecking = false;
      serverQuote = data;
      available = data.available === true && Number.isFinite(data.estimatedPrice) && data.estimatedPrice > 0;
      updateQuote();
      setCalendar(data.estimatedPrice == null ? "Produktet mangler døgnpris. Kontakt oss." : available
        ? "Utstyret er ledig i kalenderen for vald periode. Førespurnaden må framleis godkjennast."
        : "Utstyret er allereie reservert i heile eller delar av perioden. Vel andre datoar.", available);
      lockSend();
    } catch (error) {
      if (current !== checking) return;
      available = false;
      serverQuote = null;
      isChecking = false;
      updateQuote();
      setCalendar(error.message || "Kunne ikkje kontrollere tilgjengelegheit.", false);
      lockSend();
    }
  }

  async function loadProduct() {
    if (!/^[a-z0-9-]{1,160}$/.test(slug)) throw new Error("Du må velje eit utleigeprodukt.");
    if (demoMode) {
      product = await demoProductFromPage();
      policy = { handoverTime: "12:00", earliestStart: osloToday() };
    } else {
      const response = await fetch(API_BASE + "/rentals/" + encodeURIComponent(slug));
      const data = await response.json().catch(function () { return {}; });
      if (!response.ok || !data.product) throw new Error(data.error || "Produktet er ikkje tilgjengeleg.");
      product = data.product;
      policy = data.rentalPolicy;
      if (!policy || policy.periodType !== "overnight") throw new Error("Utleiesystemet oppdateres. Prøv igjen senere.");
    }
    el.loading.hidden = true;
    el.layout.hidden = false;
    el.heading.textContent = "Leieforespørsel: " + product.title;
    el.name.textContent = product.title;
    document.title = "Leieforespørsel: " + product.title + " | Sørgulen Industriservice";
    el.image.alt = product.title;
    const url = String(product.imageUrl || "");
    if (url.startsWith("/") || /^https:\/\//i.test(url)) el.image.src = url;
    el.link.href = String(product.productUrl || "").startsWith("/utleie/") ? product.productUrl : "/utleie/";
    showPrices();
    el.start.min = policy.earliestStart;
    el.start.max = addDays(policy.earliestStart, 365);
    if (!el.start.value || el.start.value < policy.earliestStart) el.start.value = policy.earliestStart;
    if (!el.end.value) el.end.value = addDays(el.start.value, 1);
    adjustDates();
    if (demoMode) {
      el.heading.textContent = "Førehandsvising – " + product.title;
      setCalendar("FØREHANDSVISING: Dette viser berre utforming, datoar og prisar. Kalender, innsending og e-post er ikkje aktive i demoen.");
      el.submit.textContent = "Kun førehandsvising – innsending deaktivert";
      updateQuote();
      lockSend();
      return;
    }
    checkAvailability();
  }

  el.start.addEventListener("change", function () {
    adjustDates();
    checkAvailability();
  });
  el.end.addEventListener("change", checkAvailability);
  el.quantity.addEventListener("change", function () {
    updateQuote();
    checkAvailability();
  });
  el.consent.addEventListener("change", lockSend);
  el.form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (demoMode || sending || !product) return;
    if (!datesValid() || !available) {
      setMessage("Vel gyldige og ledige datoar først.");
      return;
    }
    if (!el.form.reportValidity() || !el.consent.checked) {
      setMessage("Fyll inn kontaktinformasjon og stadfest at du har lese vilkåra.");
      return;
    }
    const customerName = byId("rentalCustomerName").value.trim();
    const customerPhone = byId("rentalPhone").value.trim();
    const customerEmail = byId("rentalEmail").value.trim();
    if (!customerName || !customerPhone || !customerEmail) {
      setMessage("Fyll inn namn, telefon og e-post.");
      return;
    }
    sending = true;
    const submittedStart = el.start.value, submittedEnd = el.end.value;
    el.start.disabled = el.end.disabled = el.quantity.disabled = true;
    lockSend();
    el.submit.textContent = "Sender førespurnad …";
    setMessage("");
    try {
      const response = await fetch(API_BASE + "/rentals/bookings", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productSlug: product.slug, periodType: periodType(), quantity: quantity(),
          startDate: el.start.value, endDate: el.end.value,
          customerName, customerPhone, customerEmail,
          customerNote: byId("rentalNote").value.trim(),
        }),
      });
      const data = await response.json().catch(function () { return {}; });
      if (!response.ok || !data.ok) {
        if (response.status === 409) await checkAvailability();
        throw new Error(data.error || "Vi fekk ikkje registrert førespurnaden. Prøv igjen.");
      }
      el.layout.hidden = true;
      el.success.hidden = false;
      el.successText.textContent = product.title + " · " + shortDate(submittedStart) + " kl. " + data.handoverTime + " til " + shortDate(submittedEnd) + " kl. " + data.handoverTime + " – " + data.rentalDays + " leiedøgn – " + currency(data.estimatedPrice) +
        " · Referanse " + (data.reference || "");
      el.success.querySelector("h2")?.focus({ preventScroll: true });
      el.success.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      setMessage(error.message || "Noko gjekk gale. Prøv igjen.");
    } finally {
      sending = false;
      el.start.disabled = el.end.disabled = el.quantity.disabled = false;
      el.submit.textContent = "Send leieforespørsel";
      lockSend();
    }
  });
  const today = osloToday();
  el.start.min = today;
  el.start.max = addDays(today, 365);
  el.end.min = today;
  el.end.max = addDays(today, 425);
  loadProduct().catch(function (error) {
    el.loading.hidden = true;
    el.layout.hidden = true;
    el.error.textContent = error.message || "Kunne ikkje hente produktet. Prøv igjen seinare.";
    el.error.hidden = false;
  });
}());
