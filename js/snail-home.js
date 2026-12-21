/* Floating photo-snail home button
 * A cut-out photo of a snail (img/snail-home.png) that crawls slowly
 * left and right. On most pages it starts near the lower-right (about
 * 70% across, slightly raised from the bottom) and turns around
 * (scaleX(-1)) whenever it reaches the edge of the screen.
 *
 * The cut-out faces right, so crawling right uses scaleX(1) and
 * crawling left mirrors it with scaleX(-1).
 *
 * On guestbook.html (where .guestbook-form exists) it does not float
 * at the bottom: it crawls left and right inside the empty margin
 * above the name / message form so it never covers the form or list.
 *
 * Visibility is controlled by css/snail-home.css (hidden on cat.html
 * while auth is pending or while the editor is signed in).
 */
(function () {
  "use strict";

  var HOME = "./index.html";
  var IMG_SRC = "./img/snail-home.png?v=20261221-3";
  var IMG_W = 280;
  var IMG_H = 123;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  var el = null;
  var rafId = null;
  var lastTime = 0;
  var active = false;
  var observer = null;

  // Crawl state: x is the left edge in viewport px; the art faces right.
  var x = 0;
  var dir = 1; // 1 = crawling right, -1 = crawling left

  var EDGE_MARGIN = 10;

  function build() {
    var a = document.createElement("a");
    a.id = "snail-home";
    a.className = "snail-home";
    a.href = HOME;
    a.title = "메인으로";
    a.setAttribute("aria-label", "메인으로 돌아가기");

    var span = document.createElement("span");
    span.className = "snail-home__body";

    var img = document.createElement("img");
    img.src = IMG_SRC;
    img.alt = "";
    img.width = IMG_W;
    img.height = IMG_H;
    img.draggable = false;

    span.appendChild(img);
    a.appendChild(span);
    document.body.appendChild(a);
    return a;
  }

  function isShown() {
    return !!el && el.getClientRects().length > 0;
  }

  function guestbookForm() {
    return document.querySelector(".guestbook-form");
  }

  function metrics() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    var gw = el.offsetWidth || 92;
    var gh = el.offsetHeight || 40;
    var m = {
      w: w,
      h: h,
      gw: gw,
      gh: gh,
      minX: EDGE_MARGIN,
      maxX: Math.max(EDGE_MARGIN, w - gw - EDGE_MARGIN)
    };

    var form = guestbookForm();
    if (form) {
      // guestbook: crawl inside the blank margin above the form,
      // just a little above its top edge, never covering the form itself.
      var top = form.getBoundingClientRect().top;
      var y = top - gh - 6;
      if (y < 2) y = Math.max(2, (top - gh) / 2);
      if (y < 2) y = 2;
      m.y = y;
      return m;
    }

    // slightly lifted off the floor: 8% of the viewport, clamped
    var gap = Math.min(96, Math.max(40, h * 0.08));
    m.y = Math.max(12, h - gh - gap);
    return m;
  }

  // Crawl speed in px per second: slow, a little brisker on wide screens.
  function speed(w) {
    return Math.min(22, Math.max(12, w * 0.013));
  }

  function startX(m) {
    return m.w * 0.70 - m.gw / 2;
  }

  function place(m) {
    el.style.transform =
      "translate3d(" + x.toFixed(1) + "px," + m.y.toFixed(1) + "px,0)" +
      (dir < 0 ? " scaleX(-1)" : "");
  }

  function reset() {
    var m = metrics();
    x = Math.min(m.maxX, Math.max(m.minX, startX(m)));
    dir = 1;
    place(m);
  }

  function step(now) {
    rafId = null;
    if (!isShown()) {
      active = false;
      return;
    }
    if (!lastTime) lastTime = now;
    var dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    var m = metrics();
    x += dir * speed(m.w) * dt;

    if (x >= m.maxX) {
      x = m.maxX;
      dir = -1;
    } else if (x <= m.minX) {
      x = m.minX;
      dir = 1;
    }

    place(m);
    rafId = window.requestAnimationFrame(step);
  }

  function start() {
    if (rafId !== null) return;
    lastTime = 0;
    rafId = window.requestAnimationFrame(step);
  }

  function stop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTime = 0;
  }

  function sync() {
    if (!el) return;
    var shown = isShown();
    if (shown && !active) {
      active = true;
      reset();
      if (!reduceMotion.matches) start();
    } else if (!shown && active) {
      active = false;
      stop();
    }
  }

  function onResize() {
    if (!isShown()) return;
    var m = metrics();
    x = Math.min(m.maxX, Math.max(m.minX, x));
    place(m);
  }

  function onMotionChange() {
    stop();
    if (isShown()) {
      reset();
      if (!reduceMotion.matches) start();
    }
  }

  function init() {
    if (document.getElementById("snail-home")) return;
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

  // This script sits at the end of <body>, so the body already exists:
  // place the snail right away, before the first paint.
  if (document.body) {
    init();
  } else {
    document.addEventListener("DOMContentLoaded", init);
  }
})();
