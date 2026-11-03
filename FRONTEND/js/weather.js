/* ==========================================================================
   WEATHER.JS — page météo
   Données : backend Python (/api/weather, /api/radar) qui interroge
   Open-Meteo et RainViewer. Fond de carte CARTO sombre.
   ========================================================================== */

(function () {
  "use strict";

  const REFRESH_MS = 10 * 60 * 1000; // rafraîchissement toutes les 10 min
  const MAP_ZOOM = 8;                // zoom de la carte : 7 = région, 8 = plus de villes, 9 = département
  const RADAR_OPACITY = 0.35;        // transparence de la pluie : 0 = invisible, 1 = opaque (avant : 0.75)
  const LOCALE = App.config.locale;
  const $ = (id) => document.getElementById(id);

  /* ======================================================================
     Icônes météo (SVG avec dégradés, définis une seule fois)
     ====================================================================== */
  const DEFS = `
    <svg width="0" height="0" style="position:absolute" aria-hidden="true">
      <defs>
        <linearGradient id="g-sun" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#ffe27a"/><stop offset="1" stop-color="#f59e0b"/>
        </linearGradient>
        <linearGradient id="g-cloud" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c3cad6"/>
        </linearGradient>
        <linearGradient id="g-cloud-dark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#b9c0cc"/><stop offset="1" stop-color="#7c8594"/>
        </linearGradient>
        <linearGradient id="g-moon" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#f4f1ff"/><stop offset="1" stop-color="#b9b3d6"/>
        </linearGradient>
        <linearGradient id="g-sunarc" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#f59e0b"/><stop offset="1" stop-color="#ffe27a"/>
        </linearGradient>
      </defs>
    </svg>`;
  document.body.insertAdjacentHTML("afterbegin", DEFS);

  const CLOUD_PATH = "M17 50h30a11 11 0 0 0 1.5-21.9A15 15 0 0 0 19.6 25 12.5 12.5 0 0 0 17 50z";

  const parts = {
    sun: (cx = 32, cy = 32, r = 12) => {
      let rays = "";
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const x1 = cx + Math.cos(a) * (r + 5), y1 = cy + Math.sin(a) * (r + 5);
        const x2 = cx + Math.cos(a) * (r + 10), y2 = cy + Math.sin(a) * (r + 10);
        rays += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
      }
      return `<g stroke="#fbbf24" stroke-width="3" stroke-linecap="round">${rays}</g>
              <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#g-sun)"/>`;
    },
    moon: (cx = 32, cy = 30, r = 14) =>
      `<path d="M${cx + 4} ${cy - r} a${r} ${r} 0 1 0 ${r - 2} ${r + 9} a${r - 2} ${r - 2} 0 0 1 -${r - 2} -${r + 9}z" fill="url(#g-moon)"/>`,
    cloud: (dark = false, t = "") =>
      `<path d="${CLOUD_PATH}" fill="url(#${dark ? "g-cloud-dark" : "g-cloud"})" transform="${t}"/>`,
    rain: (heavy) => {
      const xs = heavy ? [20, 28, 36, 44] : [24, 34, 44];
      return `<g stroke="#60a5fa" stroke-width="3" stroke-linecap="round">${xs
        .map((x) => `<line x1="${x}" y1="54" x2="${x - 3}" y2="61"/>`).join("")}</g>`;
    },
    drizzle: () =>
      `<g fill="#60a5fa">${[22, 30, 38, 46].map((x, i) => `<circle cx="${x}" cy="${56 + (i % 2) * 4}" r="1.8"/>`).join("")}</g>`,
    snow: () =>
      `<g fill="#e0f2fe">${[22, 32, 42].map((x, i) => `<circle cx="${x}" cy="${57 + (i % 2) * 3}" r="2.6"/>`).join("")}</g>`,
    bolt: () => `<path d="M33 46 26 57h6l-3 7 9-12h-6l3-6z" fill="#facc15"/>`,
    fog: () =>
      `<g stroke="#9aa0ab" stroke-width="3" stroke-linecap="round"><line x1="14" y1="55" x2="50" y2="55"/><line x1="20" y1="61" x2="44" y2="61"/></g>`,
  };

  function weatherIcon(code, isDay = true) {
    const small = "translate(6 6) scale(.85)";
    let body;
    if (code === 0) body = isDay ? parts.sun() : parts.moon();
    else if (code === 1 || code === 2)
      body = (isDay ? parts.sun(42, 22, 10) : parts.moon(40, 20, 11)) + parts.cloud(false, "translate(-2 4) scale(.95)");
    else if (code === 3) body = parts.cloud(true, "translate(12 -6) scale(.8)") + parts.cloud(false, "translate(-2 4)");
    else if (code === 45 || code === 48) body = parts.cloud(true, small) + parts.fog();
    else if (code >= 51 && code <= 57) body = parts.cloud(false, small) + parts.drizzle();
    else if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82))
      body = parts.cloud(code >= 63 && code !== 80, small) + parts.rain(code === 65 || code === 82);
    else if ((code >= 71 && code <= 77) || code === 85 || code === 86) body = parts.cloud(false, small) + parts.snow();
    else if (code >= 95) body = parts.cloud(true, small) + parts.bolt();
    else body = parts.cloud(false);
    return `<svg viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
  }

  /* Codes météo WMO -> libellé français */
  const WMO = {
    0: "Ciel dégagé", 1: "Plutôt dégagé", 2: "Partiellement nuageux", 3: "Couvert",
    45: "Brouillard", 48: "Brouillard givrant",
    51: "Bruine légère", 53: "Bruine", 55: "Bruine dense",
    56: "Bruine verglaçante", 57: "Bruine verglaçante",
    61: "Pluie légère", 63: "Pluie", 65: "Forte pluie",
    66: "Pluie verglaçante", 67: "Pluie verglaçante",
    71: "Neige légère", 73: "Neige", 75: "Forte neige", 77: "Grains de neige",
    80: "Averses", 81: "Averses", 82: "Fortes averses",
    85: "Averses de neige", 86: "Averses de neige",
    95: "Orage", 96: "Orage et grêle", 99: "Orage et grêle",
  };

  /* ======================================================================
     Utilitaires
     ====================================================================== */
  const round = (n) => Math.round(n);
  const hhmm = (iso) => iso.slice(11, 16);
  const toDate = (iso) => new Date(iso.length === 10 ? iso + "T12:00" : iso);

  function windDir(deg) {
    const dirs = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
    return dirs[Math.round(deg / 45) % 8];
  }

  function uvLevel(uv) {
    if (uv < 3) return { label: "Faible", color: "#4ade80" };
    if (uv < 6) return { label: "Modéré", color: "#facc15" };
    if (uv < 8) return { label: "Élevé", color: "#fb923c" };
    if (uv < 11) return { label: "Très élevé", color: "#f87171" };
    return { label: "Extrême", color: "#c084fc" };
  }

  function aqiLevel(v) {
    if (v <= 20) return { label: "Bon", color: "#4ade80" };
    if (v <= 40) return { label: "Correct", color: "#a3e635" };
    if (v <= 60) return { label: "Moyen", color: "#facc15" };
    if (v <= 80) return { label: "Médiocre", color: "#fb923c" };
    if (v <= 100) return { label: "Mauvais", color: "#f87171" };
    return { label: "Très mauvais", color: "#c084fc" };
  }

  /* ======================================================================
     Appels Open-Meteo
     ====================================================================== */
  // Le backend renvoie { forecast: {...Open-Meteo...}, air: { european_aqi } }
  function fetchWeather(loc) {
    return App.api("/weather", { lat: loc.latitude, lon: loc.longitude });
  }

  /* ======================================================================
     Rendu
     ====================================================================== */
  function renderNow(d) {
    const c = d.current;
    $("now-temp").textContent = `${round(c.temperature_2m)}°`;
    $("now-desc").textContent = WMO[c.weather_code] || "—";
    $("now-icon").innerHTML = weatherIcon(c.weather_code, !!c.is_day);
    $("now-feels").textContent = `${round(c.apparent_temperature)}°`;
    $("now-hum").textContent = `${round(c.relative_humidity_2m)}%`;
    $("now-wind").textContent = `${round(c.wind_speed_10m)} km/h ${windDir(c.wind_direction_10m)}`;
  }

  function currentHourIndex(d) {
    const key = d.current.time.slice(0, 13);
    const i = d.hourly.time.findIndex((t) => t.slice(0, 13) === key);
    return i < 0 ? 0 : i;
  }

  function renderHourly(d) {
    const h = d.hourly;
    const start = currentHourIndex(d);
    let html = "";
    for (let i = start; i < Math.min(start + 24, h.time.length); i++) {
      const rain = h.precipitation_probability[i];
      html += `
        <div class="hour${i === start ? " is-now" : ""}">
          <div>${i === start ? "Maint." : hhmm(h.time[i])}</div>
          ${weatherIcon(h.weather_code[i], !!h.is_day[i])}
          <div class="hour__temp">${round(h.temperature_2m[i])}°</div>
          <div class="hour__rain">${rain >= 20 ? rain + "%" : ""}</div>
        </div>`;
    }
    const track = $("hourly");
    track.innerHTML = html;
    track.scrollLeft = 0;
  }

  function renderUV(d) {
    const uv = d.hourly.uv_index[currentHourIndex(d)] ?? 0;
    const lvl = uvLevel(uv);
    // Arc de 270° (de 135° à 405°)
    const r = 40, cx = 50, cy = 50, start = 135, sweep = 270;
    const frac = Math.min(uv / 11, 1);
    const pt = (deg) => {
      const a = (deg * Math.PI) / 180;
      return [(cx + r * Math.cos(a)).toFixed(2), (cy + r * Math.sin(a)).toFixed(2)];
    };
    const arc = (from, to) => {
      const [x1, y1] = pt(from), [x2, y2] = pt(to);
      return `M${x1} ${y1} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
    };
    const end = start + Math.max(sweep * frac, 0.5);
    $("uv-gauge").innerHTML = `
      <svg viewBox="0 0 100 92">
        <path d="${arc(start, start + sweep)}" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="8" stroke-linecap="round"/>
        <path d="${arc(start, end)}" fill="none" stroke="${lvl.color}" stroke-width="8" stroke-linecap="round"/>
        <text x="50" y="52" text-anchor="middle" fill="#f3f4f6" font-size="24" font-weight="500">${round(uv)}</text>
        <text x="50" y="70" text-anchor="middle" fill="#9aa0ab" font-size="10">UV · ${lvl.label}</text>
      </svg>`;
  }

  function renderAir(aqi) {
    const v = $("aqi-value"), l = $("aqi-label");
    if (aqi == null) { v.textContent = "--"; l.textContent = "Air : n/d"; return; }
    const lvl = aqiLevel(aqi);
    v.textContent = round(aqi);
    l.textContent = `Air · ${lvl.label}`;
    l.style.color = lvl.color;
    document.querySelector(".aqi__leaf").style.color = lvl.color;
  }

  function renderSun(d) {
    const rise = d.daily.sunrise[0], set = d.daily.sunset[0];
    const now = toDate(d.current.time), tRise = toDate(rise), tSet = toDate(set);
    const isDay = now >= tRise && now <= tSet;
    const f = Math.min(Math.max((now - tRise) / (tSet - tRise), 0), 1);

    const cx = 100, cy = 92, r = 72;
    const ang = Math.PI * (1 - f);
    const sx = cx + r * Math.cos(ang), sy = cy - r * Math.sin(ang);
    const dayMin = Math.round((tSet - tRise) / 60000);
    const dayLen = `${Math.floor(dayMin / 60)} h ${String(dayMin % 60).padStart(2, "0")}`;

    $("sun").innerHTML = `
      <svg viewBox="0 0 200 118" role="img" aria-label="Lever ${hhmm(rise)}, coucher ${hhmm(set)}">
        <path d="M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="3" stroke-dasharray="3 5"/>
        ${isDay ? `<path d="M${cx - r} ${cy} A${r} ${r} 0 0 1 ${sx.toFixed(1)} ${sy.toFixed(1)}" fill="none" stroke="url(#g-sunarc)" stroke-width="4" stroke-linecap="round"/>` : ""}
        <line x1="14" y1="${cy}" x2="186" y2="${cy}" stroke="rgba(255,255,255,.12)"/>
        ${isDay
          ? `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="13" fill="rgba(251,191,36,.18)"/>
             <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="8" fill="url(#g-sun)"/>`
          : `<text x="${cx}" y="${cy - 26}" text-anchor="middle" fill="#9aa0ab" font-size="12">Nuit</text>`}
        <text x="${cx}" y="${cy - 6}" text-anchor="middle" fill="#6b7280" font-size="10">${dayLen} de jour</text>
        <text x="${cx - r}" y="112" text-anchor="middle" fill="#f3f4f6" font-size="12">↑ ${hhmm(rise)}</text>
        <text x="${cx + r}" y="112" text-anchor="middle" fill="#f3f4f6" font-size="12">↓ ${hhmm(set)}</text>
      </svg>`;
  }

  function renderDaily(d) {
    const dl = d.daily;
    const lo = Math.min(...dl.temperature_2m_min), hi = Math.max(...dl.temperature_2m_max);
    const span = Math.max(hi - lo, 1);
    $("daily").innerHTML = dl.time.map((t, i) => {
      const min = dl.temperature_2m_min[i], max = dl.temperature_2m_max[i];
      const left = ((min - lo) / span) * 100, width = Math.max(((max - min) / span) * 100, 4);
      const rain = dl.precipitation_probability_max[i];
      const name = i === 0 ? "Aujourd'hui" : toDate(t).toLocaleDateString(LOCALE, { weekday: "long" });
      return `
        <div class="day">
          <span class="day__name">${name}</span>
          ${weatherIcon(dl.weather_code[i], true)}
          <span class="day__rain">${rain >= 20 ? rain + "%" : ""}</span>
          <span class="day__min">${round(min)}°</span>
          <span class="day__bar"><i style="left:${left}%;width:${width}%"></i></span>
          <span class="day__max">${round(max)}°</span>
        </div>`;
    }).join("");
  }

  /* ======================================================================
     Carte radar (Leaflet + RainViewer)
     ====================================================================== */
  let map, marker, radarLayer;

  async function initMap(loc) {
    if (typeof L === "undefined") { $("map").innerHTML = '<p class="muted" style="padding:16px">Carte indisponible</p>'; return; }
    const center = [loc.latitude, loc.longitude];

    if (!map) {
      // attributionControl: false => plus de bandeau "Leaflet | © OpenStreetMap © CARTO…"
      map = L.map("map", { zoomControl: true, attributionControl: false }).setView(center, MAP_ZOOM);

      // Fond de carte Esri "Dark Gray" (gratuit, sans clé API).
      // CARTO affiche désormais un filigrane "API KEY REQUIRED" sans clé.
      const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/";

      // 1) Fond sombre avec frontières, SANS noms (sous le radar)
      L.tileLayer(ESRI + "World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 16,
        className: "map-base", // permet d'éclaircir ce calque dans weather.css
      }).addTo(map);

      // 2) Calque dédié aux noms de villes, placé AU-DESSUS du radar
      map.createPane("labels");
      map.getPane("labels").style.zIndex = 450;          // radar = 200, marqueur = 600
      map.getPane("labels").style.pointerEvents = "none"; // ne bloque pas la souris
      L.tileLayer(ESRI + "World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 16,
        pane: "labels",
      }).addTo(map);

      marker = L.marker(center, { icon: L.divIcon({ className: "", html: '<div class="map__pin"></div>', iconSize: [14, 14] }) }).addTo(map);
      $("map").insertAdjacentHTML("beforeend", '<div class="map__time" id="map-time"></div>');
    } else {
      map.setView(center, MAP_ZOOM);
      marker.setLatLng(center);
    }
    // Recalcule la taille de la carte une fois la page mise en place
    setTimeout(() => map.invalidateSize(), 200);
    loadRadar();
  }

  async function loadRadar() {
    try {
      const radar = await App.api("/radar");
      if (radarLayer) map.removeLayer(radarLayer);
      radarLayer = L.tileLayer(radar.tiles, { opacity: RADAR_OPACITY, maxNativeZoom: 7, maxZoom: 16 }).addTo(map);
      const t = new Date(radar.time * 1000);
      $("map-time").textContent = "Radar " + t.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", timeZone: App.getLocation().timezone });
    } catch (_) { /* radar optionnel */ }
  }

  /* ======================================================================
     Orchestration
     ====================================================================== */
  let requestId = 0;

  async function load(loc) {
    const id = ++requestId;
    $("weather").setAttribute("aria-busy", "true");
    try {
      const { forecast: data, air } = await fetchWeather(loc);
      const aqi = air ? air.european_aqi : null;
      if (id !== requestId) return; // une autre ville a été demandée entre-temps
      renderNow(data);
      renderHourly(data);
      renderUV(data);
      renderAir(aqi);
      renderSun(data);
      renderDaily(data);
      document.title = `${round(data.current.temperature_2m)}° · ${loc.name} — Météo`;
    } catch (err) {
      console.error(err);
      App.toast("Impossible de récupérer la météo");
    } finally {
      if (id === requestId) $("weather").setAttribute("aria-busy", "false");
    }
  }

  // Boutons du carrousel horaire
  document.querySelectorAll(".hourly__nav").forEach((btn) =>
    btn.addEventListener("click", () => {
      const track = $("hourly");
      track.scrollBy({ left: track.clientWidth * 0.8 * Number(btn.dataset.dir), behavior: "smooth" });
    })
  );

  // Chargement initial + à chaque changement de ville
  App.onLocation((loc) => {
    load(loc);
    initMap(loc);
  });

  // Rafraîchissement automatique
  setInterval(() => {
    load(App.getLocation());
    if (map) loadRadar();
  }, REFRESH_MS);
})();
