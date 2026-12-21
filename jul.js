/*
 * Sesongpynt for forsiden (jul 2026): snø og en liten ATV med brøyteskjær.
 * Kjører kun når <html> har klassen "jul-active" (settes i index.html).
 * Ingen avhengigheter, ingen lyd, ingen nettverkskall.
 */
(function () {
  "use strict";
  var root = document.documentElement;
  var cfg = window.SORGULEN_JUL || {};
  if (!root.classList.contains("jul-active")) return;

  // Slå av pynten av seg selv hvis siden står åpen over sluttidspunktet.
  if (typeof cfg.end === "number") {
    var left = cfg.end - Date.now();
    if (left <= 0) { root.classList.remove("jul-active"); return; }
    if (left < 2147483647) {
      setTimeout(function () {
        root.classList.remove("jul-active");
        var nodes = document.querySelectorAll(".jul-snow, .jul-atv");
        for (var i = 0; i < nodes.length; i++) nodes[i].remove();
      }, left);
    }
  }

  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion) return;

  function rand(min, max) { return min + Math.random() * (max - min); }

  function addSnow() {
    var layer = document.createElement("div");
    layer.className = "jul-snow";
    layer.setAttribute("aria-hidden", "true");
    var count = window.innerWidth < 720 ? 16 : 30;
    var html = "";
    for (var i = 0; i < count; i++) {
      var d = rand(10, 20);
      html += '<i style="--x:' + rand(0, 100).toFixed(1) + "%;--s:" + rand(2, 4.6).toFixed(1) +
        "px;--o:" + rand(0.35, 0.75).toFixed(2) + ";--d:" + d.toFixed(1) + "s;--delay:-" +
        rand(0, d).toFixed(1) + "s;--dx:" + rand(-40, 40).toFixed(0) + 'px"></i>';
    }
    layer.innerHTML = html;
    document.body.appendChild(layer);
  }

  var ATV_SVG =
    '<svg viewBox="0 0 96 48" xmlns="http://www.w3.org/2000/svg" focusable="false">' +
      // snø som skyves foran skjæret
      '<ellipse cx="91" cy="44.5" rx="6.5" ry="3" fill="#f4f8ff"/>' +
      '<circle class="jul-spray" cx="90" cy="39" r="1.6" fill="#fff"/>' +
      '<circle class="jul-spray" cx="93" cy="40" r="1.2" fill="#fff"/>' +
      '<circle class="jul-spray" cx="88" cy="40.5" r="1" fill="#fff"/>' +
      '<g class="jul-chassis">' +
        // fører med nisselue
        '<path d="M37 24 q1-10 9-11 q6 0 8 7 l-4 5z" fill="#1d2633"/>' +
        '<path d="M50 18 l8 1" stroke="#1d2633" stroke-width="3" stroke-linecap="round"/>' +
        '<circle cx="45" cy="8.5" r="4.2" fill="#e9c9a8"/>' +
        '<path d="M40.6 7.6 q1-7 8-6 q3 1 4 5z" fill="#c8202f"/>' +
        '<rect x="40.2" y="6.6" width="9" height="2.2" rx="1.1" fill="#fff"/>' +
        '<circle cx="53.2" cy="6.2" r="1.6" fill="#fff"/>' +
        // seter og ramme
        '<rect x="30" y="21.5" width="22" height="4.5" rx="2.2" fill="#20262f"/>' +
        '<rect x="30" y="25.5" width="30" height="7" rx="2" fill="#9c1a26"/>' +
        '<rect x="33" y="32" width="24" height="2.4" rx="1.2" fill="#2a313c"/>' +
        // fendere over hjulene
        '<path d="M9 31 q1-11 13-11 q11 0 13 9 v3 h-26z" fill="#b71f2c"/>' +
        '<path d="M51 30 q2-10 13-10 q11 0 13 11 v1 h-26z" fill="#b71f2c"/>' +
        '<path d="M12 24 h18 M55 23 h18" stroke="#e8c77e" stroke-width="1" opacity=".8"/>' +
        // styre og bagasjebrett
        '<path d="M55 25 l3-8 h4" stroke="#2a313c" stroke-width="2" fill="none" stroke-linecap="round"/>' +
        '<path d="M63 20 h11" stroke="#2a313c" stroke-width="1.4"/>' +
        '<circle cx="76" cy="27" r="1.9" fill="#ffe3a0"/>' +
        // brøyteskjær
        '<path d="M70 35 h11" stroke="#3a414d" stroke-width="2.4"/>' +
        '<path d="M82 25 q-3 10 1 20 h3 q-3-10 0-20z" fill="#d8dde5" stroke="#8d96a3" stroke-width=".8"/>' +
      '</g>' +
      // hjul
      '<g class="jul-wheel"><circle cx="22" cy="37.5" r="9.5" fill="#161a21"/><circle cx="22" cy="37.5" r="3.6" fill="#c9a45a"/>' +
        '<path d="M22 28.5 v3 M22 43.5 v3 M13 37.5 h3 M28 37.5 h3" stroke="#3a404c" stroke-width="1.8"/></g>' +
      '<g class="jul-wheel"><circle cx="64" cy="37.5" r="9.5" fill="#161a21"/><circle cx="64" cy="37.5" r="3.6" fill="#c9a45a"/>' +
        '<path d="M64 28.5 v3 M64 43.5 v3 M55 37.5 h3 M70 37.5 h3" stroke="#3a404c" stroke-width="1.8"/></g>' +
    "</svg>";

  function addAtvOncePerSession() {
    var KEY = "sorgulen_jul_atv_2026";
    try {
      if (sessionStorage.getItem(KEY)) return;
    } catch (e) { return; }

    function launch() {
      if (document.visibilityState === "hidden") {
        document.addEventListener("visibilitychange", function onVis() {
          if (document.visibilityState === "visible") {
            document.removeEventListener("visibilitychange", onVis);
            launch();
          }
        });
        return;
      }
      if (!root.classList.contains("jul-active")) return;
      try { sessionStorage.setItem(KEY, "1"); } catch (e) {}
      var atv = document.createElement("div");
      atv.className = "jul-atv";
      atv.setAttribute("aria-hidden", "true");
      atv.innerHTML = ATV_SVG;
      atv.addEventListener("animationend", function (ev) {
        if (ev.target === atv) atv.remove();
      });
      document.body.appendChild(atv);
    }
    setTimeout(launch, 2000);
  }

  function start() {
    addSnow();
    addAtvOncePerSession();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
