// Preserve legacy service links without pretending there is a contact form.
(function () {
  const link = document.getElementById("contactEstimateLink");
  if (!link) return;
  const choices = new Map([
    ["diverse arbeid", "diverse-arbeid"], ["diverse-arbeid", "diverse-arbeid"],
    ["takrennevask og rens", "takrennevask"], ["takrennevask", "takrennevask"],
    ["vask av søppeldunker", "dunkvask"], ["dunkvask", "dunkvask"]
  ]);
  const raw = (new URLSearchParams(window.location.search).get("service") || "").trim().toLowerCase();
  const key = choices.get(raw);
  if (key) link.href = "prisestimat.html?service=" + encodeURIComponent(key);
})();
