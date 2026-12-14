/* ==========================================================================
   ORION — Page Sport
   Plan 18 semaines vers le Semi de Paris (7 mars 2027) + prépa EOPAN,
   repas du jour en sèche douce (midi transportable, sans banane),
   habitudes, suivi du poids. Données : localStorage « orion.sport ».
   ========================================================================== */
(() => {
  'use strict';

  /* ---------------------------------------------------------------------
     Réglages
     --------------------------------------------------------------------- */
  const CONFIG = {
    planStart: '2026-11-02',                 // lundi de la semaine 1
    race: { name: 'Semi de Paris', date: '2027-03-07' },
    startWeight: 75,                         // kg au 2 novembre
    storeKey: 'orion.sport',
    habits: [
      { id: 'mob',  emo: '🧘', label: 'Mobilité 10 min' },
      { id: 'eau',  emo: '💧', label: "1,5 L d'eau" },
      { id: 'leg',  emo: '🥦', label: 'Légumes midi et soir' },
      { id: 'psy',  emo: '🧠', label: 'Révisions EOPAN' },
      { id: 'dodo', emo: '🌙', label: 'Couché avant 23 h 30' },
    ],
    records: [
      { id: 'leger',     emo: '🏃', label: 'Luc Léger', unit: 'palier', step: '0.5' },
      { id: 'vma',       emo: '⚡', label: 'VMA', unit: 'km/h', step: '0.1' },
      { id: 'tractions', emo: '💪', label: 'Tractions', unit: 'max', step: '1' },
      { id: 'pompes',    emo: '🤸', label: 'Pompes', unit: 'max', step: '1' },
      { id: 'gainage',   emo: '🧱', label: 'Planche', unit: 's', step: '5' },
      { id: 'nage',      emo: '🏊', label: '100 m nage', unit: 'min:s', text: true, placeholder: 'm:ss' },
    ],
  };

  const LONG_KM = [10, 11, 12, 9, 13, 14, 15, 16, 12, 16, 17, 18, 14, 18, 19, 16, 12, 21.1];
  const LIGHT = new Set([4, 9, 13]);
  const SEMI_IN_LONG = { 12: 5, 14: 8, 15: 10, 16: 6 };
  const PHASES = {
    pre:    { label: 'avant le plan',     cls: 'base',   goal: 'Footings faciles et renfo pour démarrer.' },
    base:   { label: 'base aérobie',      cls: 'base',   goal: 'Presque tout en aisance respiratoire. On construit le moteur.' },
    dev:    { label: 'développement',     cls: 'dev',    goal: 'Le mardi va vite, le reste reste facile.' },
    spe:    { label: 'spécifique semi',   cls: 'spe',    goal: 'On apprivoise l\'allure semi et on allonge le dimanche.' },
    affut:  { label: 'affûtage',          cls: 'affut',  goal: 'Moins de volume, un peu de rythme. On garde du jus.' },
    course: { label: 'semaine de course', cls: 'course', goal: 'Sommeil, féculents, rien de nouveau. Dimanche, c\'est le jour.' },
    recup:  { label: 'récupération',      cls: 'base',   goal: 'Récupère, puis on fixe le prochain objectif.' },
  };

  /* Repas — sèche douce : protéines à chaque repas, légumes, féculents gardés
     autour des grosses séances. Tags : glu (féculents), prot, pre (digeste). */
  const MEALS = {
    pdj: [
      { t: 'Skyr, flocons d\'avoine, pomme en dés, quelques amandes', tags: ['prot', 'glu'] },
      { t: 'Œufs brouillés, pain complet, une orange', tags: ['prot'] },
      { t: 'Porridge à l\'eau, une cuillère de skyr, pomme râpée, cannelle', tags: ['glu'] },
      { t: 'Fromage blanc, muesli sans sucre ajouté, un kiwi', tags: ['prot'] },
      { t: 'Pain complet, fromage frais, jambon blanc, tomate', tags: ['prot'] },
    ],
    dej: [
      { t: 'Riz basmati, poulet au curry, courgettes', tags: ['prot', 'glu'] },
      { t: 'Salade de lentilles, œufs durs, carottes, concombre', tags: ['prot'] },
      { t: 'Boulgour, thon, haricots verts, carottes râpées', tags: ['prot', 'glu'] },
      { t: 'Wraps complets à la dinde, crudités, fromage frais', tags: ['prot'] },
      { t: 'Pâtes complètes, saumon, épinards, citron', tags: ['glu', 'prot'] },
      { t: 'Boulgour, pois chiches, poivrons rôtis, feta', tags: ['glu'] },
      { t: 'Pommes de terre, maquereau, haricots verts, moutarde', tags: ['glu', 'prot'] },
    ],
    col: [
      { t: 'Skyr nature et quelques noix', tags: ['prot'] },
      { t: 'Une pomme et un œuf dur', tags: ['prot'] },
      { t: 'Galettes de riz et une compote sans sucre ajouté', tags: ['pre', 'glu'] },
      { t: 'Fromage blanc à la cannelle', tags: ['prot'] },
      { t: 'Une tranche de pain d\'épices et un thé', tags: ['pre', 'glu'] },
    ],
    din: [
      { t: 'Cabillaud, légumes rôtis, un peu de riz', tags: ['prot'] },
      { t: 'Omelette aux légumes, salade, pain complet', tags: ['prot'] },
      { t: 'Poulet, haricots verts, patate douce', tags: ['prot', 'glu'] },
      { t: 'Soupe de légumes maison, deux œufs, tartine complète', tags: ['prot'] },
      { t: 'Pâtes complètes, sauce tomate, dinde hachée', tags: ['glu', 'prot'] },
      { t: 'Curry de lentilles corail et épinards, riz', tags: ['glu'] },
      { t: 'Saumon, brocolis, boulgour', tags: ['prot', 'glu'] },
      { t: 'Wok de bœuf, légumes, nouilles de riz', tags: ['glu', 'prot'] },
    ],
  };
  const MEAL_LABELS = { pdj: 'Matin', dej: 'Midi', col: 'Goûter', din: 'Soir' };
  const MEAL_EMO = { pdj: '🥣', dej: '🍱', col: '🍎', din: '🍽️' };
  const KIND_EMO = { run: '🏃', gym: '🏋️', swim: '🏊', bike: '🚴', rest: '😴', race: '🏁' };
  const emo = (e) => `<span class="sp-emo" aria-hidden="true">${e}</span>`;

  /* ---------------------------------------------------------------------
     Utilitaires
     --------------------------------------------------------------------- */
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const DAY = 864e5;
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
  const daysBetween = (a, b) => Math.round((b - a) / DAY);
  const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const frNum = (n, dec = 1) => String(Math.round(n * 10 ** dec) / 10 ** dec).replace('.', ',');
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const join = (...parts) => parts.filter(Boolean).join(' ');

  const store = {
    data: (() => { try { return JSON.parse(localStorage.getItem(CONFIG.storeKey)) || {}; } catch { return {}; } })(),
    save() { try { localStorage.setItem(CONFIG.storeKey, JSON.stringify(this.data)); } catch { /* plein ou bloqué */ } },
    bucket(name) { return (this.data[name] ??= {}); },
  };

  /* Allures : à partir de la VMA si elle est saisie, sinon durées prudentes */
  const vma = () => { const v = parseFloat(store.bucket('records').vma); return v >= 8 ? v : null; };
  const minPerKm = (pct, fallback) => (vma() ? 60 / (vma() * pct) : fallback);
  const pace = (pct) => {
    if (!vma()) return '';
    const s = Math.round(3600 / (vma() * pct));
    return `à ${Math.floor(s / 60)}'${pad(s % 60)}/km`;
  };
  const EF = 0.7, SEMI = 0.83, SEUIL = 0.87;

  /* ---------------------------------------------------------------------
     Plan : chaque séance = groupes de segments { d: durée (min, ou m en natation), z: zone }
     zones : 1 récup · 2 endurance · 3 tempo / allure semi · 4 vite · c gainage
     --------------------------------------------------------------------- */
  const START = parseDate(CONFIG.planStart);
  const RACE = parseDate(CONFIG.race.date);
  const TOTAL_WEEKS = LONG_KM.length;
  const weekOf = (d) => Math.floor(daysBetween(START, mondayOf(d)) / 7) + 1;
  const phaseOf = (w) => (w < 1 ? 'pre' : w <= 5 ? 'base' : w <= 11 ? 'dev' : w <= 16 ? 'spe' : w === 17 ? 'affut' : w === 18 ? 'course' : 'recup');

  const rep = (n, segs) => Array.from({ length: n }, () => segs).flat();
  const WU = { label: 'Échauffement', detail: '20 min de footing et gammes', segs: [{ d: 15, z: 1 }, { d: 5, z: 2 }] };
  const CD = { label: 'Retour au calme', detail: '10 min de trot', segs: [{ d: 10, z: 1 }] };
  const groupLen = (g) => g.segs.reduce((a, s) => a + s.d, 0);
  const sumSegs = (groups) => groups.reduce((a, g) => a + groupLen(g), 0);
  const run = (title, short, km, groups) => ({ kind: 'run', title, short, km, min: Math.round(sumSegs(groups)), groups });
  const rest = (note) => ({ kind: 'rest', title: 'Repos', short: 'Repos', km: 0, min: 0, note });

  function quality(w, ph, light) {
    const semiMin = (km) => km * minPerKm(SEMI, 4.75);
    if (ph === 'course') {
      return run('Déblocage', 'Déblocage', 7, [
        { label: 'Footing', detail: '30 min facile', segs: [{ d: 30, z: 2 }] },
        { label: '3 × 1 km', detail: join('allure semi', pace(SEMI)), segs: rep(3, [{ d: semiMin(1), z: 3 }, { d: 2, z: 1 }]) },
      ]);
    }
    if (ph === 'affut') {
      return run('Rappel d\'allure', 'Allure', 8, [WU,
        { label: '2 × 2 km', detail: join('allure semi', pace(SEMI)), segs: rep(2, [{ d: semiMin(2), z: 3 }, { d: 3, z: 1 }]) },
        { label: 'Lignes droites', detail: '4 accélérations', segs: rep(4, [{ d: 0.4, z: 4 }, { d: 1, z: 1 }]) }, CD]);
    }
    if (ph === 'spe' && !light) {
      const m = { 12: [3, 2], 14: [3, 3], 15: [2, 5] }[w];
      if (m) {
        return run('Allure semi', 'Allure semi', 11, [WU,
          { label: `${m[0]} × ${m[1]} km`, detail: join('allure semi', pace(SEMI), ', 3 min de trot entre').replace(' ,', ','), segs: rep(m[0], [{ d: semiMin(m[1]), z: 3 }, { d: 3, z: 1 }]) }, CD]);
      }
      return run('Seuil', 'Seuil', 10, [WU,
        { label: '2 × 10 min', detail: join('allure 10 km', pace(SEUIL)), segs: rep(2, [{ d: 10, z: 3 }, { d: 3, z: 1 }]) }, CD]);
    }
    if (ph === 'dev' && !light) {
      return w % 2
        ? run('VMA courte', 'VMA', 9, [WU,
          { label: '2 × 8 × 30 s', detail: join('30 s vite', pace(1), ', 30 s de trot').replace(' ,', ','), segs: rep(2, [...rep(8, [{ d: 0.5, z: 4 }, { d: 0.5, z: 1 }]), { d: 3, z: 1 }]) }, CD])
        : run('Seuil', 'Seuil', 9, [WU,
          { label: '3 × 8 min', detail: join('allure 10 km', pace(SEUIL), ', 2 min de trot').replace(' ,', ','), segs: rep(3, [{ d: 8, z: 3 }, { d: 2, z: 1 }]) }, CD]);
    }
    if (light) {
      return run('Fartlek souple', 'Fartlek', 7, [WU,
        { label: '8 × 1 min', detail: 'un peu plus vite, sans forcer', segs: rep(8, [{ d: 1, z: 3 }, { d: 2, z: 2 }]) }, CD]);
    }
    return w % 2
      ? run('Fartlek', 'Fartlek', 8, [WU,
        { label: '10 × 1 min', detail: '1 min vite, 1 min lent', segs: rep(10, [{ d: 1, z: 3 }, { d: 1, z: 1 }]) }, CD])
      : run('Footing et lignes droites', 'Footing', 8, [
        { label: 'Footing', detail: join('40 min facile', pace(EF)), segs: [{ d: 40, z: 2 }] },
        { label: 'Lignes droites', detail: '6 × 100 m en accélérant', segs: rep(6, [{ d: 0.4, z: 4 }, { d: 1, z: 1 }]) }, CD]);
  }

  /* Salle : semaine A (haut du corps) / semaine B (jambes et dos), en alternance.
     Tractions et pompes à chaque séance (épreuves EOPAN).
     sets = séries, reps = répétitions, rest = repos entre séries. */
  const GYM_A = (big, acc) => [
    { name: 'Tractions pronation', sets: 4, reps: 'max', rest: '2 min', hint: 'machine assistée si moins de 5' },
    { name: 'Développé couché', sets: 4, reps: big, rest: '2 min', hint: 'haltères' },
    { name: 'Rowing assis poulie', sets: 3, reps: acc, rest: '1 min 30' },
    { name: 'Développé épaules', sets: 3, reps: acc, rest: '1 min 30', hint: 'machine' },
    { name: 'Presse à cuisses', sets: 3, reps: acc, rest: '1 min 30' },
    { name: 'Leg curl allongé', sets: 3, reps: '12', rest: '1 min' },
    { name: 'Pompes', sets: 2, reps: 'max', rest: '1 min', hint: 'en fin de séance, pour l\'EOPAN' },
    { name: 'Planche', sets: 3, reps: '1 min', rest: '45 s' },
  ];
  const GYM_B = (big, acc) => [
    { name: 'Tractions prise neutre', sets: 4, reps: 'max', rest: '2 min', hint: 'lestées si plus de 12' },
    { name: 'Soulevé de terre roumain', sets: 3, reps: big, rest: '2 min', hint: 'dos plat, ischios' },
    { name: 'Fentes bulgares', sets: 3, reps: '8 / jambe', rest: '1 min 30' },
    { name: 'Tirage vertical poulie', sets: 3, reps: acc, rest: '1 min 30' },
    { name: 'Dips', sets: 3, reps: '8 à 12', rest: '1 min 30', hint: 'machine assistée si besoin' },
    { name: 'Mollets debout', sets: 3, reps: '15', rest: '1 min' },
    { name: 'Pompes', sets: 2, reps: 'max', rest: '1 min' },
    { name: 'Relevés de jambes', sets: 3, reps: '12', rest: '1 min' },
  ];

  function gym(w, ph, light) {
    if (ph === 'course') return rest('Pas de salle cette semaine. 15 min de mobilité suffisent.');
    const base = { kind: 'gym', short: 'Salle', km: 0 };
    if (ph === 'affut') {
      return { ...base, title: 'Salle : rappel léger', min: 35,
        note: 'Haut du corps seulement, rien de lourd pour les jambes. Arrête-toi avant l\'échec.',
        exercises: [
          { name: 'Tractions', sets: 3, reps: 'max', rest: '2 min' },
          { name: 'Développé couché', sets: 3, reps: '8', rest: '1 min 30' },
          { name: 'Rowing assis poulie', sets: 2, reps: '10', rest: '1 min 30' },
          { name: 'Pompes', sets: 2, reps: 'max', rest: '1 min' },
          { name: 'Planche', sets: 3, reps: '45 s', rest: '45 s' },
        ] };
    }
    // Base : volume et technique. Développement / spécifique : plus lourd sur les gros mouvements.
    const strong = ph === 'dev' || ph === 'spe';
    const big = strong ? '6 à 8' : '10 à 12';
    const acc = strong ? '8 à 10' : '10 à 12';
    const isA = w % 2 === 1;
    let ex = (isA ? GYM_A : GYM_B)(big, acc);
    if (light) ex = ex.map((e) => ({ ...e, sets: Math.max(2, e.sets - 1) }));
    if (ph === 'spe') ex = ex.map((e) => (/Presse|Fentes|Soulevé/.test(e.name) ? { ...e, sets: Math.min(e.sets, 2) } : e));
    return {
      ...base,
      title: isA ? 'Salle : haut du corps' : 'Salle : jambes et dos',
      min: light ? 50 : 65,
      note: `Échauffement : 5 min de rameur puis 2 séries légères du premier exercice. Charge : garde 2 répétitions en réserve${ph === 'spe' ? ', jambes allégées pour préserver la course' : ''}.`,
      exercises: ex,
    };
  }

  function swim(ph) {
    if (ph === 'course') return rest('Repos, ou 20 min de marche.');
    const s = { kind: 'swim', short: 'Natation', km: 0, optional: true, unit: 'm' };
    if (ph === 'affut') {
      return { ...s, title: 'Natation souple', min: 30, groups: [{ label: 'Crawl', detail: '30 min tranquille, technique', segs: [{ d: 1000, z: 2 }] }] };
    }
    return { ...s, title: 'Natation et apnée', min: 45, groups: [
      { label: '300 m', detail: 'échauffement', segs: [{ d: 300, z: 1 }] },
      { label: '8 × 50 m', detail: 'crawl technique', segs: rep(8, [{ d: 50, z: 2 }]) },
      { label: '4 × 100 m', detail: 'chronomètre-toi', segs: rep(4, [{ d: 100, z: 3 }]) },
      { label: 'Apnée', detail: '4 × 10 m, jamais seul', segs: rep(4, [{ d: 10, z: 4 }]) },
    ] };
  }

  function easy(ph, light) {
    if (ph === 'course') return run('Footing de veille', 'Footing', 4, [{ label: 'Footing', detail: '20 min très facile, 3 lignes droites', segs: [{ d: 20, z: 2 }] }]);
    const dur = light || ph === 'affut' ? 35 : 45;
    return run('Footing et gainage', 'Footing', Math.round(dur / 6), [
      { label: 'Footing', detail: join(`${dur} min en pouvant parler`, pace(EF)), segs: [{ d: dur, z: 2 }] },
      { label: 'Gainage', detail: 'planche, latéral, superman', segs: [{ d: 10, z: 'c' }] },
    ]);
  }

  function long(w, ph) {
    if (ph === 'course') {
      const m = 21.1 * minPerKm(SEMI, 4.75);
      return { ...run(CONFIG.race.name, 'Semi', 21.1, [{ label: '21,1 km', detail: join('pars calme', pace(SEMI), ', accélère après le 15e km si tout va bien').replace(' ,', ','), segs: [{ d: m, z: 3 }] }]), kind: 'race' };
    }
    if (ph === 'recup') return run('Footing libre', 'Footing', 7, [{ label: 'Footing', detail: '45 min au plaisir', segs: [{ d: 45, z: 2 }] }]);
    const km = w < 1 ? 10 : LONG_KM[w - 1];
    const semi = SEMI_IN_LONG[w] || 0;
    const p = minPerKm(EF, 6), ps = minPerKm(SEMI, 4.75);
    const groups = semi
      ? [
        { label: `${km - semi - 1} km`, detail: join('en endurance', pace(EF)), segs: [{ d: (km - semi - 1) * p, z: 2 }] },
        { label: `${semi} km`, detail: join('allure semi', pace(SEMI)), segs: [{ d: semi * ps, z: 3 }] },
        { label: '1 km', detail: 'au calme', segs: [{ d: p, z: 1 }] },
      ]
      : [{ label: `${frNum(km)} km`, detail: join('en endurance', pace(EF), km >= 15 ? ', avec de l\'eau' : '').replace(' ,', ','), segs: [{ d: km * p, z: 2 }] }];
    return run('Sortie longue', 'Sortie longue', km, groups);
  }

  function sessionFor(d) {
    const w = weekOf(d), ph = phaseOf(w), light = LIGHT.has(w);
    switch ((d.getDay() + 6) % 7) {
      case 0: return rest('Mobilité 15 min et un peu de marche. On récupère.');
      case 1: return quality(w, ph, light);
      case 2: return gym(w, ph, light);
      case 3: return swim(ph);
      case 4: return easy(ph, light);
      case 5: return ph === 'course'
        ? rest('Veille de course : marche, eau, pâtes au dîner, dossard prêt.')
        : { kind: 'bike', title: 'Vélo souple', short: 'Vélo', km: 0, min: 45, optional: true,
          groups: [{ label: '45 min', detail: 'très facile, ou repos si tu es fatigué', segs: [{ d: 45, z: 1 }] }] };
      default: return long(w, ph);
    }
  }

  /* ---------------------------------------------------------------------
     Rendus
     --------------------------------------------------------------------- */
  const isDone = (k) => !!store.bucket('done')[k];
  const ZH = { 1: 30, 2: 52, 3: 78, 4: 100, c: 40 };
  const ZLABEL = { 1: 'récup', 2: 'endurance', 3: 'tempo', 4: 'vite', c: 'gainage' };

  function profileHTML(s) {
    const zones = new Set();
    const bars = s.groups.flatMap((g) => g.segs).map((seg) => {
      zones.add(seg.z);
      return `<i class="sp-z sp-z--${seg.z}" style="flex-grow:${seg.d};height:${ZH[seg.z]}%"></i>`;
    }).join('');
    const caps = s.groups.map((g) => `<div class="sp-cap" style="flex-grow:${groupLen(g)}"><b>${esc(g.label)}</b><span>${esc(g.detail)}</span></div>`).join('');
    const legend = [1, 2, 3, 4, 'c'].filter((z) => zones.has(z)).map((z) => `<span><i class="sp-z--${z}"></i>${ZLABEL[z]}</span>`).join('');
    return `
      <div class="sp-profile" role="img" aria-label="Profil d'intensité de la séance">${bars}</div>
      <div class="sp-caps">${caps}</div>
      <div class="sp-legend">${legend}</div>`;
  }

  function exercisesHTML(s) {
    return `<ul class="sp-ex">${s.exercises.map((e) => `
      <li>
        <span class="sp-ex__n">${esc(e.name)}${e.hint ? `<small>${esc(e.hint)}</small>` : ''}</span>
        <span class="sp-ex__sets" aria-label="${e.sets} séries">${'<i></i>'.repeat(e.sets)}</span>
        <span class="sp-ex__r">${e.sets} × ${esc(e.reps)}</span>
        <span class="sp-ex__rest" title="Repos entre les séries">⏱ ${esc(e.rest || '')}</span>
      </li>`).join('')}</ul>${s.note ? `<p class="sp-note">${esc(s.note)}</p>` : ''}`;
  }

  function renderToday(d) {
    const s = sessionFor(d), k = keyOf(d), done = isDone(k);
    const w = weekOf(d), ph = phaseOf(w);
    const tmr = sessionFor(addDays(d, 1));
    const when = w >= 1 && w <= TOTAL_WEEKS ? `semaine ${w} sur ${TOTAL_WEEKS}, ${PHASES[ph].label}${LIGHT.has(w) ? ' (allégée)' : ''}` : PHASES[ph].label;
    const figs = s.kind === 'rest' ? '' : `
      <div class="sp-figs">
        ${s.min ? `<span><b>${s.min}</b> min</span>` : ''}
        ${s.km ? `<span><b>${frNum(s.km)}</b> km</span>` : ''}
      </div>`;
    const body = s.kind === 'rest' ? `<p class="sp-rest">${esc(s.note)}</p>` : s.exercises ? exercisesHTML(s) : profileHTML(s);

    const card = $('#sp-today');
    card.className = `card sp-card sp-today sp-k--${s.kind}`;
    card.innerHTML = `
      <header class="sp-today__head">
        <div>
          <p class="sp-today__when">${esc(cap(d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })))}, ${esc(when)}</p>
          <h1 class="sp-today__title">${emo(KIND_EMO[s.kind])}${esc(s.title)}${s.optional ? ' <small>si tu as le temps</small>' : ''}</h1>
        </div>
        ${figs}
      </header>
      <div class="sp-today__body">${body}</div>
      <footer class="sp-today__foot">
        <span>Demain : ${esc(tmr.title.charAt(0).toLowerCase() + tmr.title.slice(1))}${tmr.kind !== 'rest' && tmr.min ? `, ${tmr.min} min` : ''}</span>
        ${s.kind !== 'rest' ? `<button class="sp-btn${done ? ' is-done' : ''}" data-done="${k}" aria-pressed="${done}">${done ? '✅ Séance validée' : 'Valider la séance'}</button>` : ''}
      </footer>`;
  }

  function renderWeek(d) {
    const mon = mondayOf(d);
    let planned = 0, doneN = 0, kmPlan = 0, kmDone = 0;
    const rows = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(mon, i), k = keyOf(day), s = sessionFor(day), dn = isDone(k);
      const isToday = k === keyOf(d), past = day < d;
      if (s.kind !== 'rest' && !s.optional) { planned++; kmPlan += s.km; }
      if (dn && s.kind !== 'rest') { doneN++; kmDone += s.km; }
      const state = s.kind === 'rest' ? 'rest' : dn ? 'done' : past && !s.optional ? 'missed' : 'todo';
      return `<li class="sp-day sp-day--${state}${isToday ? ' is-today' : ''}">
        <span class="sp-day__d">${day.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')}</span>
        <span class="sp-day__t">${emo(KIND_EMO[s.kind])}${esc(s.short)}${s.optional ? '<em>option</em>' : ''}</span>
        <span class="sp-day__km">${s.km ? `${frNum(s.km)} km` : ''}</span>
        ${s.kind !== 'rest' ? `<button class="sp-tick${dn ? ' is-on' : ''}" data-done="${k}" aria-pressed="${dn}" aria-label="${esc(s.short)} : ${dn ? 'faite' : 'à faire'}"></button>` : '<span></span>'}
      </li>`;
    }).join('');
    $('#sp-week').innerHTML = `
      <header class="sp-head"><h2>📅 Cette semaine</h2><span class="sp-muted">${doneN >= planned && planned ? '🎉 ' : ''}${doneN} sur ${planned}</span></header>
      <ul class="sp-days">${rows}</ul>
      <p class="sp-week__km"><b>${frNum(kmDone)}</b> km courus sur ${frNum(kmPlan)} prévus</p>`;
  }

  function renderGoals(d) {
    const w = weekOf(d), ph = phaseOf(w);
    const jRace = daysBetween(d, RACE);

    // Poids : une valeur par semaine (clé = lundi de la semaine)
    const weights = store.bucket('weights');
    const wk = keyOf(mondayOf(d));
    const entries = Object.entries(weights).filter(([, v]) => v).sort();
    const last = entries.length ? parseFloat(entries[entries.length - 1][1]) : null;
    const delta = last != null ? last - CONFIG.startWeight : null;

    const track = LONG_KM.map((_, i) => `<i class="sp-w sp-w--${PHASES[phaseOf(i + 1)].cls}${i + 1 < w ? ' is-past' : ''}${i + 1 === w ? ' is-now' : ''}"></i>`).join('');

    $('#sp-goals').innerHTML = `
      <header class="sp-head"><h2>🏁 ${esc(CONFIG.race.name)}</h2><span class="sp-muted">7 mars</span></header>
      <p class="sp-count"><b>${jRace > 0 ? jRace : jRace === 0 ? '🎉' : '✔'}</b>${jRace > 0 ? ' jours' : jRace === 0 ? ' c\'est aujourd\'hui' : ' terminé'}</p>
      <div class="sp-track" role="img" aria-label="Semaine ${w} sur ${TOTAL_WEEKS}">${track}</div>
      <p class="sp-race__goal">${esc(PHASES[ph].goal)}</p>
      <label class="sp-field sp-weight">
        <span>⚖️ Poids cette semaine${delta != null ? ` <em class="${delta <= 0 ? 'is-good' : ''}">${delta > 0 ? '+' : delta < 0 ? '−' : ''}${frNum(Math.abs(delta))} kg</em>` : ''}</span>
        <input type="number" step="0.1" min="40" max="150" data-weight="${wk}" value="${esc(weights[wk] || '')}" placeholder="${frNum(last ?? CONFIG.startWeight)}">
      </label>`;
  }

  function renderEopan(d) {
    const rec = store.bucket('records');
    const eopan = rec.eopanDate;
    const jE = eopan ? daysBetween(d, parseDate(eopan)) : null;
    $('#sp-eopan').innerHTML = `
      <header class="sp-head"><h2>⚓ Prépa EOPAN</h2><span class="sp-muted">${jE == null ? '' : jE > 0 ? `J-${jE}` : jE === 0 ? '🎯 Jour J' : 'passée'}</span></header>
      <label class="sp-erow sp-erow--date">
        <span class="sp-erow__k">${emo('📆')}Sélection</span>
        <input type="date" data-rec="eopanDate" value="${esc(eopan || '')}">
      </label>
      <ul class="sp-erows">${CONFIG.records.map((f) => `
        <li><label class="sp-erow">
          <span class="sp-erow__k">${emo(f.emo)}<span>${esc(f.label)}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</span></span>
          <span class="sp-erow__v">
            <input ${f.text ? 'type="text" inputmode="numeric"' : `type="number" step="${f.step}" min="0"`} data-rec="${f.id}" value="${esc(rec[f.id] ?? '')}" placeholder="${esc(f.placeholder || '–')}">
            <small>${esc(f.unit)}</small>
          </span>
        </label></li>`).join('')}</ul>
      <p class="sp-src">Ta VMA sert à calculer tes allures. Épreuves à confirmer auprès du CIRFA.</p>`;
  }

  function dayType(d) {
    const s = sessionFor(d), t = sessionFor(addDays(d, 1));
    if (t.kind === 'race') return 'veilleRace';
    if (s.kind === 'race') return 'race';
    if (t.short === 'Sortie longue') return 'veille';
    if (s.short === 'Sortie longue') return 'long';
    if (s.kind === 'gym') return 'muscu';
    if (s.kind === 'run' && ['VMA', 'Seuil', 'Allure semi', 'Fartlek', 'Allure', 'Déblocage'].includes(s.short)) return 'qualite';
    if (s.kind === 'rest') return 'repos';
    return 'normal';
  }
  const TIPS = {
    veilleRace: 'Veille de course. Pâtes ou riz ce soir, et rien de nouveau.',
    race: 'Jour de course. Ce soir, un vrai repas : la sèche reprend lundi.',
    veille: 'Sortie longue demain. Garde les féculents ce soir, ce n\'est pas le jour pour réduire.',
    long: 'Après la sortie longue, féculents et protéines au repas suivant. On sèche les autres jours.',
    muscu: 'Jour de salle. Des protéines à chaque repas, surtout après la séance.',
    qualite: 'Séance rapide. Une petite collation 1 h 30 avant, des féculents au repas d\'après.',
    repos: 'Jour calme. Moitié d\'assiette en légumes, des protéines, peu de féculents.',
    normal: 'Moitié d\'assiette en légumes, des protéines, des féculents en petite portion.',
  };
  const PREF = {
    veilleRace: { dej: 'glu', din: 'glu', col: 'glu' },
    race: { din: 'glu' },
    veille: { din: 'glu' },
    long: { dej: 'glu', din: 'prot' },
    muscu: { pdj: 'prot', col: 'prot', din: 'prot' },
    qualite: { col: 'pre', din: 'glu' },
    repos: { pdj: 'prot', dej: 'prot', col: 'prot', din: 'prot' },
    normal: { col: 'prot', din: 'prot' },
  };

  function pickMeal(slot, d, type) {
    const pool = MEALS[slot];
    const tag = PREF[type][slot];
    const filtered = tag ? pool.filter((m) => m.tags.includes(tag)) : pool;
    const list = filtered.length ? filtered : pool;
    const doy = daysBetween(new Date(d.getFullYear(), 0, 1), d);
    const shift = (store.bucket('mealShift')[keyOf(d)] || {})[slot] || 0;
    const seed = { pdj: 0, dej: 3, col: 5, din: 1 }[slot];
    return list[(doy * (seed + 1) + seed + shift) % list.length];
  }

  function renderMeals(d) {
    const type = dayType(d);
    $('#sp-meals').innerHTML = `
      <header class="sp-head"><h2>🍽️ Repas</h2><span class="sp-muted">sèche douce</span></header>
      <p class="sp-meals__tip">${esc(TIPS[type])}</p>
      <ul class="sp-meals__list">${Object.keys(MEALS).map((slot) => `
        <li>
          <span class="sp-meals__k" title="${MEAL_LABELS[slot]}"><span class="sp-emo" role="img" aria-label="${MEAL_LABELS[slot]}">${MEAL_EMO[slot]}</span></span>
          <span class="sp-meals__v">${esc(pickMeal(slot, d, type).t)}${slot === 'dej' ? '<small>dans la boîte</small>' : ''}</span>
          <button class="sp-swap" data-meal="${slot}" aria-label="Autre idée pour le repas du ${MEAL_LABELS[slot].toLowerCase()}" title="Autre idée">🔄</button>
        </li>`).join('')}</ul>`;
  }

  function renderHabits(d) {
    const k = keyOf(d);
    const done = new Set(store.bucket('habits')[k] || []);
    const total = CONFIG.habits.length;
    const n = CONFIG.habits.filter((h) => done.has(h.id)).length;
    // Série : jours d'affilée avec toutes les habitudes cochées
    const all = store.bucket('habits');
    const full = (day) => (all[keyOf(day)] || []).filter((id) => CONFIG.habits.some((h) => h.id === id)).length >= total;
    let streak = 0;
    for (let day = full(d) ? d : addDays(d, -1); full(day); day = addDays(day, -1)) streak++;
    $('#sp-habits').innerHTML = `
      <header class="sp-head"><h2>✅ Habitudes</h2><span class="sp-muted">${n === total ? '🎉 ' : ''}${n} sur ${total}</span></header>
      <ul class="sp-habits__list">${CONFIG.habits.map((h) => `
        <li><button class="sp-habit${done.has(h.id) ? ' is-on' : ''}" data-habit="${h.id}" aria-pressed="${done.has(h.id)}">
          <span class="sp-tick${done.has(h.id) ? ' is-on' : ''}" aria-hidden="true"></span>
          <span class="sp-habit__t">${emo(h.emo)}${esc(h.label)}${h.sub ? ` <small>${esc(h.sub)}</small>` : ''}</span>
        </button></li>`).join('')}</ul>
      <p class="sp-streak${streak ? ' is-on' : ''}">${streak ? `🔥 ${streak} jour${streak > 1 ? 's' : ''} parfait${streak > 1 ? 's' : ''} d'affilée` : 'Coche tout pour lancer ta série 🔥'}</p>`;
  }

  /* ---------------------------------------------------------------------
     Cycle de vie
     --------------------------------------------------------------------- */
  let current = today();
  function renderAll() {
    current = today();
    renderToday(current);
    renderWeek(current);
    renderGoals(current);
    renderMeals(current);
    renderHabits(current);
    renderEopan(current);
  }

  function init() {
    const root = $('.sp');
    if (!root) return;

    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.done) {
        const done = store.bucket('done');
        if (done[b.dataset.done]) delete done[b.dataset.done]; else done[b.dataset.done] = true;
        store.save(); renderToday(current); renderWeek(current);
      } else if (b.dataset.habit) {
        const all = store.bucket('habits'), k = keyOf(current);
        const set = new Set(all[k] || []);
        if (set.has(b.dataset.habit)) set.delete(b.dataset.habit); else set.add(b.dataset.habit);
        all[k] = [...set]; store.save(); renderHabits(current);
      } else if (b.dataset.meal) {
        const all = store.bucket('mealShift'), k = keyOf(current);
        const cur = all[k] || {};
        all[k] = { ...cur, [b.dataset.meal]: (cur[b.dataset.meal] || 0) + 1 };
        store.save(); renderMeals(current);
      }
    });

    root.addEventListener('change', (e) => {
      const f = e.target;
      if (f.dataset.rec) {
        store.bucket('records')[f.dataset.rec] = f.value.trim();
        store.save(); renderEopan(current);
        if (f.dataset.rec === 'vma') renderToday(current);
      } else if (f.dataset.weight) {
        store.bucket('weights')[f.dataset.weight] = f.value.trim();
        store.save(); renderGoals(current);
      }
    });

    renderAll();
    setInterval(() => { if (keyOf(today()) !== keyOf(current)) renderAll(); }, 60 * 1000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
