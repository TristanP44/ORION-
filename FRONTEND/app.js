/* ==========================================================================
   APP.JS — logique partagée par toutes les pages ORION
   - construit la barre du haut + le menu latéral (un seul endroit à modifier)
   - horloge à l'heure de la ville choisie
   - recherche de ville (via le backend /api/geocode) + géolocalisation
   - App.api() : appel simplifié vers le backend Python
   - ville mémorisée (localStorage) et partagée entre les pages
   - petit système de "toast"
   Les pages utilisent l'objet global `App`.
   ========================================================================== */

(function () {
  "use strict";

  /* ---------- Configuration ---------- */
  const CONFIG = {
    locale: "fr-FR",
    // Adresse du backend Python. "/api" si le site est servi par main.py.
    // Si tu ouvres les pages autrement (Live Server…), mets "http://localhost:8000/api".
    apiBase: window.location.protocol === "file:" ? "http://localhost:8000/api" : "/api",
    defaultLocation: {
      name: "Paris",
      region: "Île-de-France",
      country: "France",
      latitude: 48.8566,
      longitude: 2.3522,
      timezone: "Europe/Paris",
    },
    userInitial: "T",
    storageKey: "orion.location",
  };

  /* Pages du menu : ajoute simplement une ligne ici pour une nouvelle page.
     `ready: false` => l'icône affiche "bientôt" au lieu de naviguer. */
  const PAGES = [
    { id: "home",       label: "Accueil",   href: "home.html",       icon: "home",     ready: true  },
    { id: "weather",    label: "Météo",     href: "weather.html",    icon: "cloud",    ready: true  },
    { id: "aviation",   label: "Aviation",  href: "aviation.html",   icon: "plane",    ready: true  },
    { id: "sport",      label: "Sport",     href: "sport.html",      icon: "ball",     ready: true  },
    { id: "smart-home", label: "Maison",    href: "smart-home.html", icon: "bulb",     ready: true  },
    { id: "settings",   label: "Réglages",  href: "settings.html",   icon: "settings", ready: true  },
  ];

  /* ---------- Icônes (traits) ---------- */
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" fill="currentColor" stroke="none"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.2 9.1 4.5 4.5 0 0 0 7 18z"/>',
    plane: '<path d="M10.5 3.5a1.5 1.5 0 0 1 3 0V9l7 4v2l-7-2v4.5l2 1.5v1.5L12 19.5 8.5 20.5V19l2-1.5V13l-7 2v-2l7-4z"/>',
    ball: '<circle cx="12" cy="12" r="9"/><path d="m12 7 4 3-1.5 4.5h-5L8 10z"/><path d="M12 7V3.2M16 10l3.6-1.3M14.5 14.5l2.3 3.2M9.5 14.5l-2.3 3.2M8 10 4.4 8.7"/>',
    bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.9V16h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0 0 12 3z"/>',
    map: '<path d="m9 4-6 2.5v13L9 17l6 2.5 6-2.5v-13L15 6.5z"/><path d="M9 4v13M15 6.5v13"/>',
    bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    locate: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7.5"/>',
  };

  function icon(name) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  }

  /* ---------- Stockage sûr ---------- */
  const store = {
    get(key) {
      try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* ignoré */ }
    },
  };

  /* ---------- État : ville courante ---------- */
  let location = store.get(CONFIG.storageKey) || CONFIG.defaultLocation;
  const listeners = [];

  function setLocation(loc) {
    location = loc;
    store.set(CONFIG.storageKey, loc);
    renderPlace();
    listeners.forEach((cb) => cb(location));
  }

  function onLocation(cb) {
    listeners.push(cb);
    cb(location);
  }

  /* ---------- Construction de la coquille ---------- */
  function buildShell() {
    const app = document.getElementById("app");
    if (!app) return;
    const current = document.body.dataset.page;

    const topbar = document.createElement("header");
    topbar.className = "topbar";
    topbar.innerHTML = `
      <div class="topbar__place">
        <div class="topbar__city" id="app-city"></div>
        <div class="topbar__time"><span id="app-time"></span><span id="app-date"></span></div>
      </div>
      <form class="search" id="app-search" role="search" autocomplete="off">
        ${icon("search")}
        <input type="search" id="app-search-input" placeholder="Rechercher une ville…" aria-label="Rechercher une ville">
      </form>
      <div class="topbar__actions">
        <button class="icon-btn" id="app-locate" type="button" title="Ma position">${icon("locate")}</button>
        <button class="icon-btn" type="button" title="Notifications" data-soon>${icon("bell")}</button>
        <div class="avatar" title="Profil">${CONFIG.userInitial}</div>
      </div>`;

    const sidebar = document.createElement("nav");
    sidebar.className = "sidebar";
    sidebar.setAttribute("aria-label", "Navigation principale");
    sidebar.innerHTML = PAGES.map((p) => `
      <a class="nav-item${p.id === current ? " is-active" : ""}" href="${p.ready ? p.href : "#"}"
         ${p.ready ? "" : "data-soon"} aria-label="${p.label}" ${p.id === current ? 'aria-current="page"' : ""}>
        ${icon(p.icon)}<span class="nav-tip">${p.label}</span>
      </a>`).join("");

    app.prepend(sidebar);
    app.prepend(topbar);

    app.querySelectorAll("[data-soon]").forEach((el) =>
      el.addEventListener("click", (e) => { e.preventDefault(); toast("Bientôt disponible"); })
    );

    document.getElementById("app-search").addEventListener("submit", onSearch);
    document.getElementById("app-locate").addEventListener("click", locateMe);
  }

  function renderPlace() {
    const el = document.getElementById("app-city");
    if (el) el.textContent = [location.name, location.region || location.country].filter(Boolean).join(", ");
    tick();
  }

  /* ---------- Horloge (heure locale de la ville) ---------- */
  function tick() {
    const now = new Date();
    const tz = location.timezone || undefined;
    const t = document.getElementById("app-time");
    const d = document.getElementById("app-date");
    if (t) t.textContent = now.toLocaleTimeString(CONFIG.locale, { hour: "2-digit", minute: "2-digit", timeZone: tz });
    if (d) d.textContent = now.toLocaleDateString(CONFIG.locale, { weekday: "long", day: "numeric", month: "short", timeZone: tz });
  }

  /* ---------- Recherche de ville ---------- */
  /* ---------- Appels au backend ---------- */
  async function api(path, params = {}) {
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${CONFIG.apiBase}${path}${qs ? "?" + qs : ""}`);
    if (!res.ok) {
      const err = new Error(`API ${path} → ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  async function geocode(query) {
    try {
      return await api("/geocode", { q: query });
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  async function onSearch(e) {
    e.preventDefault();
    const input = document.getElementById("app-search-input");
    const q = input.value.trim();
    if (!q) return;
    try {
      const loc = await geocode(q);
      if (!loc) return toast(`Aucune ville trouvée pour « ${q} »`);
      input.value = "";
      input.blur();
      setLocation(loc);
    } catch (_) {
      toast("Recherche impossible pour le moment");
    }
  }

  function locateMe() {
    if (!navigator.geolocation) return toast("Géolocalisation non disponible");
    navigator.geolocation.getCurrentPosition(
      (pos) => setLocation({
        name: "Ma position",
        region: "",
        country: "",
        latitude: +pos.coords.latitude.toFixed(4),
        longitude: +pos.coords.longitude.toFixed(4),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
      () => toast("Position refusée ou indisponible"),
      { timeout: 10000 }
    );
  }

  /* ---------- Toast ---------- */
  let toastTimer;
  function toast(msg) {
    let el = document.querySelector(".toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-visible"), 2600);
  }

  /* ---------- Démarrage ---------- */
  buildShell();
  renderPlace();
  setInterval(tick, 1000 * 15);

  /* API publique pour les autres scripts */
  window.App = {
    config: CONFIG,
    pages: PAGES,
    icon,
    api,
    toast,
    store,
    onLocation,
    setLocation,
    getLocation: () => location,
  };
})();
