/* ==========================================================================
   ORION — Page Aviation (LFPL Lognes-Émerainville)
   METAR / TAF des terrains voisins, vent ramené aux pistes, jour aéronautique,
   altitude densité, givrage carburateur.
   Données : /api/aviation/metar et /api/aviation/taf (backend/aviation.py)
   ========================================================================== */
(() => {
  'use strict';

  /* ---------------------------------------------------------------------
     Configuration — à adapter (limite de vent de travers, terrains…)
     --------------------------------------------------------------------- */
  const CONFIG = {
    home: {
      icao: 'LFPL',
      name: 'Lognes-Émerainville',
      lat: 48.8211,
      lon: 2.6261,
      elevFt: 359,
      magVar: 2,              // déclinaison magnétique (°E) — METAR en vrai, pistes en magnétique
      runways: [               // QFU magnétiques
        { id: '08L/26R', ends: ['08L', '26R'], qfu: [81, 261], surface: 'revêtue', dims: '700 × 20 m' },
        { id: '08R/26L', ends: ['08R', '26L'], qfu: [81, 261], surface: 'herbe',   dims: '1 100 × 100 m' },
      ],
      dayMarginMin: 30,       // ouverture : lever − 30 min → coucher + 30 min
    },
    // LFPL n'a ni METAR ni TAF : on s'appuie sur les terrains voisins
    stations: [
      { icao: 'LFPO', name: 'Paris-Orly',        lat: 48.7233, lon: 2.3794 },
      { icao: 'LFPM', name: 'Melun-Villaroche',  lat: 48.6047, lon: 2.6711 },
      { icao: 'LFPB', name: 'Paris-Le Bourget',  lat: 48.9694, lon: 2.4414 },
      { icao: 'LFPG', name: 'Paris-CDG',         lat: 49.0097, lon: 2.5478 },
      { icao: 'LFPN', name: 'Toussus-le-Noble',  lat: 48.7519, lon: 2.1061 },
    ],
    defaultRef: 'LFPO',
    xwindLimit: 15,           // limite personnelle de vent de travers (kt)
    staleMin: 75,             // METAR considéré ancien au-delà
    refreshMs: 5 * 60 * 1000,
    storeKey: 'orion.aviation',
    links: [
      { label: 'SOFIA', sub: 'NOTAM, dossier de vol, plan de vol', url: 'https://sofia-briefing.aviation-civile.gouv.fr/', icon: 'doc' },
      { label: 'Aéroweb',        sub: 'Météo-France : TEMSI, WINTEM, cartes', url: 'https://aviation.meteo.fr/', icon: 'cloud' },
      { label: 'SIA',            sub: 'Cartes VAC, eAIP, SUP AIP', url: 'https://www.sia.aviation-civile.gouv.fr/', icon: 'map' },
      { label: 'Windy',          sub: 'Vent en altitude autour de LFPL', url: 'https://www.windy.com/48.821/2.626?48.6,2.6,9', icon: 'wind' },
    ],
  };

  /* ---------------------------------------------------------------------
     Utilitaires
     --------------------------------------------------------------------- */
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n, l = 2) => String(n).padStart(l, '0');
  const rad = Math.PI / 180;
  const TZ = 'Europe/Paris';

  const fmtUTC = (d) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  const fmtLocal = (d) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
  const fmtDur = (ms) => {
    const m = Math.max(0, Math.round(ms / 60000));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)}`;
  };
  const ageMin = (iso) => (iso ? Math.round((Date.now() - Date.parse(iso)) / 60000) : null);

  const API_BASE = location.protocol === 'file:' ? 'http://127.0.0.1:8000/api' : '/api';
  async function getJSON(path, params = {}) {
    const url = new URL(API_BASE + path, location.href);
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${path} → HTTP ${r.status}`);
    return r.json();
  }
  const toast = (msg) => (window.App && typeof App.toast === 'function' ? App.toast(msg) : console.warn(msg));

  const store = {
    get() { try { return JSON.parse(localStorage.getItem(CONFIG.storeKey)) || {}; } catch { return {}; } },
    set(v) { try { localStorage.setItem(CONFIG.storeKey, JSON.stringify({ ...store.get(), ...v })); } catch { /* ignore */ } },
  };

  // Distance (NM) et relèvement vrai depuis LFPL
  function distBrg(lat, lon) {
    const { lat: la1, lon: lo1 } = CONFIG.home;
    const φ1 = la1 * rad, φ2 = lat * rad, Δφ = (lat - la1) * rad, Δλ = (lon - lo1) * rad;
    const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    const nm = 2 * 3440.065 * Math.asin(Math.sqrt(a));
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return { nm, brg: (Math.atan2(y, x) / rad + 360) % 360 };
  }
  const CARDINAL = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const cardinal = (deg) => CARDINAL[Math.round(deg / 45) % 8];

  /* Lever / coucher du soleil (algorithme NOAA simplifié, précision ~1 min) */
  function sunTimes(date, lat, lon) {
    const J2000 = 2451545.0;
    const jd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12) / 864e5 + 2440587.5;
    const n = Math.round(jd - J2000 + 0.0008);
    const Js = n - lon / 360;
    const M = (357.5291 + 0.98560028 * Js) % 360;
    const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
    const L = (M + C + 180 + 102.9372) % 360;
    const Jt = J2000 + Js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
    const dec = Math.asin(Math.sin(L * rad) * Math.sin(23.4397 * rad));
    const cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
    const H = Math.acos(Math.min(1, Math.max(-1, cosH))) / rad;
    const toDate = (j) => new Date((j - 2440587.5) * 864e5);
    return { rise: toDate(Jt - H / 360), set: toDate(Jt + H / 360) };
  }

  /* Textes décodés */
  const windText = (w) => {
    if (!w || w.speed == null) return '—';
    if (w.speed === 0) return 'Calme';
    const d = w.variable || w.dir == null ? 'VRB' : `${pad(w.dir, 3)}°`;
    return `${d} ${w.speed} kt${w.gust ? ` G${w.gust}` : ''}`;
  };
  const visText = (c) => {
    if (c.cavok) return 'CAVOK';
    if (c.vis_m == null) return '—';
    if (c.vis_m >= 10000) return '≥ 10 km';
    if (c.vis_m >= 5000) return `${(c.vis_m / 1000).toLocaleString('fr-FR')} km`;
    return `${c.vis_m.toLocaleString('fr-FR')} m`;
  };
  const cloudsList = (c) => {
    if (c.cavok) return ['CAVOK'];
    if (c.vv_ft != null) return [`Ciel invisible · VV ${c.vv_ft} ft`];
    if (!c.clouds?.length) return [c.nsc ? 'Pas de nuage significatif' : '—'];
    return c.clouds.map((l) => `${l.cover} ${l.base_ft ?? '///'} ft${l.type ? ` ${l.type}` : ''}`);
  };
  const ceilText = (c) => (c.cavok ? 'CAVOK' : c.ceiling_ft != null ? `${c.ceiling_ft.toLocaleString('fr-FR')} ft` : 'Aucun');

  const CAT_RANK = { VFR: 0, MVFR: 1, IFR: 2, LIFR: 3 };
  const CAT_LABEL = { VFR: 'Conditions VMC', MVFR: 'VMC marginales', IFR: 'IMC', LIFR: 'IMC sévères' };
  const catBadge = (cat, big = false) =>
    cat ? `<span class="av-cat av-cat--${cat.toLowerCase()}${big ? ' av-cat--big' : ''}">${cat}</span>` : '<span class="av-cat">—</span>';

  function flightCategory(vis, ceil) {
    if (vis == null && ceil == null) return null;
    const v = vis ?? 99999, c = ceil ?? 99999;
    if (c < 500 || v < 1500) return 'LIFR';
    if (c < 1000 || v < 5000) return 'IFR';
    if (c <= 3000 || v < 8000) return 'MVFR';
    return 'VFR';
  }

  /* Icônes (traits, 24×24) */
  const ICONS = {
    doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 10.5 3.75 3.75 0 0 0 7 18z"/>',
    map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
    wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  };
  const icon = (name) => `<svg class="av-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  /* ---------------------------------------------------------------------
     État
     --------------------------------------------------------------------- */
  const state = {
    ref: store.get().ref || CONFIG.defaultRef,
    metars: {},       // icao -> metar décodé
    tafs: {},         // icao -> taf décodé
    fetchedAt: null,
  };
  const stationInfo = (icao) => CONFIG.stations.find((s) => s.icao === icao) || { icao, name: icao };
  const refMetar = () => {
    const m = state.metars[state.ref];
    if (m?.available) return m;
    const fallback = CONFIG.stations.map((s) => state.metars[s.icao]).find((x) => x?.available);
    return fallback || null;
  };
  const refTaf = () => {
    const order = [state.ref, ...CONFIG.stations.map((s) => s.icao)];
    for (const id of order) if (state.tafs[id]?.available) return state.tafs[id];
    return null;
  };

  /* ---------------------------------------------------------------------
     En-tête : catégorie, horloges, jour aéronautique
     --------------------------------------------------------------------- */
  function renderClocks() {
    const now = new Date();
    $('#av-utc').textContent = fmtUTC(now);
    $('#av-local').textContent = fmtLocal(now);
  }

  function renderHeroCat() {
    const el = $('#av-hero-cat');
    const m = refMetar();
    if (!m) { el.innerHTML = '<span class="av-muted">METAR indisponible</span>'; return; }
    const info = stationInfo(m.station);
    const { nm } = distBrg(info.lat ?? m.lat, info.lon ?? m.lon);
    const age = ageMin(m.obs_time);
    const stale = age != null && age > CONFIG.staleMin;
    el.innerHTML = `
      ${catBadge(m.category, true)}
      <div class="av-hero__catTxt">
        <strong>${CAT_LABEL[m.category] || '—'}</strong>
        <span>d'après ${esc(m.station)} · ${Math.round(nm)} NM</span>
        <span class="${stale ? 'av-warn' : ''}">METAR ${age != null ? `il y a ${fmtDur(age * 60000)}` : ''}</span>
      </div>`;
  }

  function renderDay() {
    const { lat, lon, dayMarginMin } = CONFIG.home;
    const now = new Date();
    const today = sunTimes(now, lat, lon);
    const margin = dayMarginMin * 60000;
    const open = new Date(today.rise - margin), close = new Date(+today.set + margin);
    const isDay = now >= open && now < close;

    let status, sub;
    if (isDay) {
      status = `${icon('sun')} Jour aéronautique`;
      sub = `Nuit aéronautique dans <strong>${fmtDur(close - now)}</strong>`;
    } else {
      const next = now < open ? open : new Date(+sunTimes(new Date(+now + 864e5), lat, lon).rise - margin);
      status = `${icon('moon')} Nuit aéronautique`;
      sub = `Jour aéronautique dans <strong>${fmtDur(next - now)}</strong> (${fmtLocal(next)})`;
    }

    // Frise de 00 h à 24 h (heure locale)
    const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
    const h = +parts.find((p) => p.type === 'hour').value, mi = +parts.find((p) => p.type === 'minute').value;
    const dayStart = +now - (h * 60 + mi) * 60000;
    const pct = (t) => Math.min(100, Math.max(0, ((t - dayStart) / 864e5) * 100));

    $('#av-day').innerHTML = `
      <div class="av-day__top">
        <span class="av-day__status ${isDay ? 'is-day' : 'is-night'}">${status}</span>
        <span class="av-day__sub">${sub}</span>
      </div>
      <div class="av-day__bar">
        <span class="av-day__sun" style="left:${pct(today.rise)}%;width:${pct(today.set) - pct(today.rise)}%"></span>
        <span class="av-day__aero" style="left:${pct(open)}%;width:${pct(close) - pct(open)}%"></span>
        <span class="av-day__now" style="left:${pct(now)}%"></span>
      </div>
      <div class="av-day__labels">
        <span>Ouv. <b>${fmtLocal(open)}</b></span>
        <span>Soleil ${fmtLocal(today.rise)}–${fmtLocal(today.set)}</span>
        <span>Ferm. <b>${fmtLocal(close)}</b></span>
      </div>`;
  }

  /* ---------------------------------------------------------------------
     Vent sur les pistes
     --------------------------------------------------------------------- */
  function components(windMag, speed, qfu) {
    const a = (windMag - qfu) * rad;
    return { head: Math.round(speed * Math.cos(a)), cross: Math.round(speed * Math.sin(a)) };
  }

  function compassSVG(w, magDir) {
    const ticks = [];
    for (let d = 0; d < 360; d += 10) {
      const long = d % 30 === 0;
      ticks.push(`<line x1="0" y1="-96" x2="0" y2="${long ? -86 : -91}" transform="rotate(${d})" class="${long ? 'av-cmp__tick--l' : ''}"/>`);
    }
    const labels = [['N', 0], ['E', 90], ['S', 180], ['O', 270]].map(([t, d]) => {
      const x = 74 * Math.sin(d * rad), y = -74 * Math.cos(d * rad);
      return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}">${t}</text>`;
    }).join('');
    const qfu = CONFIG.home.runways[0].qfu[0];
    let arc = '', arrow = '';
    if (w && magDir != null && w.speed > 0) {
      if (w.var_from != null) {
        const f = w.var_from - CONFIG.home.magVar, t = w.var_to - CONFIG.home.magVar;
        const p = (d) => `${(103 * Math.sin(d * rad)).toFixed(1)} ${(-103 * Math.cos(d * rad)).toFixed(1)}`;
        const sweep = ((t - f) + 360) % 360;
        arc = `<path d="M ${p(f)} A 103 103 0 ${sweep > 180 ? 1 : 0} 1 ${p(t)}" class="av-cmp__var"/>`;
      }
      arrow = `<g transform="rotate(${magDir})" class="av-cmp__arrow">
          <line x1="0" y1="-104" x2="0" y2="-34"/>
          <path d="M -9 -46 L 0 -30 L 9 -46 Z"/>
        </g>`;
    }
    return `
      <svg class="av-cmp" viewBox="-112 -112 224 224" role="img" aria-label="Rose des vents et pistes">
        <circle r="96" class="av-cmp__ring"/>
        <g class="av-cmp__ticks">${ticks.join('')}</g>
        <g class="av-cmp__labels">${labels}</g>
        <g transform="rotate(${qfu})">
          <rect x="-9" y="-58" width="18" height="116" rx="3" class="av-cmp__rwy"/>
          <line x1="0" y1="-50" x2="0" y2="50" class="av-cmp__axis"/>
          <text x="0" y="52" class="av-cmp__num" transform="rotate(180 0 47)">08</text>
          <text x="0" y="-42" class="av-cmp__num">26</text>
        </g>
        ${arc}${arrow}
      </svg>`;
  }

  function renderWind() {
    const card = $('#av-wind');
    const m = refMetar();
    const body = card.querySelector('.av-body');
    if (!m) { body.innerHTML = '<p class="av-muted">Pas de vent disponible.</p>'; return; }
    const w = m.wind;
    const magDir = w && w.dir != null ? (w.dir - CONFIG.home.magVar + 360) % 360 : null;

    let detail = '';
    if (!w || w.speed == null) {
      detail = '<p class="av-muted">Vent non disponible.</p>';
    } else if (w.speed === 0 || magDir == null) {
      detail = `
        <div class="av-rwy">
          <span class="av-rwy__k">Piste</span><span class="av-rwy__v">Au choix</span>
        </div>
        <p class="av-note">${w.speed === 0 ? 'Vent calme.' : `Vent variable ${w.speed} kt : composantes maximales = ${w.speed} kt.`}</p>`;
    } else {
      // Piste la plus face au vent
      const [q1, q2] = CONFIG.home.runways[0].qfu;
      const c1 = components(magDir, w.speed, q1), c2 = components(magDir, w.speed, q2);
      const best = c1.head >= c2.head ? { qfu: q1, c: c1, end: '08' } : { qfu: q2, c: c2, end: '26' };
      const g = w.gust ? components(magDir, w.gust, best.qfu) : null;
      const xMax = Math.abs(g ? g.cross : best.c.cross);
      const limit = CONFIG.xwindLimit;
      const level = xMax > limit ? 'bad' : xMax > limit * 0.75 ? 'warn' : 'ok';
      const side = best.c.cross === 0 ? '' : best.c.cross > 0 ? 'de droite' : 'de gauche';
      const headLabel = best.c.head >= 0 ? 'Face' : 'Arrière';
      detail = `
        <div class="av-rwy">
          <span class="av-rwy__k">Piste probable</span>
          <span class="av-rwy__v">${best.end}<small> · QFU ${pad(best.qfu, 3)}°</small></span>
        </div>
        <div class="av-comp">
          <div><span>${headLabel}</span><b class="${best.c.head < 0 ? 'av-warn' : ''}">${Math.abs(best.c.head)} kt</b></div>
          <div><span>Travers ${side}</span><b>${Math.abs(best.c.cross)} kt</b></div>
          <div><span>Travers rafales</span><b>${g ? `${Math.abs(g.cross)} kt` : '—'}</b></div>
        </div>
        <div class="av-gauge av-gauge--${level}">
          <div class="av-gauge__bar"><span style="width:${Math.min(100, (xMax / (limit * 1.4)) * 100)}%"></span>
            <i style="left:${(1 / 1.4) * 100}%"></i></div>
          <div class="av-gauge__txt">
            <span>Max ${xMax} kt</span>
            <span>Limite ${limit} kt</span>
          </div>
        </div>`;
    }

    body.className = 'av-body av-wind__body';
    body.innerHTML = `
      <div class="av-wind__cmp">
        ${compassSVG(w, magDir)}
        <div class="av-wind__val">
          <b>${windText(w)}</b>
          <span>${magDir != null ? `${pad(Math.round(magDir), 3)}° mag.` : ''}${w?.var_from != null ? ` · var. ${pad(w.var_from, 3)}–${pad(w.var_to, 3)}°` : ''}</span>
        </div>
      </div>
      <div class="av-wind__detail">${detail}
        <p class="av-src">Vent ${esc(m.station)} · décl. ${CONFIG.home.magVar}° E</p>
      </div>`;
  }

  /* ---------------------------------------------------------------------
     METAR
     --------------------------------------------------------------------- */
  function renderMetar() {
    const card = $('#av-metar');
    const m = refMetar();
    const info = m ? stationInfo(m.station) : null;
    const age = m ? ageMin(m.obs_time) : null;

    const chips = CONFIG.stations.map((s) => {
      const x = state.metars[s.icao];
      const ok = x?.available;
      return `<button class="av-chip${s.icao === (m?.station) ? ' is-active' : ''}" data-ref="${s.icao}" ${ok ? '' : 'disabled'}>
        <i class="av-dot av-dot--${(x?.category || 'na').toLowerCase()}"></i>${s.icao}</button>`;
    }).join('');

    card.querySelector('.av-head').innerHTML = `
      <h2>METAR <span class="av-head__sub">${m ? `${esc(m.station)} · ${esc(info.name)}` : ''}</span></h2>
      ${m ? `<span class="av-pill ${age > CONFIG.staleMin ? 'av-pill--warn' : ''}">${m.obs_time ? fmtUTC(new Date(m.obs_time)) + 'Z' : ''} · ${age != null ? `il y a ${fmtDur(age * 60000)}` : ''}${m.auto ? ' · AUTO' : ''}</span>` : ''}`;

    const body = card.querySelector('.av-body');
    body.className = 'av-body';
    if (!m) { body.innerHTML = '<p class="av-muted">Aucun METAR disponible pour le moment.</p>'; return; }

    const wx = m.wx?.length ? m.wx.map((x) => x.text).join(', ') : (m.cavok ? 'Rien à signaler' : 'Aucun phénomène');
    const tiles = [
      ['Vent', windText(m.wind), m.wind?.var_from != null ? `variable ${pad(m.wind.var_from, 3)}–${pad(m.wind.var_to, 3)}°` : 'direction vraie'],
      ['Visibilité', visText(m), m.cavok ? 'plafond et visi OK' : ''],
      ['Plafond', ceilText(m), cloudsList(m).join(' · ')],
      ['Temps présent', wx, ''],
      ['Temp. / rosée', m.temp != null ? `${m.temp}° / ${m.dewp ?? '—'}°` : '—', m.temp != null && m.dewp != null ? `écart ${m.temp - m.dewp}°` : ''],
      ['QNH', m.qnh != null ? `${m.qnh} hPa` : '—', ''],
    ];
    body.innerHTML = `
      <div class="av-chips" role="tablist" aria-label="Station de référence">${chips}</div>
      <div class="av-tiles">
        ${tiles.map(([k, v, s]) => `<div class="av-tile"><span class="av-tile__k">${k}</span><b class="av-tile__v">${esc(v)}</b>${s ? `<span class="av-tile__s">${esc(s)}</span>` : ''}</div>`).join('')}
      </div>
      <code class="av-raw">${esc(m.raw)}</code>`;
  }

  /* ---------------------------------------------------------------------
     Performances & risques
     --------------------------------------------------------------------- */
  function carbIcing(t, td) {
    // Classement indicatif inspiré de l'abaque CAA (Safety Sense 14)
    const s = t - td;
    if (t < -10 || t > 35) return { level: 'ok', txt: 'Faible', sub: 'hors plage critique' };
    if (t >= -5 && t <= 25 && s <= 5) return { level: 'bad', txt: 'Sévère', sub: 'à toutes puissances' };
    if (t <= 30 && s <= 10) return { level: 'warn', txt: 'Modéré', sub: 'sévère au réduit (descente)' };
    if (s <= 20) return { level: 'warn', txt: 'Léger', sub: 'au réduit' };
    return { level: 'ok', txt: 'Faible', sub: 'air sec' };
  }

  function renderCalc() {
    const body = $('#av-calc .av-body');
    const m = refMetar();
    if (!m || m.temp == null || m.qnh == null) { body.innerHTML = '<p class="av-muted">Données insuffisantes.</p>'; return; }
    const elev = CONFIG.home.elevFt;
    const pa = Math.round(elev + (1013.25 - m.qnh) * 27);
    const isa = 15 - 1.98 * (pa / 1000);
    const da = Math.round(pa + 120 * (m.temp - isa));
    const td = m.dewp ?? m.temp;
    const spread = m.temp - td;
    const rh = Math.round(100 * Math.exp((17.625 * td) / (243.04 + td)) / Math.exp((17.625 * m.temp) / (243.04 + m.temp)));
    const cuBase = Math.round((spread * 400) / 100) * 100;
    const ice = carbIcing(m.temp, td);
    const fog = spread <= 2 ? { level: 'warn', txt: 'Possible', sub: 'écart T/Td ≤ 2°' } : spread <= 4 ? { level: 'warn', txt: 'À surveiller', sub: 'si refroidissement nocturne' } : { level: 'ok', txt: 'Faible', sub: `écart ${spread}°` };

    const rows = [
      ['Altitude pression', `${pa.toLocaleString('fr-FR')} ft`, `QNH ${m.qnh} · terrain ${elev} ft`, ''],
      ['Altitude densité', `${da.toLocaleString('fr-FR')} ft`, `ISA ${m.temp - Math.round(isa) >= 0 ? '+' : ''}${m.temp - Math.round(isa)}°`, da > 2000 ? 'warn' : ''],
      ['Base cumulus est.', `${cuBase.toLocaleString('fr-FR')} ft sol`, '≈ 400 ft par degré d\'écart', ''],
      ['Humidité relative', `${rh} %`, `T ${m.temp}° · Td ${td}°`, ''],
      ['Givrage carburateur', ice.txt, ice.sub, ice.level],
      ['Brume / brouillard', fog.txt, fog.sub, fog.level],
    ];
    body.className = 'av-body';
    body.innerHTML = `
      <ul class="av-rows">
        ${rows.map(([k, v, s, lvl]) => `
          <li class="av-row${lvl ? ` av-row--${lvl}` : ''}">
            <span class="av-row__k">${k}<small>${esc(s)}</small></span>
            <b class="av-row__v">${esc(v)}</b>
          </li>`).join('')}
      </ul>
      <p class="av-src">Calculé pour LFPL avec la température et le QNH de ${esc(m.station)}.</p>`;
  }

  /* ---------------------------------------------------------------------
     TAF — frise chronologique
     --------------------------------------------------------------------- */
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function mergeCond(base, ch) {
    const s = clone(base);
    if (ch.wind) s.wind = ch.wind;
    if (ch.cavok) { s.cavok = true; s.vis_m = 10000; s.clouds = []; s.wx = []; s.vv_ft = null; s.nsc = false; }
    else {
      if (ch.vis_m != null) { s.vis_m = ch.vis_m; s.cavok = false; }
      if (ch.nsw) s.wx = [];
      else if (ch.wx?.length) s.wx = ch.wx;
      if (ch.clouds?.length || ch.nsc || ch.vv_ft != null) {
        s.clouds = ch.clouds || []; s.nsc = !!ch.nsc; s.vv_ft = ch.vv_ft ?? null; s.cavok = false;
      }
    }
    const bases = (s.clouds || []).filter((c) => ['BKN', 'OVC'].includes(c.cover) && c.base_ft != null).map((c) => c.base_ft);
    if (s.vv_ft != null) bases.push(s.vv_ft);
    s.ceiling_ft = bases.length ? Math.min(...bases) : null;
    s.category = flightCategory(s.vis_m, s.ceiling_ft);
    return s;
  }
  function stateAt(taf, t) {
    let s = mergeCond({ clouds: [], wx: [] }, taf.base);
    let transition = false;
    for (const c of taf.changes) {
      const f = Date.parse(c.from), to = c.to ? Date.parse(c.to) : Infinity;
      if (c.type === 'FM' && t >= f) s = mergeCond({ clouds: [], wx: [] }, c);
      if (c.type === 'BECMG' && t >= f) {
        const after = mergeCond(s, c);
        if (t < to) {  // pendant la transition : on garde le pire des deux
          transition = true;
          if (CAT_RANK[after.category] > CAT_RANK[s.category]) s = after;
        } else s = after;
      }
    }
    return { s, transition };
  }
  const condSummary = (c) => {
    const bits = [];
    if (c.wind) bits.push(windText(c.wind));
    if (c.cavok) bits.push('CAVOK');
    else {
      if (c.vis_m != null && c.vis_m < 10000) bits.push(visText(c));
      if (c.wx?.length) bits.push(c.wx.map((x) => x.text).join(', '));
      if (c.ceiling_ft != null) bits.push(`plafond ${c.ceiling_ft} ft`);
      else if (c.clouds?.length) bits.push(cloudsList(c).join(' '));
    }
    return bits.join(' · ');
  };
  const localLabel = (t) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ });

  function renderTaf() {
    const card = $('#av-taf');
    const taf = refTaf();
    const body = card.querySelector('.av-body');
    if (!taf) {
      card.querySelector('.av-head').innerHTML = '<h2>TAF</h2>';
      body.innerHTML = '<p class="av-muted">Aucun TAF disponible.</p>';
      return;
    }
    const info = stationInfo(taf.station);
    const t0 = Date.parse(taf.valid_from), t1 = Date.parse(taf.valid_to), span = t1 - t0;
    const pct = (t) => ((t - t0) / span) * 100;
    const note = taf.station !== state.ref ? ` <span class="av-head__note">(${esc(state.ref)} n'émet pas de TAF)</span>` : '';
    card.querySelector('.av-head').innerHTML = `
      <h2>TAF <span class="av-head__sub">${esc(taf.station)} · ${esc(info.name)}</span>${note}</h2>
      <span class="av-pill">Valide ${new Date(t0).getUTCDate()}/${pad(new Date(t0).getUTCHours())}Z → ${new Date(t1).getUTCDate()}/${pad(new Date(t1).getUTCHours())}Z</span>`;

    // Segments horaires des conditions prévues
    const segs = [];
    for (let t = t0; t < t1; t += 3600e3) {
      const { s, transition } = stateAt(taf, t + 1);
      const key = `${s.category}|${windText(s.wind)}|${transition}|${s.vis_m}|${s.ceiling_ft}`;
      const last = segs[segs.length - 1];
      if (last && last.key === key) last.end = t + 3600e3;
      else segs.push({ key, start: t, end: t + 3600e3, s, transition });
    }
    const mainRow = segs.map((g) => {
      const w = pct(g.end) - pct(g.start);
      return `<div class="av-seg av-seg--${(g.s.category || 'na').toLowerCase()}${g.transition ? ' is-trans' : ''}" style="left:${pct(g.start)}%;width:${w}%"
                 title="${esc(localLabel(g.start))} → ${esc(localLabel(g.end))} : ${esc(condSummary(g.s))}">
        ${w > 16 ? `<b>${esc(g.s.category || '')}</b><span>${esc(windText(g.s.wind))}</span>` : w > 7 ? `<b>${esc(g.s.category || '')}</b>` : ''}
      </div>`;
    }).join('');

    // TEMPO / PROB en surimpression (sur plusieurs couloirs si chevauchement)
    const overlays = taf.changes.filter((c) => c.type === 'TEMPO' || c.type === 'PROB');
    const lanes = [];
    const ovHTML = overlays.map((c) => {
      const f = Date.parse(c.from), to = Date.parse(c.to);
      let lane = lanes.findIndex((end) => end <= f);
      if (lane === -1) { lane = lanes.length; lanes.push(to); } else lanes[lane] = to;
      const s = mergeCond(stateAt(taf, f + 1).s, c);
      const label = `${c.prob ? `PROB${c.prob} ` : ''}${c.type === 'TEMPO' ? 'TEMPO' : ''}`.trim();
      const w = pct(to) - pct(f);
      return `<div class="av-seg av-seg--ov av-seg--${(s.category || 'na').toLowerCase()}" style="left:${pct(f)}%;width:${w}%;top:${lane * 34}px"
                   title="${esc(label)} ${esc(localLabel(f))} → ${esc(localLabel(to))} : ${esc(condSummary(s))}">
        ${w > 9 ? `<b>${esc(c.prob ? `PROB${c.prob}` : 'TEMPO')}</b>` : ''}${w > 22 ? `<span>${esc(c.wx?.map((x) => x.text).join(', ') || condSummary(c))}</span>` : ''}
      </div>`;
    }).join('');

    // Graduations : toutes les 3 h (heure locale)
    const ticks = [];
    for (let t = Math.ceil(t0 / 3600e3) * 3600e3; t <= t1; t += 3600e3) {
      const hLoc = +new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ })
        .formatToParts(new Date(t)).find((p) => p.type === 'hour').value;
      if (hLoc % 3) continue;
      const day = hLoc === 0;
      const lbl = day ? new Date(t).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', timeZone: TZ }) : `${hLoc}h`;
      ticks.push(`<span class="av-tick${day ? ' av-tick--day' : ''}" style="left:${pct(t)}%">${lbl}</span>`);
    }
    const now = Date.now();
    const nowMark = now > t0 && now < t1 ? `<span class="av-tl__now" style="left:${pct(now)}%"></span>` : '';

    const list = [{ ...taf.base, type: 'Base' }, ...taf.changes].map((c) => {
      const when = c.type === 'Base' ? '' : c.type === 'FM' ? `dès ${localLabel(Date.parse(c.from))}` : `${localLabel(Date.parse(c.from))} → ${new Date(c.to).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ })}`;
      const label = c.type === 'Base' ? 'Base' : c.type === 'PROB' ? `PROB${c.prob}` : c.prob ? `PROB${c.prob} TEMPO` : c.type;
      return `<li><span class="av-tag">${esc(label)}</span><span class="av-when">${esc(when)}</span><span>${esc(condSummary(c)) || '—'}</span></li>`;
    }).join('');

    body.className = 'av-body av-taf__body';
    body.innerHTML = `
      <div class="av-tl">
        <div class="av-tl__lbl">Prévu</div>
        <div class="av-tl__track">${mainRow}${nowMark}</div>
        <div class="av-tl__lbl">TEMPO / PROB</div>
        <div class="av-tl__track av-tl__track--ov" style="height:${Math.max(1, lanes.length) * 34}px">${ovHTML || '<span class="av-muted av-tl__empty">Aucune</span>'}${nowMark}</div>
        <div></div>
        <div class="av-tl__ticks">${ticks.join('')}</div>
      </div>
      <div class="av-legend">
        <span><i class="av-dot av-dot--vfr"></i>VFR</span><span><i class="av-dot av-dot--mvfr"></i>MVFR</span>
        <span><i class="av-dot av-dot--ifr"></i>IFR</span><span><i class="av-dot av-dot--lifr"></i>LIFR</span>
        <span><i class="av-dot av-dot--trans"></i>BECMG en cours</span>
      </div>
      <ul class="av-taflist">${list}</ul>
      <details class="av-details">
        <summary>Message brut</summary>
        <code class="av-raw">${esc(taf.raw)}</code>
      </details>`;
  }

  /* ---------------------------------------------------------------------
     Terrains voisins
     --------------------------------------------------------------------- */
  function renderStations() {
    const body = $('#av-stations .av-body');
    const rows = CONFIG.stations
      .map((s) => ({ s, m: state.metars[s.icao], ...distBrg(s.lat, s.lon) }))
      .sort((a, b) => a.nm - b.nm)
      .map(({ s, m, nm, brg }) => {
        const ok = m?.available;
        const age = ok ? ageMin(m.obs_time) : null;
        const active = s.icao === refMetar()?.station;
        const vis = ok && !m.cavok && m.vis_m != null && m.vis_m < 10000 ? ` · ${visText(m)}` : '';
        return `<li class="av-st${active ? ' is-active' : ''}${ok ? '' : ' is-na'}" data-ref="${s.icao}" tabindex="0"
                    title="${esc(s.name)}${ok && m.qnh ? ` · QNH ${m.qnh}` : ''}">
          ${ok ? catBadge(m.category) : '<span class="av-cat">—</span>'}
          <span class="av-st__id"><b>${s.icao}</b><small>${Math.round(nm)} NM ${cardinal(brg)} · ${esc(s.name)}</small></span>
          <span class="av-st__wx"><b>${ok ? esc(windText(m.wind)) : 'n/d'}</b>
            <small class="${age > CONFIG.staleMin ? 'av-warn' : ''}">${ok ? `${esc(ceilText(m))}${esc(vis)} · ${age} min` : 'pas de METAR'}</small></span>
        </li>`;
      }).join('');
    body.className = 'av-body';
    body.innerHTML = `<ul class="av-stlist">${rows}</ul>`;
  }

  function renderLinks() {
    $('#av-links').innerHTML = CONFIG.links.map((l) => `
      <a class="av-link" href="${l.url}" target="_blank" rel="noopener" title="${esc(l.sub)}">
        ${icon(l.icon)}<span>${esc(l.label)}</span>
      </a>`).join('');
  }

  /* ---------------------------------------------------------------------
     Chargement & cycle de vie
     --------------------------------------------------------------------- */
  function renderAll() {
    renderHeroCat();
    renderDay();
    renderWind();
    renderMetar();
    renderCalc();
    renderTaf();
    renderStations();
  }

  async function load() {
    const ids = CONFIG.stations.map((s) => s.icao).join(',');
    const [mr, tr] = await Promise.allSettled([
      getJSON('/aviation/metar', { ids }),
      getJSON('/aviation/taf', { ids }),
    ]);
    if (mr.status === 'fulfilled') {
      state.metars = Object.fromEntries(mr.value.stations.map((x) => [x.station, x]));
      state.fetchedAt = mr.value.fetched_at;
    } else toast('METAR indisponibles');
    if (tr.status === 'fulfilled') state.tafs = Object.fromEntries(tr.value.tafs.map((x) => [x.station, x]));
    else toast('TAF indisponibles');
    renderAll();
  }

  function setRef(icao) {
    if (!state.metars[icao]?.available) return;
    state.ref = icao;
    store.set({ ref: icao });
    renderAll();
  }

  function init() {
    if (!$('#av-hero')) return;
    // Délégation unique (évite d'empiler des écouteurs à chaque rendu)
    document.querySelector('.av').addEventListener('click', (e) => {
      const t = e.target.closest('[data-ref]');
      if (t) setRef(t.dataset.ref);
    });
    document.querySelector('.av').addEventListener('keydown', (e) => {
      const t = e.target.closest('li[data-ref]');
      if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setRef(t.dataset.ref); }
    });

    renderClocks();
    renderDay();
    renderLinks();
    load();

    setInterval(renderClocks, 1000);
    setInterval(() => { renderDay(); renderHeroCat(); }, 30 * 1000);
    setInterval(load, CONFIG.refreshMs);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();