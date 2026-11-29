(function () {
  "use strict";

  const mount = document.getElementById("adminShell");
  if (!mount) return;

  function ensureAsset(tagName, attrs) {
    const key = attrs.href || attrs.src;
    if (key && document.querySelector(`${tagName}[href="${key}"],${tagName}[src="${key}"]`)) return;
    const node = document.createElement(tagName);
    Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
    document.head.appendChild(node);
  }

  const page = mount.dataset.page || "";
  const modeParams = new URLSearchParams(window.location.search);
  if (modeParams.get("from") === "field") localStorage.setItem("sorgulen_admin_mode", "field");
  if (page === "home" && modeParams.get("from") !== "field") localStorage.setItem("sorgulen_admin_mode", "full");

  const fieldContext = modeParams.get("from") === "field" || localStorage.getItem("sorgulen_admin_mode") === "field";
  const adminHomeHref = fieldContext ? "felt.html" : "oversikt.html";
  const modeSwitchHref = fieldContext ? "oversikt.html" : "felt.html";
  const modeSwitchLabel = fieldContext ? "Komplett admin" : "Feltadmin";
  const modeSwitchMode = fieldContext ? "full" : "field";

  ensureAsset("link", { rel: "stylesheet", href: "operations.css?v=20261004-actions1" });
  // Oppdrag og kunderegister utan AI-bobler og sekundære sidepanel.
  if (!["jobs", "customers", "home"].includes(page)) ensureAsset("link", { rel: "stylesheet", href: "ai-universal.css?v=20261002-u1" });
  ensureAsset("link", { rel: "manifest", href: "manifest.webmanifest" });
  ensureAsset("link", { rel: "apple-touch-icon", href: "../assets/logo.png" });
  if (!["home", "inventory", "snow", "jobs"].includes(page)) ensureAsset("script", { src: "operations-ui.js?v=20261004-lock2" });
  if (page === "jobs") ensureAsset("script", { src: "inventory-material-edit.js?v=20260904-snow1" });

  function groupForPage(value) {
    if (["bookings", "rental-bookings", "requests", "mailbox"].includes(value)) return "incoming";
    if (["invoices", "fiken"].includes(value)) return "economy";
    return value;
  }

  const activeGroup = groupForPage(page);
  const navItems = [
    { key: "home", href: adminHomeHref, label: fieldContext ? "Felt" : "Oversikt" },
    { key: "jobs", href: "oppdrag.html", label: "Oppdrag" },
    { key: "customers", href: "kunder.html", label: "Kunder" },
    { key: "incoming", href: "foresporsler.html", label: "Innkommende" },
    { key: "economy", href: "oversikt.html#okonomi", label: "Økonomi" },
  ];
  const officeContext = document.documentElement.dataset.adminTheme === "office";
  const primaryNavItems = navItems.filter((item) => ["home", "jobs", "customers", "economy"].includes(item.key));
  const mobileItems = officeContext ? [
    {key:"home",href:adminHomeHref,label:"Oversikt"},
    {key:"incoming",href:"oversikt.html#innboks",label:"Oppfølging"},
    {key:"plan",href:"oversikt.html#plan",label:"Plan"},
    {key:"jobs",href:"oppdrag.html",label:"Oppdrag"}
  ] : primaryNavItems;
  const mobileActiveGroup=officeContext&&page==="home"?"jobs":activeGroup;
  const activeClass = (key) => key === mobileActiveGroup ? " is-active" : "";
  const activeAttr = (key) => key === mobileActiveGroup ? ' aria-current="page"' : "";
  const pageClass = (key) => key === page ? " is-active" : "";
  const badge = (key) => `<span class="admin-nav-badge" data-admin-badge="${key}" hidden></span>`;

  function mobileIcon(key) {
    return ({ home: "⌂", jobs: "◷", customers: "◎", incoming: "↘", economy: "▤", plan:"▦" })[key] || "•";
  }

  const secondaryPages = ["bookings", "rental-bookings", "requests", "mailbox", "inventory", "snow", "notifications", "portal", "fiken", "website", "more"];
  const moreIsActive = secondaryPages.includes(page);

  document.body.classList.add("admin-app");
  document.body.dataset.adminContext = fieldContext ? "field" : "full";
  document.body.dataset.adminSection = page;
  const fieldDeskGroups = [
    ["ARBEID", [["control","◫","Arbeidsoversikt","oversikt.html"],["attention","↘","Må håndteres","oversikt.html#innboks"],["home","◷","Aktivt arbeid","hjem.html"],["plan","▦","Planlegging","oversikt.html#plan"],["jobs","▤","Oppdrag","oppdrag.html"],["cases","◎","Saksregister","oversikt.html#saker"],["customers","◎","Kunder","kunder.html"]]],
    ["DRIFT OG SALG", [["snow","❄","Brøyting","broyting.html"+(fieldContext?"?from=field":"")],["bookings","▣","Bookinger","admin-dashboard.html"],["requests","↘","Prisforespørsler","foresporsler.html"],["rental-bookings","◇","Utleie","utleie-bestillinger.html"],["inventory","▧","Lager","lager.html"],["mailbox","✉","Innboks","innboks.html"]]],
    ["ØKONOMI OG SYSTEM", [["economy","◉","Økonomisenter","oversikt.html#okonomi"],["invoices","▤","Fakturaer","fakturaer.html"],["fiken","◈","Fiken / bank","fiken.html"],["portal","↗","Kundeportal","kundeportal.html"],["website","◫","Nettside / AI","nettside.html"],["more","▥","Statistikk","statistikk.html"],["notifications","⚙","Varslinger","varslinger.html"],["autopilot","✦","Autopilot","autopilot.html"]]]
  ];
  const officeGroups = [
    ["ARBEID",[["control","◫","Arbeidsoversikt","oversikt.html"],["incoming","↘","Må håndteres","oversikt.html#innboks"],["plan","▦","Planlegging","oversikt.html#plan"],["jobs","▤","Oppdrag","oppdrag.html"],["snow","❄","Brøyting","broyting.html?from=field"]]],
    ["VIRKSOMHET",[["cases","◎","Saksregister","oversikt.html#saker"],["control-review","✓","Prosjektkontroll","oversikt.html#kontroll"],["customers","◎","Kunder og salg","oversikt.html#kunder"],["economy","◉","Økonomi","oversikt.html#okonomi"],["purchases","▧","Innkjøp og bilag","oversikt.html#innkjop"],["inventory","◇","Maskiner og lager","oversikt.html#ressurser"]]],
    ["INNSTILLINGER",[["system","⚙","System og verktøy","oversikt.html#system"]]]
  ];
  const deskGroups=officeContext?officeGroups:fieldDeskGroups;
  const officeParent=({home:"jobs",jobs:"jobs",bookings:"incoming",requests:"incoming",mailbox:"incoming","rental-bookings":"customers",customers:"customers",portal:"customers",invoices:"economy",fiken:"economy",inventory:"inventory",website:"system",notifications:"system",more:"system",autopilot:"system",snow:"snow"})[page]||"system";
  const contextLinks={
   jobs:[["Aktivt arbeid","hjem.html"],["Alle oppdrag","oppdrag.html"],["Saksregister","oversikt.html#saker"],["Prosjektkontroll","oversikt.html#kontroll"],["Planlegging","oversikt.html#plan"]],
   incoming:[["Må håndteres","oversikt.html#innboks"],["Bookinger","admin-dashboard.html"],["Prisforespørsler","foresporsler.html"],["Innboks","innboks.html"]],
   customers:[["Kunder og salg","oversikt.html#kunder"],["Kunderegister","kunder.html"],["Kundeportal","kundeportal.html"],["Utleie","utleie-bestillinger.html"]],
   economy:[["Økonomisenter","oversikt.html#okonomi"],["Innkjøp og bilag","oversikt.html#innkjop"],["Fakturaer","fakturaer.html"],["Ny faktura","faktura-ny.html"],["Fiken / bank","fiken.html"]],
   inventory:[["Maskiner og lager","oversikt.html#ressurser"],["Innkjøp og bilag","oversikt.html#innkjop"],["Lagerbeholdning","lager.html"],["Utleie","utleie-bestillinger.html"]],
   system:[["System og verktøy","oversikt.html#system"],["Nettside / priser","nettside.html"],["AI Studio","ai-studio.html"],["Autopilot","autopilot.html"],["Statistikk","statistikk.html"],["Varslinger","varslinger.html"]]
  };
  const currentFile=location.pathname.split("/").pop();
  const currentTab=({ "faktura-detalj.html":"fakturaer.html","faktura-rediger.html":"fakturaer.html","kunde.html":"kunder.html","order-detail.html":"admin-dashboard.html","map.html":"admin-dashboard.html"})[currentFile]||currentFile;
  const sideCurrent=k=>officeContext?k===officeParent:k===page;
  const officeSubnav=officeContext&&contextLinks[officeParent]?'<nav class="office-context-nav" aria-label="Arbeidsområdets sider">'+contextLinks[officeParent].map(([label,href])=>`<a href="${href}"${href===currentTab?' aria-current="page"':''}>${label}</a>`).join("")+'</nav>':"";
  const pageTitles = {home:"Mine aktive oppdrag",jobs:"Oppdrag",customers:"Kunder",snow:"Brøyting",bookings:"Bookinger",requests:"Prisforespørsler",mailbox:"Innboks",inventory:"Lager",invoices:"Fakturaer",fiken:"Fiken / bank",portal:"Kundeportal",website:"Nettside / AI",more:"Statistikk",notifications:"Varslinger","rental-bookings":"Utleie",autopilot:"Autopilot"};
  if (!["jobs", "customers", "home"].includes(page)) ensureAsset("script", { src: "ai-universal.js?v=20261002-u1" });
  ensureAsset("script", { src: "actionable-warnings.js?v=20261004-actions1" });

  mount.innerHTML = `
    <aside class="enterprise-side" aria-label="Virksomhetsnavigasjon">
      <a class="enterprise-side-brand" href="oversikt.html"><img src="../assets/logo.png" alt="" width="42" height="42"><span><strong>SØRGULEN</strong><small>INDUSTRISERVICE · TEST</small></span></a>
      <nav>${deskGroups.map(([title,items])=>'<div class="enterprise-side-group"><p>'+title+'</p>'+items.map(([k,icon,label,href])=>`<a href="${href}"${sideCurrent(k)?' aria-current="location"':''}><span aria-hidden="true">${icon}</span><strong>${label}</strong>${badge(k)}</a>`).join("")+'</div>').join("")}</nav>
      <div class="enterprise-side-foot"><a href="felt.html" data-admin-mode="field">↔ Feltadmin</a><a href="login.html" data-enterprise-logout>Logg ut</a><small>Isolert testmiljø</small></div>
    </aside>
    <header class="admin-app-header">
      <div class="admin-header-inner">
        <a class="admin-brand" href="${adminHomeHref}" aria-label="Sørgulen admin – hjem">
          <span>Sørgulen Industriservice</span>
          <strong>${pageTitles[page] || "Admin"}</strong>
        </a>
        <nav class="admin-desktop-nav" aria-label="Hovednavigasjon">
          ${primaryNavItems.map((item) => `<a class="admin-nav-link${activeClass(item.key)}" href="${item.href}"${activeAttr(item.key)}><span>${item.label}</span>${badge(item.key)}</a>`).join("")}
        </nav>
        <div class="admin-header-actions">
          <a class="admin-quiet-action admin-enterprise-link" href="oversikt.html">Arbeidsoversikt</a>
          <a class="admin-quiet-action" href="${modeSwitchHref}" data-admin-mode="${modeSwitchMode}"><span>${modeSwitchLabel}</span></a>
          <button class="admin-quiet-action admin-more-desktop${moreIsActive ? " is-active" : ""}" id="adminMoreDesktopButton" type="button" aria-expanded="false" aria-controls="adminMoreMenu">Mer ${badge("more")}</button>
        </div>
      </div>
    </header>
    ${officeSubnav}

    <nav class="admin-mobile-nav" aria-label="Mobilnavigasjon">
      ${mobileItems.map((item) => `<a class="admin-mobile-link${activeClass(item.key)}" href="${item.href}"${activeAttr(item.key)}><span class="admin-mobile-icon" aria-hidden="true">${mobileIcon(item.key)}</span><span class="admin-mobile-label">${item.label}</span>${badge(item.key)}</a>`).join("")}
      <button class="admin-mobile-link${moreIsActive || activeGroup === "incoming" ? " is-active" : ""}" id="adminMoreButton" type="button" aria-expanded="false" aria-controls="adminMoreMenu">
        <span class="admin-mobile-icon" aria-hidden="true">•••</span><span class="admin-mobile-label">Mer</span>${badge("more")}
      </button>
    </nav>

    <div class="admin-menu-backdrop" id="adminMenuBackdrop" hidden></div>
    <aside class="admin-more-menu" id="adminMoreMenu" aria-label="Flere adminvalg" aria-hidden="true">
      <div class="admin-more-head"><strong>Mer</strong><button id="adminMoreClose" class="admin-icon-button" type="button" aria-label="Lukk meny">×</button></div>

      <a class="admin-more-link admin-more-mode" href="${modeSwitchHref}" data-admin-mode="${modeSwitchMode}"><span>${modeSwitchLabel}</span><span aria-hidden="true">›</span></a>

      <div class="admin-more-group admin-more-group-primary">
        <p class="admin-more-group-title">Virksomhetsstyring</p>
        <a class="admin-more-link" href="oversikt.html#saker"><span>Saksregister</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link" href="oversikt.html#kontroll"><span>Prosjektkontroll</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link" href="oversikt.html"><span>Arbeidsoversikt</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link" href="oversikt.html#plan"><span>Planlegging</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link" href="oversikt.html#okonomi"><span>Økonomisenter</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link" href="oversikt.html#innkjop"><span>Innkjøp og bilag</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link" href="oversikt.html#ressurser"><span>Maskiner og lager</span><span aria-hidden="true">›</span></a>
        <p class="admin-more-group-title">Må håndteres</p>
        <a class="admin-more-link" href="oversikt.html#innboks"><span>Samlet oppfølging</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link" href="kunder.html"><span>Kunderegister</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link${pageClass("requests")}" href="foresporsler.html"><span>Prisforespørsler</span><span class="admin-more-tail">${badge("requests")}<span aria-hidden="true">›</span></span></a>
        <a class="admin-more-link${pageClass("bookings")}" href="admin-dashboard.html"><span>Bookinger</span><span class="admin-more-tail">${badge("bookings")}<span aria-hidden="true">›</span></span></a>
        <a class="admin-more-link${pageClass("mailbox")}" href="innboks.html"><span>Innboks</span><span class="admin-more-tail">${badge("mailbox")}<span aria-hidden="true">›</span></span></a>
      </div>

      <div class="admin-more-group">
        <p class="admin-more-group-title">Drift</p>
        <a class="admin-more-link" href="hjem.html"><span>Mine aktive oppdrag</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link" href="oppdrag.html"><span>Alle oppdrag</span><span aria-hidden="true">›</span></a>
        <a class="admin-more-link${pageClass("snow")}" href="broyting.html"><span>Brøyting</span><span class="admin-more-tail">${badge("snow")}<span aria-hidden="true">›</span></span></a>
        <a class="admin-more-link${pageClass("inventory")}" href="lager.html"><span>Lager</span><span class="admin-more-tail">${badge("inventory")}<span aria-hidden="true">›</span></span></a>
      </div>

      <div class="admin-more-group">
        <p class="admin-more-group-title">Økonomi</p>
        <a class="admin-more-link${activeClass("economy")}" href="fakturaer.html"><span>Fakturaer</span><span class="admin-more-tail">${badge("economy")}<span aria-hidden="true">›</span></span></a>
        <a class="admin-more-link${pageClass("fiken")}" href="fiken.html"><span>Fiken / regnskap</span><span aria-hidden="true">›</span></a>
      </div>

      <details class="admin-more-advanced">
        <summary>System og sjeldnere valg <span aria-hidden="true">⌄</span></summary>
        <div class="admin-more-advanced-body">
          <a class="admin-more-link${pageClass("rental-bookings")}" href="utleie-bestillinger.html"><span>Utleiebestillinger</span><span aria-hidden="true">›</span></a>
          <a class="admin-more-link" href="autopilot.html"><span>Autopilot</span><span aria-hidden="true">›</span></a>
          <a class="admin-more-link" href="ai-studio.html"><span>AI Studio</span><span aria-hidden="true">›</span></a>
          <a class="admin-more-link" href="statistikk.html"><span>Statistikk</span><span aria-hidden="true">›</span></a>
          <a class="admin-more-link${pageClass("website")}" href="nettside.html"><span>Nettside / priser</span><span aria-hidden="true">›</span></a>
          <a class="admin-more-link${pageClass("portal")}" href="kundeportal.html"><span>Kundeportal</span><span aria-hidden="true">›</span></a>
          <a class="admin-more-link${pageClass("notifications")}" href="varslinger.html"><span>Varslingsinnstillinger</span><span aria-hidden="true">›</span></a>
        </div>
      </details>

      <a class="admin-more-link admin-menu-logout" id="logoutBtn" href="login.html"><span>Logg ut</span><span aria-hidden="true">›</span></a>
    </aside>
  `;

  document.querySelectorAll('[data-admin-mode="field"]').forEach((link) => {
    link.addEventListener("click", () => localStorage.setItem("sorgulen_admin_mode", "field"));
  });
  document.querySelectorAll('[data-admin-mode="full"]').forEach((link) => {
    link.addEventListener("click", () => localStorage.setItem("sorgulen_admin_mode", "full"));
  });

  const moreButton = document.getElementById("adminMoreButton");
  const moreDesktopButton = document.getElementById("adminMoreDesktopButton");
  const moreMenu = document.getElementById("adminMoreMenu");
  const backdrop = document.getElementById("adminMenuBackdrop");
  const closeButton = document.getElementById("adminMoreClose");

  function setMenu(open) {
    moreButton?.setAttribute("aria-expanded", String(open));
    moreDesktopButton?.setAttribute("aria-expanded", String(open));
    moreMenu.setAttribute("aria-hidden", String(!open));
    moreMenu.classList.toggle("is-open", open);
    backdrop.hidden = !open;
    document.body.classList.toggle("admin-menu-open", open);
    if (open) closeButton.focus();
  }

  function showBadge(key, value) {
    const count = Math.max(0, Number(value) || 0);
    document.querySelectorAll(`[data-admin-badge="${key}"]`).forEach((node) => {
      node.hidden = count <= 0;
      node.textContent = count > 99 ? "99+" : String(count);
      node.setAttribute("aria-label", `${count} ting krever handling`);
    });
  }

  async function fetchJson(url, adminKey) {
    try {
      const response = await fetch(url, { headers: { "x-admin-key": adminKey } });
      if (!response.ok) return null;
      return response.json();
    } catch (_) { return null; }
  }

  async function loadBadges() {
    const adminKey = (localStorage.getItem("sorgulen_admin_key") || "").trim();
    if (!adminKey) return;
    const apiBase = (window.CONFIG && window.CONFIG.API_BASE_URL) || "https://sorgulen-backend-2.onrender.com/api";
    const [operations, inventory, snow, mailbox] = await Promise.all([
      fetchJson(`${apiBase}/admin/operations/notifications`, adminKey),
      fetchJson(`${apiBase}/admin/inventory/summary`, adminKey),
      fetchJson(`${apiBase}/admin/snow/state`, adminKey),
      fetchJson(`${apiBase}/admin/mailbox/summary`, adminKey),
    ]);

    if (operations) {
      Object.entries(operations.badges || {}).forEach(([key, value]) => showBadge(key, value));
      window.dispatchEvent(new CustomEvent("sorgulen:notifications", { detail: operations }));
    }

    const inventoryCount = Math.max(0, Number(inventory?.lowStockCount) || 0);
    const snowCount = Math.max(0, Number(snow?.summary?.queued) || 0);
    const mailboxCount = Math.max(0, Number(mailbox?.counts?.attention) || 0);
    const bookingCount = Math.max(0, Number(operations?.badges?.bookings) || 0);
    const requestCount = Math.max(0, Number(operations?.badges?.requests) || 0);
    const invoiceCount = Math.max(0, Number(operations?.badges?.invoices) || 0);

    showBadge("inventory", inventoryCount);
    showBadge("snow", snowCount);
    showBadge("mailbox", mailboxCount);
    showBadge("incoming", bookingCount + requestCount + mailboxCount);
    showBadge("economy", invoiceCount);

    const existingMore = Math.max(0, Number(operations?.badges?.more) || 0);
    showBadge("more", existingMore + inventoryCount + snowCount);
  }

  const toggleMenu = () => setMenu(!moreMenu.classList.contains("is-open"));
  moreButton?.addEventListener("click", toggleMenu);
  moreDesktopButton?.addEventListener("click", toggleMenu);
  closeButton.addEventListener("click", () => setMenu(false));
  backdrop.addEventListener("click", () => setMenu(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && moreMenu.classList.contains("is-open")) setMenu(false);
  });

  document.querySelector("[data-enterprise-logout]")?.addEventListener("click", () => localStorage.removeItem("sorgulen_admin_key"));
  document.getElementById("logoutBtn")?.addEventListener("click", () => {
    localStorage.removeItem("sorgulen_admin_key");
  });

  document.addEventListener("click", (event) => {
    const opener = event.target.closest("[data-admin-open]");
    const closer = event.target.closest("[data-admin-close]");
    if (opener) {
      const panel = document.querySelector(opener.dataset.adminOpen);
      if (!panel) return;
      panel.classList.remove("hidden");
      panel.removeAttribute("hidden");
      opener.setAttribute("aria-expanded", "true");
      panel.querySelector("input,select,textarea,button")?.focus();
    }
    if (closer) {
      const panel = closer.closest("[data-admin-panel]");
      if (!panel) return;
      panel.classList.add("hidden");
      document.querySelector(`[data-admin-open="#${panel.id}"]`)?.setAttribute("aria-expanded", "false");
    }
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("push-sw.js", { scope: "./" }).catch(() => {});
  }
  if (typeof navigator.clearAppBadge === "function") {
    navigator.clearAppBadge().catch(() => {});
  }

  window.SorgulenAdminShell = { refreshBadges: loadBadges };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", loadBadges, { once: true });
  else loadBadges();
}());
