(() => {
  "use strict";
  const byId = (id) => document.getElementById(id);
  const date = byId("grantDate");
  const dateLabel = byId("grantDateDisplay");
  const label = byId("grantLabel");
  const submit = byId("grantSubmit");
  const list = byId("grantList");
  const listStatus = byId("grantListStatus");
  const notice = byId("grantNotice");
  const secret = byId("grantSecret");
  const token = byId("grantToken");
  const expiry = byId("grantExpiry");
  const link = byId("grantDriverLink");
  const apiBase = ((window.CONFIG && window.CONFIG.API_BASE_URL) || "https://sorgulen-backend-2.onrender.com/api").replace(/\/$/, "");
  let listed = 0;
  let shownGrant = null;

  const adminKey = () => (localStorage.getItem("sorgulen_admin_key") || "").trim();
  const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit" });
  const timeFormat = new Intl.DateTimeFormat("nb-NO", { timeZone: "Europe/Oslo", dateStyle: "medium", timeStyle: "short" });
  function today() {
    const parts = Object.fromEntries(dateFormat.formatToParts(new Date()).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  function displayDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return "";
    const parsed = new Date(value + "T12:00:00Z");
    if (!Number.isFinite(parsed.getTime())) return "";
    return new Intl.DateTimeFormat("nn-NO", { dateStyle: "long", timeZone: "Europe/Oslo" }).format(parsed);
  }
  function dateTime(value) {
    const parsed = new Date(value || "");
    return Number.isFinite(parsed.getTime()) ? timeFormat.format(parsed) : "ukjent";
  }
  function show(message, type = "success") {
    notice.hidden = !message;
    notice.textContent = message;
    notice.className = `snow-notice is-${type}`;
  }
  function clearSecret() {
    token.value = "";
    expiry.textContent = "";
    shownGrant = null;
    secret.hidden = true;
  }
  async function request(path = "", method = "GET", body) {
    const key = adminKey();
    if (!key) {
      window.location.replace("login.html");
      throw new Error("Logg inn i vanleg admin først.");
    }
    const response = await fetch(`${apiBase}/admin/snow-driver/grants${path}`, {
      method, cache: "no-store", credentials: "omit",
      headers: { "x-admin-key": key, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if ([401, 403].includes(response.status)) throw new Error("Du må logge inn med eigartilgang i vanleg admin.");
    if (response.status === 400) throw new Error("Kontroller namnet. Vel dagens dato eller ein dato innan dei neste 14 dagane.");
    if (!response.ok) throw new Error("Brøyteadmin svarte ikkje som venta. Oppdater lista og prøv igjen.");
    return response.status === 204 ? {} : response.json();
  }
  function errorText(err) {
    return err instanceof TypeError ? "Ingen kontakt med brøyteadmin. Sjekk nettet og prøv igjen." : err.message;
  }
  function renderRows(grants) {
    for (const row of grants) {
      const line = document.createElement("li");
      const details = document.createElement("div");
      const name = document.createElement("strong");
      const status = document.createElement("p");
      name.textContent = row.label || "Sjåfør";
      const end = new Date(row.expiresAt || "");
      const active = !row.revokedAt && Number.isFinite(end.getTime()) && end.getTime() > Date.now();
      status.textContent = row.revokedAt ? "Tilgang trekt tilbake" : active ? `Aktiv til ${dateTime(row.expiresAt)}` : "Tilgang utgått";
      details.append(name, status);
      line.append(details);
      if (active && row._id) {
        const revoke = document.createElement("button");
        revoke.type = "button";
        revoke.className = "snow-danger";
        revoke.textContent = "Trekk tilbake";
        revoke.setAttribute("aria-label", `Trekk tilbake tilgang for ${name.textContent}`);
        revoke.addEventListener("click", async () => {
          if (!window.confirm(`Trekk tilbake tilgangen for ${name.textContent}?`)) return;
          revoke.disabled = true;
          try {
            await request(`/${encodeURIComponent(row._id)}/revoke`, "POST");
            if (shownGrant === String(row._id)) clearSecret();
            show("Tilgangen er trekt tilbake.");
            await refreshList();
          } catch (err) {
            show(errorText(err), "error");
            revoke.disabled = false;
          }
        });
        line.append(revoke);
      }
      list.append(line);
    }
  }
  async function refreshList() {
    const selected = date.value;
    dateLabel.textContent = displayDate(selected) ? `Vald dato: ${displayDate(selected)}` : "Vel ein dato.";
    const id = ++listed;
    list.replaceChildren();
    if (!selected) {
      listStatus.textContent = "Vel ein dato for å sjå tilgangane.";
      return;
    }
    listStatus.textContent = "Hentar tilgangar …";
    try {
      const data = await request(`?roundDate=${encodeURIComponent(selected)}`);
      if (id !== listed) return;
      if (!Array.isArray(data.grants)) throw new Error("Tilgangslista kunne ikkje lesast.");
      renderRows(data.grants);
      listStatus.textContent = data.grants.length ? "" : "Ingen tilgangar for denne datoen.";
    } catch (err) {
      if (id === listed) listStatus.textContent = errorText(err);
    }
  }
  async function copy(value, field) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      show(field ? "Vaktkoden er kopiert." : "Lenkja er kopiert.");
    } catch {
      if (field) {
        field.focus();
        field.select();
        show("Vaktkoden er merkt. Bruk Kopier på eininga di.", "warning");
      } else {
        show("Hald inne på «Opne sjåførsida» og kopier lenkja derfrå.", "warning");
      }
    }
  }

  if (!adminKey()) {
    window.location.replace("login.html");
    return;
  }
  date.value = today();
  byId("grantCreate").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled || !date.value || !label.value.trim()) return;
    const current = today();
    const last = new Date(Date.parse(current + "T00:00:00Z") + 14 * 86400000).toISOString().slice(0, 10);
    if (date.value < current || date.value > last) {
      show("Vel dagens dato eller ein dato innan dei neste 14 dagane.", "error");
      return;
    }
    if (!secret.hidden && !window.confirm("Den førre vaktkoden blir skjult. Vil du lage ein ny vaktkode?")) return;
    submit.disabled = true;
    clearSecret();
    show("Lagar tilgang …");
    try {
      const { grant, token: newToken } = await request("", "POST", { roundDate: date.value, label: label.value.trim() });
      if (!grant?._id || typeof newToken !== "string" || !newToken) throw new Error("Vaktkoden kom ikkje fram. Oppdater lista før du prøver igjen.");
      shownGrant = String(grant._id);
      token.value = newToken;
      expiry.textContent = `Vaktkoden gjeld for ${displayDate(grant.roundDate || date.value)} og går ut ${dateTime(grant.expiresAt)}.`;
      secret.hidden = false;
      label.value = "";
      show("Tilgangen er laga. Kopier vaktkoden før du lukkar sida.");
      await refreshList();
    } catch (err) {
      show(errorText(err), "error");
    } finally {
      submit.disabled = false;
    }
  });
  date.addEventListener("change", refreshList);
  byId("grantRefresh").addEventListener("click", refreshList);
  byId("grantCopyToken").addEventListener("click", () => copy(token.value, token));
  byId("grantCopyLink").addEventListener("click", () => copy(link.href));
  byId("grantHide").addEventListener("click", () => {
    clearSecret();
    show("Vaktkoden er skjult. Tilgangen er framleis aktiv fram til utløp eller til du trekkjer han tilbake.");
  });
  window.addEventListener("pagehide", clearSecret);
  void refreshList();
})();
