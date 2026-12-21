/* Floating ghost home button
 * A small, blank-looking ghost that drifts slowly across the page and
 * links back to the main page when tapped.
 * Visibility is controlled by css/ghost-home.css (hidden on cat.html
 * while auth is pending or while the editor is signed in).
 */
(function () {
  "use strict";

  var HOME = "./index.html";
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  var GHOST_SVG =
    '<svg viewBox="0 0 120 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' +
      '<path d="M 60 10' +
        ' C 46 10 34 20 29 39' +
        ' C 25 55 26 76 23 95' +
        ' C 22 102 21 108 20 112' +
        ' C 23 129 36 131 41 113' +
        ' C 44 131 57 132 61 114' +
        ' C 64 131 77 131 81 112' +
        ' C 84 128 96 129 100 110' +
        ' C 102 99 99 82 98 68' +
        ' C 97 50 93 32 81 20' +
        ' C 75 14 67 10 60 10 Z"' +
        ' fill="#ffffff" stroke="#141414" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<g class="ghost-eyes" fill="#141414">' +
        '<ellipse cx="44" cy="50" rx="5.8" ry="9.2" transform="rotate(-8 44 50)"/>' +
        '<ellipse cx="75" cy="47" rx="5.6" ry="8.8" transform="rotate(7 75 47)"/>' +
      '</g>' +
      '<ellipse cx="60" cy="67" rx="3.8" ry="4.6" fill="#141414"/>' +
    '</svg>';

  var el = null;
  var rafId = null;
  var startTime = 0;
  var observer = null;

  // Drift path: two slow, out-of-step sines fill the viewport gently.
  var PERIOD_X = 84;   // seconds for a full left-right-left sweep
  var PERIOD_Y = 58;   // seconds for a full up-down-up sweep
  var TWO_PI = Math.PI * 2;

  function build() {
    var a = document.createElement("a");
    a.id = "ghost-home";
    a.className = "ghost-home";
    a.href = HOME;
    a.title = "메인으로";
    a.setAttribute("aria-label", "메인으로 돌아가기");
    a.innerHTML = GHOST_SVG;
    document.body.appendChild(a);
    return a;
  }

  function isShown() {
    return !!el && el.getClientRects().length > 0;
  }

  function place(x, y, tilt) {
    el.style.transform =
      "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)" +
      (tilt ? " rotate(" + tilt.toFixed(2) + "deg)" : "");
  }

  function parkInCorner() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    var gw = el.offsetWidth || 64;
    var gh = el.offsetHeight || 74;
    var pad = 16;
    var x = Math.max(pad, w - gw - pad);
    var y = Math.max(pad, h - gh - pad);
    if (w <= 600) {
      // keep clear of the bottom bar on small screens
      y = Math.max(pad, h - gh - pad - 34);
    }
    place(x, y, 0);
  }

  function step(now) {
    rafId = null;
    if (!isShown()) return;
    if (!startTime) startTime = now;

    var t = (now - startTime) / 1000;
    var w = window.innerWidth;
    var h = window.innerHeight;
    var gw = el.offsetWidth || 64;
    var gh = el.offsetHeight || 74;
    var pad = 12;

    var minX = pad;
    var maxX = Math.max(pad, w - gw - pad);
    var minY = pad;
    var maxY = Math.max(pad, h - gh - pad);

    var cx = (minX + maxX) / 2;
    var cy = (minY + maxY) / 2;
    var ax = (maxX - minX) / 2;
    var ay = (maxY - minY) / 2;

    // Start at the bottom-right and drift up-left.
    var px = TWO_PI * t / PERIOD_X + Math.PI / 2;
    var py = TWO_PI * t / PERIOD_Y + Math.PI / 2;

    var x = cx + ax * Math.sin(px) + 6 * Math.sin(t * 0.83);
    var y = cy + ay * Math.sin(py) + 4 * Math.sin(t * 1.21);

    // Lean slightly into the direction of travel.
    var vx = ax * Math.cos(px) * (TWO_PI / PERIOD_X);
    var tilt = Math.max(-6, Math.min(6, vx * 0.07));

    place(x, y, tilt);
    rafId = window.requestAnimationFrame(step);
  }

  function start() {
    if (rafId !== null) return;
    if (reduceMotion.matches) {
      parkInCorner();
      return;
    }
    startTime = 0;
    rafId = window.requestAnimationFrame(step);
  }

  function stop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    startTime = 0;
  }

  function sync() {
    if (!el) return;
    if (isShown()) start();
    else stop();
  }

  function onResize() {
    if (!isShown()) return;
    if (reduceMotion.matches) parkInCorner();
  }

  function onMotionChange() {
    stop();
    sync();
    if (reduceMotion.matches && isShown()) parkInCorner();
  }

  function init() {
    if (document.getElementById("ghost-home")) return;
    el = build();
    el.addEventListener("dragstart", function (e) { e.preventDefault(); });

    // cat.html toggles body classes when auth resolves (auth-pending -> visitor / editor)
    observer = new MutationObserver(sync);
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });

    window.addEventListener("resize", onResize);
    if (reduceMotion.addEventListener) reduceMotion.addEventListener("change", onMotionChange);
    else if (reduceMotion.addListener) reduceMotion.addListener(onMotionChange);

    sync();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
