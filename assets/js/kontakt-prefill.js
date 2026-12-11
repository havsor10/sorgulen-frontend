// Keep links from earlier pages useful without a separate contact form.
(() => {
  const service = new URLSearchParams(location.search).get("service");
  const estimate = document.getElementById("contactEstimate");
  const lead = document.getElementById("contactLead");
  if (!lead || !estimate) return;
  const supported = new Set(["Takrennevask og rens", "Vask av søppeldunker", "Diverse arbeid"]);
  if (supported.has(service)) {
    lead.textContent = "Du har valgt " + service.toLowerCase() + ". Beskriv jobben i prisestimatet, eller ring oss.";
    estimate.href = "/prisestimat.html?" + new URLSearchParams({ service }).toString();
    estimate.textContent = "Be om pris på " + service.toLowerCase();
  } else if (service === "Utleie") {
    lead.textContent = "Vil du leie utstyr? Velg produkt og dato i utleiekatalogen, eller ring oss hvis du er usikker.";
    document.getElementById("contactRental")?.classList.replace("secondary", "primary");
    estimate.classList.replace("primary", "secondary");
  }
})();