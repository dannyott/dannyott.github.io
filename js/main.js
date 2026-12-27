/* ============================================================
   DANIEL OTT — PORTFOLIO
   Theme toggle · scroll reveals · image lightbox
   No dependencies.
   ============================================================ */
(function () {
  "use strict";

  /* ---------- Theme toggle ----------
     Follows system preference until the user explicitly picks a
     theme; the choice is remembered in localStorage. */
  var root = document.documentElement;

  try {
    var saved = localStorage.getItem("theme");
    if (saved === "light" || saved === "dark") {
      root.setAttribute("data-theme", saved);
    }
  } catch (e) { /* storage unavailable (private mode) — fall back to system */ }

  function currentTheme() {
    var explicit = root.getAttribute("data-theme");
    if (explicit) return explicit;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-theme-toggle]");
    if (!btn) return;
    var next = currentTheme() === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("theme", next); } catch (err) { /* ignore */ }
  });

  /* ---------- Scroll reveals ----------
     Elements with .reveal fade in as they enter the viewport.
     CSS only animates when prefers-reduced-motion allows it. */
  var revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && revealEls.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("is-visible"); });
  }

  // Account for the sticky header when jumping to a section or tabbing.
  const header = document.querySelector('.site-header');
  if (header && window.ResizeObserver) {
    new ResizeObserver(() => {
      root.style.setProperty('--header-height', header.offsetHeight + 'px');
    }).observe(header);
  }

  // A native modal keeps keyboard focus inside the viewer.
  const box = document.createElement('dialog');
  box.className = 'lightbox';
  box.setAttribute('aria-label', 'Enlarged figure');
  box.innerHTML =
    '<div class="lightbox-bar">' +
    '<button type="button" aria-label="Previous page">←</button>' +
    '<span aria-live="polite"></span>' +
    '<button type="button" aria-label="Next page">→</button>' +
    '<button type="button" aria-pressed="false">Zoom in</button>' +
    '<button type="button" class="lightbox-close" aria-label="Close enlarged figure" autofocus>×</button></div>' +
    '<div class="lightbox-stage" tabindex="0"><img alt=""></div>';
  document.body.append(box);
  const [prev, next, zoom, close] = box.querySelectorAll('button');
  const status = box.querySelector('span');
  const stage = box.querySelector('.lightbox-stage');
  const large = box.querySelector('img');
  let source, pages, deck, index, overflow;

  function setZoom(expanded) {
    const fitWidth = large.clientWidth;
    stage.classList.toggle('expanded', expanded);
    zoom.textContent = expanded ? 'Fit page' : 'Zoom in';
    zoom.setAttribute('aria-pressed', String(expanded));
    if (expanded) {
      large.style.width = Math.max(fitWidth * 1.65, large.naturalWidth) + 'px';
      stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
      stage.focus({preventScroll:true});
    } else {
      large.style.width = '';
      stage.scrollTop = stage.scrollLeft = 0;
    }
  }
  function showPage(n) {
    if (n < 0 || n >= pages.length) return;
    index = n;
    const item = pages[n];
    setZoom(false);
    if (deck) deck.dispatchEvent(new CustomEvent('reviewpage', {detail:n+1}));
    const img = deck ? source : item;
    large.src = img.src;
    img.setAttribute('aria-label', 'Enlarge ' + img.alt);
    large.alt = img.alt;
    prev.hidden = next.hidden = status.hidden = pages.length === 1;
    const focus = document.activeElement;
    prev.disabled = n === 0;
    next.disabled = n === pages.length - 1;
    status.textContent = deck ? 'Page ' + (n+1) + ' / 74' :
      (img.closest('figure')?.querySelector('figcaption')?.textContent.trim() || '');
    if (pages.length === 1) status.textContent = '';
    if (focus === prev && prev.disabled) next.focus();
    if (focus === next && next.disabled) prev.focus();
  }
  function openImage(img) {
    if (!box.showModal) { window.location.assign(img.src); return; }
    source = img;
    const strip = img.closest('.pdf-preview');
    deck = img.closest('.deck');
    pages = deck ? Array(74).fill(img) : strip ? [...strip.querySelectorAll('img.zoomable')] : [img];
    overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    showPage(deck ? Number(img.dataset.page || 1)-1 : pages.indexOf(img));
    box.showModal();
  }
  document.querySelectorAll('img.zoomable').forEach(img => {
    img.tabIndex = 0;
    img.setAttribute('role','button');
    img.setAttribute('aria-haspopup','dialog');
    img.setAttribute('aria-label', 'Enlarge ' + img.alt);
    img.addEventListener('click', () => openImage(img));
    img.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) openImage(img);
      }
    });
  });
  prev.onclick = () => showPage(index-1);
  next.onclick = () => showPage(index+1);
  zoom.onclick = large.onclick = () => setZoom(!stage.classList.contains('expanded'));
  close.onclick = () => box.close();
  stage.onclick = e => { if (e.target === stage) box.close(); };
  box.addEventListener('keydown', e => {
    if (stage.classList.contains('expanded') || pages.length < 2) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      showPage(index + (e.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  box.addEventListener('close', () => {
    document.body.style.overflow = overflow;
    large.removeAttribute('src');
    const current = pages[index];
    current.focus({preventScroll:true});
    if (current !== source) current.scrollIntoView({block:'nearest', inline:'nearest'});
  });

  document.querySelectorAll('figure video[controls]').forEach((video, i) => {
    const caption = video.closest('figure').querySelector('figcaption');
    if (!caption || video.hasAttribute('aria-label')) return;
    caption.id ||= 'video-caption-' + i;
    video.setAttribute('aria-labelledby', caption.id);
  });

  /* ---------- Video behavior ----------
     [data-hover-play]  → plays while the containing card is hovered or
                          keyboard-focused, pauses on leave. Touch devices
                          just see the poster frame.
     [data-autoplay]    → autoplaying loops are stopped for users who
                          prefer reduced motion. */
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function applyMotionPreference() {
    if (reducedMotion.matches) document.querySelectorAll("video[data-hover-play]").forEach(v => v.pause());
    document.querySelectorAll("video[data-autoplay]").forEach(function (v) {
      if (reducedMotion.matches) { v.pause(); }
      else { v.play().catch(function () {}); }
    });
  }
  applyMotionPreference();
  if (reducedMotion.addEventListener) {
    reducedMotion.addEventListener("change", applyMotionPreference);
  }

  document.querySelectorAll("video[data-hover-play]").forEach(function (v) {
    var card = v.closest(".card") || v;
    function start() {
      if (reducedMotion.matches) return;
      v.play().catch(function () {});
    }
    function stop() { v.pause(); }
    card.addEventListener("mouseenter", start);
    card.addEventListener("mouseleave", stop);
    card.addEventListener("focusin", start);
    card.addEventListener("focusout", stop);
  });
})();
