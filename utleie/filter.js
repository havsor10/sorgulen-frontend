(function () {
  "use strict";
  const group = document.getElementById("rentalFilters");
  const count = document.getElementById("rentalFilterCount");
  const grid = document.querySelector(".rental-grid");
  if (!group || !count || !grid) return;
  const tabs = Array.from(group.querySelectorAll("button[data-filter]"));
  const aliases = { "verktøy":"verktoy", "verktøy og hage":"verktoy hage", "lyd og event":"lyd", "lyd og arrangement":"lyd",
    "tilhenger":"transport", "henger":"transport", "rengjøring":"vask", "hagemaskiner":"hage" };
  const known = new Set(tabs.map(tab => tab.dataset.filter).filter(key => key !== "alle"));
  let active = "alle";
  function render() {
    let visible = 0;
    grid.querySelectorAll(".rental-card").forEach(card => {
      const raw = (card.dataset.rentalCategory || "").trim().toLocaleLowerCase("nb-NO");
      const cats = (aliases[raw] || raw).split(/[\s,;/]+/).map(key => aliases[key] || key).filter(key => known.has(key));
      const matches = active === "alle" || (active === "annet" ? !cats.length || cats.includes("annet") : cats.includes(active));
      card.hidden = !matches;
      if (matches) visible++;
    });
    count.textContent = visible === 0 ? "Ingen produkter i denne kategorien. Vel en annen kategori."
      : visible === 1 ? "Viser 1 produkt" : "Viser " + visible + " produkter";
  }
  tabs.forEach(tab => tab.addEventListener("click", () => {
    active = tab.dataset.filter;
    tabs.forEach(choice => choice.setAttribute("aria-pressed", String(choice === tab)));
    render();
  }));
  group.hidden = false;
  render();
  new MutationObserver(render).observe(grid, { childList: true });
}());
