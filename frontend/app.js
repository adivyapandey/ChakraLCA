/* =====================================================================
   CHAKRA LCA — frontend application
   Pure ES6+, no framework. Sections:
     1. Config & model constants      5. Charts & map renderers
     2. Formatting & i18n             6. Workspace views (01–08)
     3. LCA engine (mirrors backend)  7. Events, router, boot
     4. State, history, API
   ===================================================================== */
'use strict';

/* ---------------------------------------------------------------------
   1. CONFIG & MODEL CONSTANTS
   --------------------------------------------------------------------- */
// Change this single line to point at the Render HTTPS URL in production.
const API_BASE_URL = window.location.origin;
// Offline fallbacks for the master data (used only if the API is unreachable).
const MASTER_FALLBACK_URLS = ['./ChakraMasterData.json', '../database/ChakraMasterData.json'];
const STORE_KEY = 'chakra_lca_state_v1';

// Mirrors backend/lca_engine.py; overwritten by /api/locations when the API is live.
let SPECS = {
  '2W':       { ev_wh_km: 32.0,  ice_g_km: 46.0,  km: 90000.0 },
  '3W':       { ev_wh_km: 85.0,  ice_g_km: 92.0,  km: 120000.0 },
  '4W_SEDAN': { ev_wh_km: 145.0, ice_g_km: 180.0, km: 150000.0 },
  '4W_SUV':   { ev_wh_km: 185.0, ice_g_km: 225.0, km: 150000.0 },
};
let BAT_EF = { LFP: 53.5, NMC: 68.0 };
let CREDIT = { second_life: 0.78, recycling: 0.88 };
const TEMP = { ref: 25.0, coef: 0.0045 };
const SEG_LABEL = { '2W': '2-Wheeler', '3W': '3W E-Auto', '4W_SEDAN': '4W Sedan', '4W_SUV': '4W SUV' };
const SEG_ORDER = ['2W', '3W', '4W_SEDAN', '4W_SUV'];
const LETTERS = ['A', 'B', 'C', 'D'];
const MAX_SCENARIOS = 4;
const YEAR0 = 2025;                 // grid data vintage FY 2025-26 = pathway origin

// Region codes (ISO 3166-2:IN style) keyed by master-data state name.
const CODES = {
  'Andaman & Nicobar Islands': 'AN', 'Andhra Pradesh': 'AP', 'Arunachal Pradesh': 'AR', 'Assam': 'AS', 'Bihar': 'BR',
  'Chandigarh': 'CH', 'Chhattisgarh': 'CG', 'Dadra & Nagar Haveli and Daman & Diu': 'DN', 'Delhi': 'DL', 'Goa': 'GA',
  'Gujarat': 'GJ', 'Haryana': 'HR', 'Himachal Pradesh': 'HP', 'Jammu & Kashmir': 'JK', 'Jharkhand': 'JH', 'Karnataka': 'KA',
  'Kerala': 'KL', 'Ladakh': 'LA', 'Lakshadweep': 'LD', 'Madhya Pradesh': 'MP', 'Maharashtra': 'MH', 'Manipur': 'MN',
  'Meghalaya': 'ML', 'Mizoram': 'MZ', 'Nagaland': 'NL', 'Odisha': 'OD', 'Puducherry': 'PY', 'Punjab': 'PB', 'Rajasthan': 'RJ',
  'Sikkim': 'SK', 'Tamil Nadu': 'TN', 'Telangana': 'TG', 'Tripura': 'TR', 'Uttar Pradesh': 'UP', 'Uttarakhand': 'UK', 'West Bengal': 'WB',
};
// Cartogram positions [row, col] for the tile-grid view (small UTs are full-size tiles).
const TILES = {
  LA: [0, 2], JK: [0, 3],
  CH: [1, 1], PB: [1, 2], HP: [1, 3], UK: [1, 4], AR: [1, 8],
  RJ: [2, 1], HR: [2, 2], DL: [2, 3], UP: [2, 4], BR: [2, 5], SK: [2, 6], AS: [2, 7], NL: [2, 8],
  GJ: [3, 1], MP: [3, 2], CG: [3, 3], JH: [3, 4], WB: [3, 5], ML: [3, 7], MN: [3, 8],
  DN: [4, 0], MH: [4, 2], TG: [4, 3], OD: [4, 4], TR: [4, 7], MZ: [4, 8],
  GA: [5, 2], KA: [5, 3], AP: [5, 4],
  LD: [6, 1], KL: [6, 3], TN: [6, 4], PY: [6, 5], AN: [6, 7],
};
// Choropleth: 6 discrete bins, cream → sand → ochre → sienna → espresso.
const BIN_EDGES = [0, 250, 450, 600, 750, 900];
const BIN_COLORS = ['#EDE4D3', '#DEC39B', '#D3A672', '#C68B53', '#9B552E', '#4A2212'];
const binOf = v => { let b = 0; for (let i = 1; i < BIN_EDGES.length; i++) if (v >= BIN_EDGES[i]) b = i; return b; };

/* ---------------------------------------------------------------------
   2. FORMATTING & i18n
   --------------------------------------------------------------------- */
const NF = {};
const nfmt = dp => NF[dp] || (NF[dp] = new Intl.NumberFormat('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
/** Indian digit grouping (1,50,000) with a true minus sign. */
const nf = (n, dp = 0) => (n == null || !isFinite(n)) ? '—' : nfmt(dp).format(n).replace('-', '−');
const sgn = (n, dp = 0) => (n > 0 ? '+' : n < 0 ? '−' : '') + nf(Math.abs(n), dp);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round10 = x => Math.round(x / 10) * 10;
const WORDS = { en: ['zero', 'one', 'two', 'three', 'four'], hi: ['शून्य', 'एक', 'दो', 'तीन', 'चार'] };

// Hindi labels for the interface chrome and key headings. Unlisted strings fall back to English.
const HI = {
  'Goal & Scope': 'लक्ष्य और दायरा', 'Grid & Climate': 'ग्रिड और जलवायु', 'Inventory': 'इन्वेंटरी', 'Results': 'परिणाम',
  'Scenarios': 'परिदृश्य', 'Policy Lab': 'नीति प्रयोगशाला', 'Data & Methods': 'डेटा और विधियाँ', 'Reports': 'रिपोर्ट',
  'India-localized EV lifecycle and carbon-parity simulator': 'भारत-केंद्रित ईवी जीवनचक्र और कार्बन-समता सिमुलेटर',
  'DATA VINTAGE': 'डेटा वर्ष', 'Engine live': 'इंजन चालू', 'Offline engine': 'ऑफ़लाइन इंजन', 'regions': 'क्षेत्र',
  'SCENARIO': 'परिदृश्य', 'COMPARING': 'तुलना', 'Autosaved': 'स्वतः सहेजा गया', 'Duplicate': 'प्रतिलिपि', 'Add scenario': 'परिदृश्य जोड़ें',
  'Export homologation brief': 'होमोलोगेशन ब्रीफ़ निर्यात करें', 'Export comparison': 'तुलना निर्यात करें', 'Export brief': 'ब्रीफ़ निर्यात करें',
  'Undo': 'पूर्ववत', 'Redo': 'फिर से करें',
  'Where will this vehicle charge?': 'यह वाहन कहाँ चार्ज होगा?',
  'Pick a state on the map. Grid intensity, distribution loss and summer temperature flow into the assessment.': 'नक्शे पर राज्य चुनें। ग्रिड तीव्रता, वितरण हानि और गर्मी का तापमान आकलन में शामिल होते हैं।',
  'Grid carbon intensity': 'ग्रिड कार्बन तीव्रता', 'Tile grid': 'टाइल ग्रिड', 'Boundary map': 'सीमा नक्शा', 'GRID YEAR': 'ग्रिड वर्ष',
  'SELECTED REGION': 'चयनित क्षेत्र', 'Effective at the plug': 'प्लग पर प्रभावी', 'Summer maximum (IMD)': 'ग्रीष्म अधिकतम (IMD)',
  'GENERATION MIX': 'उत्पादन मिश्रण', 'Operating parameters': 'संचालन मापदंड', 'VEHICLE SEGMENT': 'वाहन श्रेणी',
  'AMBIENT SUMMER TEMPERATURE': 'परिवेश गर्मी तापमान', 'URBAN CONGESTION INDEX': 'शहरी भीड़ सूचकांक',
  'Second-life BESS cascade': 'सेकंड-लाइफ BESS कैस्केड', 'End-of-life recycling credit': 'जीवन-अंत रीसाइक्लिंग क्रेडिट', 'Run assessment': 'आकलन चलाएँ',
  'Distribution loss': 'वितरण हानि', 'Physical loss': 'भौतिक हानि', 'AT&C loss': 'AT&C हानि', 'DISCOM': 'डिस्कॉम', 'State average': 'राज्य औसत',
  '2-Wheeler': 'दोपहिया', '3W E-Auto': 'ई-ऑटो', '4W Sedan': 'सेडान', '4W SUV': 'एसयूवी',
  'Carbon parity and lifecycle audit': 'कार्बन समता और जीवनचक्र लेखा-परीक्षा', 'CARBON PARITY HORIZON': 'कार्बन समता दूरी',
  'NET SAVING AT LIFETIME KM': 'जीवनकाल किमी पर शुद्ध बचत', 'USE-PHASE INTENSITY': 'उपयोग-चरण तीव्रता', 'THERMAL AND TRAFFIC PENALTY': 'तापीय और ट्रैफ़िक दंड',
  'CIRCULARITY BATTERY CREDIT': 'सर्कुलैरिटी बैटरी क्रेडिट', 'Cumulative lifecycle emissions': 'संचयी जीवनचक्र उत्सर्जन',
  'Where the emissions come from': 'उत्सर्जन कहाँ से आता है', 'What moves the answer most': 'उत्तर को सबसे अधिक क्या बदलता है',
  'Per vehicle': 'प्रति वाहन', 'Per km': 'प्रति किमी', 'Not reached': 'नहीं पहुँचा',
  'Same car, one grid': 'एक ही गाड़ी, एक ग्रिड', 'Same car, two grids': 'एक ही गाड़ी, दो ग्रिड', 'Same car, three grids': 'एक ही गाड़ी, तीन ग्रिड', 'Same car, four grids': 'एक ही गाड़ी, चार ग्रिड',
  'Parity horizon at a glance': 'समता दूरी एक नज़र में', 'Grid intensity': 'ग्रिड तीव्रता', 'Net saving vs ICE': 'ICE की तुलना में शुद्ध बचत',
  'Goal and scope': 'लक्ष्य और दायरा', 'Inventory: battery and circularity': 'इन्वेंटरी: बैटरी और सर्कुलैरिटी', 'Policy Lab ': 'नीति प्रयोगशाला',
  'Data and methods': 'डेटा और विधियाँ', 'Audit brief and exports': 'ऑडिट ब्रीफ़ और निर्यात',
  'METRIC': 'मापदंड', 'Baseline': 'आधार', 'Battery capacity': 'बैटरी क्षमता', 'Chemistry': 'रसायन', 'Lifetime distance': 'जीवनकाल दूरी',
  'Print / save as PDF': 'प्रिंट / PDF सहेजें', 'Download JSON': 'JSON डाउनलोड करें', 'Download HTML brief': 'HTML ब्रीफ़ डाउनलोड करें',
};

/* ---------------------------------------------------------------------
   3. LCA ENGINE — mirrors backend/lca_engine.py exactly (see api verify)
   --------------------------------------------------------------------- */
let DATA = null;                       // master data (from API or JSON fallback)
const stateByName = n => DATA.states.find(s => s.state.toLowerCase() === String(n).toLowerCase());
const stateByCode = c => DATA.states.find(s => CODES[s.state] === c);

/**
 * Core calculation. `inp` is a scenario; `ov` holds sensitivity overrides
 * (gridMult, iceMult, batMult, or any scenario field such as temp_c / lifetime_km).
 * Every figure the UI shows derives from this one function.
 */
function calc(inp, ov = {}) {
  const p = { ...inp, ...ov };
  const st = stateByName(p.state);
  const spec = SPECS[p.vehicle_type];
  // distribution loss: state default → DISCOM override → policy reduction
  let lossPct = p.loss_mode === 'physical' ? st.default_physical_loss_pct : st.default_atc_loss_pct;
  let discomLabel = 'State Average';
  if (p.discom_code) {
    const d = st.discoms.find(x => x.code.toLowerCase() === String(p.discom_code).toLowerCase());
    if (d) { lossPct = p.loss_mode === 'physical' ? d.physical_energy_loss_pct : d.atc_loss_pct; discomLabel = d.code; }
  }
  lossPct *= 1 - (p.loss_reduction_pct || 0) / 100;
  // grid decarbonisation pathway (scenario assumption; 2025 = verified FY 2025-26 data)
  const gridScale = Math.pow(1 - (p.decarb_rate || 0) / 100, Math.max(0, (p.grid_year || YEAR0) - YEAR0)) * (ov.gridMult ?? 1);
  const gridEf = st.effective_grid_ef_g_kwh * gridScale;
  const chargingEf = gridEf / (1 - lossPct / 100);
  const T = p.temp_c ?? st.summer_max_temp_c;
  const tf = T > TEMP.ref ? 1 + TEMP.coef * (T - TEMP.ref) : 1;
  const cong = p.congestion ?? 1;
  const evWh = spec.ev_wh_km * tf * cong;
  const km = p.lifetime_km ?? spec.km;
  const iceGkm = spec.ice_g_km * (ov.iceMult ?? 1);
  const evGkm = evWh / 1000 * chargingEf;
  const useKg = evGkm * km / 1000;
  const iceKg = iceGkm * km / 1000;
  const batRaw = p.battery_kwh * BAT_EF[p.chemistry] * (ov.batMult ?? 1);
  let batNet = batRaw;
  if (p.second_life) batNet *= CREDIT.second_life;
  if (p.recycling) batNet *= CREDIT.recycling;
  const parityFor = bat => {
    const gap = iceGkm - evGkm;
    if (gap <= 0) return { km: null, beyond: null };
    if (bat <= 0) return { km: 0, beyond: 0 };
    const x = bat * 1000 / gap;
    return x <= km ? { km: x, beyond: x } : { km: null, beyond: x };
  };
  const pc = parityFor(batNet), pn = parityFor(batRaw);
  return {
    st, spec, discomLabel, lossPct, gridScale, gridEf, chargingEf, T, tf, cong, evWh, km, iceGkm, evGkm,
    thermalPct: (tf - 1) * 100, trafficPct: (cong - 1) * 100, penaltyPct: (tf * cong - 1) * 100,
    useKg, iceKg, batRaw, batNet, creditKg: batNet - batRaw,
    evTotal: useKg + batNet, evNoCredit: useKg + batRaw,
    savings: iceKg - useKg - batNet, savingsNoCredit: iceKg - useKg - batRaw,
    parity: pc.km, parityBeyond: pc.beyond, parityNo: pn.km, parityNoBeyond: pn.beyond,
    creditOn: !!(p.second_life || p.recycling),
  };
}

/* Illustrative uncertainty model for the P10–P90 band: seeded Monte-Carlo over multiplicative
   analyst-assumed spreads (grid 8 %, EV consumption 5 %, battery 10 %, ICE 4 % — 1σ). */
const MC = (() => {
  let a = 20260214;
  const rnd = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  return Array.from({ length: 600 }, () => ({ grid: 1 + .08 * g(), ev: 1 + .05 * g(), bat: 1 + .10 * g(), ice: 1 + .04 * g() }));
})();
function uncertaintyBands(r, n) {
  const lo = (arr, q) => arr[Math.floor(q * (arr.length - 1))];
  const out = { ev: [], ice: [] };
  for (let k = 0; k <= n; k++) {
    const x = r.km * k / n;
    const ev = MC.map(m => r.batNet * m.bat + r.evGkm * m.grid * m.ev / 1000 * x).sort((p, q) => p - q);
    const ice = MC.map(m => r.iceGkm * m.ice / 1000 * x).sort((p, q) => p - q);
    out.ev.push([lo(ev, .1), lo(ev, .9)]); out.ice.push([lo(ice, .1), lo(ice, .9)]);
  }
  return out;
}

/** One-at-a-time sensitivity of net saving at lifetime km. */
function sensitivity(inp) {
  const base = calc(inp), b = base.savings;
  const d = ov => calc(inp, ov).savings - b;
  const rows = [
    { id: 'grid', label: 'Grid intensity (±20%)', lo: d({ gridMult: 1.2 }), hi: d({ gridMult: 0.8 }) },
    { id: 'credit', label: 'Second-life & recycling credits (off ↔ on)', lo: d({ second_life: false, recycling: false }), hi: d({ second_life: true, recycling: true }) },
    { id: 'ice', label: 'ICE fuel economy (±10%)', lo: d({ iceMult: 0.9 }), hi: d({ iceMult: 1.1 }) },
    { id: 'temp', label: 'Ambient temperature (48 °C to 20 °C)', lo: d({ temp_c: 48 }), hi: d({ temp_c: 20 }) },
    { id: 'bat', label: 'Battery manufacturing (±25%)', lo: d({ batMult: 1.25 }), hi: d({ batMult: 0.75 }) },
    { id: 'km', label: `Lifetime distance (${nf(base.km * .8)} to ${nf(base.km * 1.2)} km)`, lo: d({ lifetime_km: base.km * .8 }), hi: d({ lifetime_km: base.km * 1.2 }) },
    { id: 'loss', label: 'Distribution loss basis (physical ↔ AT&C)', lo: d({ loss_mode: 'atc' }), hi: d({ loss_mode: 'physical' }) },
  ];
  rows.forEach(r => { const a = Math.min(r.lo, r.hi), c = Math.max(r.lo, r.hi); r.neg = Math.min(a, 0); r.pos = Math.max(c, 0); r.mag = Math.max(-r.neg, r.pos); });
  return { base: b, rows: rows.sort((x, y) => y.mag - x.mag) };
}

/* ---------------------------------------------------------------------
   4. STATE, HISTORY, API
   --------------------------------------------------------------------- */
const newScenario = (o = {}) => ({
  state: 'Uttar Pradesh', discom_code: null, loss_mode: 'physical', vehicle_type: '4W_SEDAN', battery_kwh: 30, chemistry: 'LFP',
  second_life: true, recycling: true, temp_c: null, congestion: 1.0, lifetime_km: null,
  grid_year: YEAR0, decarb_rate: 3.0, loss_reduction_pct: 0, ...o,
});
const S = {
  scen: [newScenario(), newScenario({ state: 'Karnataka' }), newScenario({ state: 'Kerala' })],
  active: 0, view: 'grid', lang: 'en', mapMode: 'boundary', chartMode: 'vehicle',
  policy: { rate: 3.0, year: 2030, lossRed: 20, sl: true, rec: true },
  dataFilter: '', dataSort: { col: 'state', dir: 1 },
  api: { live: false, checked: false }, verify: {}, undo: [], redo: [], last: '',
};
const ROUTES = ['goal', 'grid', 'inventory', 'results', 'scenarios', 'policy', 'data', 'reports'];
const ROUTE_LABEL = { goal: 'Goal & Scope', grid: 'Grid & Climate', inventory: 'Inventory', results: 'Results', scenarios: 'Scenarios', policy: 'Policy Lab', data: 'Data & Methods', reports: 'Reports' };
const t = s => (S.lang === 'hi' && HI[s]) || s;
const cur = () => S.scen[S.active];
const scnName = i => `${LETTERS[i]} · ${S.scen[i].state}`;
const snapshot = () => JSON.stringify({ scen: S.scen, active: S.active, policy: S.policy });

function persist() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ scen: S.scen, active: S.active, policy: S.policy, lang: S.lang, mapMode: S.mapMode })); } catch (e) { /* storage may be blocked */ }
}
function restore() {
  try {
    const j = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!j || !Array.isArray(j.scen) || !j.scen.length) return;
    const ok = j.scen.every(x => stateByName(x.state) && SPECS[x.vehicle_type] && BAT_EF[x.chemistry]);
    if (!ok) return;
    S.scen = j.scen.slice(0, MAX_SCENARIOS).map(x => newScenario(x));
    S.active = clamp(j.active | 0, 0, S.scen.length - 1);
    S.policy = { ...S.policy, ...(j.policy || {}) };
    S.lang = j.lang === 'hi' ? 'hi' : 'en';
    S.mapMode = j.mapMode === 'tile' ? 'tile' : 'boundary';
  } catch (e) { /* ignore corrupt storage */ }
}
/** Record a committed change for undo/redo and autosave. */
function commit() {
  const now = snapshot();
  if (now !== S.last) { S.undo.push(S.last); if (S.undo.length > 100) S.undo.shift(); S.redo = []; S.last = now; }
  persist();
}
function loadSnapshot(s) { const j = JSON.parse(s); S.scen = j.scen; S.active = j.active; S.policy = j.policy; S.last = s; persist(); }
function undo() { if (!S.undo.length) return; S.redo.push(snapshot()); loadSnapshot(S.undo.pop()); renderAll(); }
function redo() { if (!S.redo.length) return; S.undo.push(snapshot()); loadSnapshot(S.redo.pop()); renderAll(); }

/* ---- API ---- */
async function fetchJSON(url, opt = {}, ms = 4000) {
  const ctl = new AbortController(); const id = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { ...opt, signal: ctl.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  finally { clearTimeout(id); }
}
async function loadData() {
  try {
    const d = await fetchJSON(API_BASE_URL + '/api/locations', {}, 5000);
    if (!d.states || d.states.length < 30) throw new Error('bad payload');
    DATA = d; S.api.live = true;
    if (d.vehicle_specs) SPECS = d.vehicle_specs;
    if (d.battery_ef_kg_kwh) BAT_EF = d.battery_ef_kg_kwh;
    if (d.credit_factors) CREDIT = d.credit_factors;
  } catch (e) {
    S.api.live = false;
    for (const u of MASTER_FALLBACK_URLS) { try { DATA = await fetchJSON(u, {}, 4000); break; } catch (e2) { /* try next */ } }
  }
  S.api.checked = true;
  return !!DATA;
}
const payload = inp => ({
  state: inp.state, discom_code: inp.discom_code || null, loss_mode: inp.loss_mode, vehicle_type: inp.vehicle_type,
  battery_kwh: inp.battery_kwh, chemistry: inp.chemistry, second_life: inp.second_life, recycling: inp.recycling,
  ambient_temp_c: inp.temp_c, congestion: inp.congestion, lifetime_km: inp.lifetime_km,
  grid_scale: Math.pow(1 - (inp.decarb_rate || 0) / 100, Math.max(0, inp.grid_year - YEAR0)), loss_reduction_pct: inp.loss_reduction_pct || 0,
});
/** Cross-check the client engine against POST /api/calculate (cached per input). */
async function verifyAgainstApi(inp) {
  const key = JSON.stringify(payload(inp));
  if (S.verify[key]) return S.verify[key];
  if (!S.api.live) return (S.verify[key] = { state: 'offline' });
  try {
    const api = await fetchJSON(API_BASE_URL + '/api/calculate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload(inp)) }, 6000);
    const r = calc(inp);
    const dEv = Math.abs(api.ev_total_kg - r.evTotal), dIce = Math.abs(api.ice_total_kg - r.iceKg), dEf = Math.abs(api.charging_ef_g_kwh - r.chargingEf);
    const dPar = (api.parity_km_with_credit == null) !== (r.parity == null) ? 1 : (api.parity_km_with_credit == null ? 0 : Math.abs(api.parity_km_with_credit - r.parity));
    return (S.verify[key] = { state: (dEv < .11 && dIce < .11 && dEf < .011 && dPar < .6) ? 'ok' : 'mismatch', api, dEv, dPar });
  } catch (e) { return { state: 'offline' }; }
}
function verifyChip(v) {
  if (!v || v.state === 'pending') return `<span class="verify"><span class="dot off"></span>Checking engine…</span>`;
  if (v.state === 'ok') return `<span class="verify"><span class="dot"></span>Verified against API · Δ ${nf(v.dEv, 2)} kg</span>`;
  if (v.state === 'mismatch') return `<span class="verify"><span class="dot off"></span>API differs by ${nf(v.dEv, 1)} kg — check engine versions</span>`;
  return `<span class="verify"><span class="dot off"></span>API offline · client engine in use</span>`;
}

/* ---------------------------------------------------------------------
   5. CHARTS & MAP RENDERERS
   --------------------------------------------------------------------- */
const gridScaleOf = inp => Math.pow(1 - (inp.decarb_rate || 0) / 100, Math.max(0, inp.grid_year - YEAR0));
const INK = '#162133', TEAL = '#146C53', AMBER = '#C27D38', RUST = '#9E4735', SLATE = '#4B5563';

/* ---- India boundary map (true geometry, 36 states/UTs) ---- */
// Small UTs / island groups get a visible marker + outside label so they stay clickable.
// code: [label dx, dy, anchor, drawMarker]
const CALLOUT = { LD: [14, 4, 'start', true], CH: [-9, 3, 'end', true], DL: [9, 4, 'start', true], PY: [9, 4, 'start', true], GA: [-9, 4, 'end', true], DN: [-9, 4, 'end', true], AN: [18, 4, 'start', false] };

function regionAria(st, scale) { return `${st.state}, ${nf(st.effective_grid_ef_g_kwh * scale)} grams CO2 per kilowatt-hour`; }

function boundaryMapSVG(selName, scale) {
  const M = window.INDIA_MAP;
  // selected region is drawn last so its outline sits on top of its neighbours
  const regs = M.regions.filter(r => stateByName(r.state)).sort((a, b) => (a.state === selName) - (b.state === selName));
  let paths = '', marks = '';
  regs.forEach(r => {
    const st = stateByName(r.state), v = st.effective_grid_ef_g_kwh * scale, b = binOf(v), fill = BIN_COLORS[b];
    const co = CALLOUT[r.code], sel = r.state === selName ? ' sel' : '';
    const id = `data-state="${esc(r.state)}" data-v="${v.toFixed(1)}"`;
    if (co) {
      // small UTs / islands: path stays in the base layer, marker + label go on a top layer
      // so a neighbouring polygon (e.g. Haryana around Delhi) can never hide them
      const [dx, dy, anchor, mk] = co;
      paths += `<g class="rg${sel}" ${id} role="button" tabindex="0" aria-label="${esc(regionAria(st, scale))}"><path d="${r.d}" fill="${fill}"/></g>`;
      marks += `<g class="rg${sel}" ${id} aria-hidden="true">${mk ? `<circle class="mk" cx="${r.cx}" cy="${r.cy}" r="5.6" fill="${fill}"/>` : ''}<circle cx="${r.cx}" cy="${r.cy}" r="${r.code === 'AN' ? 20 : 12}" fill="transparent"/><text x="${r.cx + dx}" y="${r.cy + dy}" text-anchor="${anchor}" fill="${INK}" font-weight="500">${r.code}</text></g>`;
    } else {
      const fs = r.area < 700 ? 8.5 : 10;
      paths += `<g class="rg${sel}" ${id} role="button" tabindex="0" aria-label="${esc(regionAria(st, scale))}"><path d="${r.d}" fill="${fill}"/><text x="${r.cx}" y="${r.cy + 3}" text-anchor="middle" fill="${b >= 4 ? '#fff' : INK}" style="font-size:${fs}px">${r.code}</text></g>`;
    }
  });
  return `<svg class="mapsvg" viewBox="0 0 ${M.w} ${M.h}" role="group" aria-label="Map of India, grid carbon intensity by state and union territory">${paths}${marks}</svg>`;
}

/* ---- Tile-grid cartogram ---- */
function tileGridHTML(selName, scale) {
  const cells = Array.from({ length: 7 * 9 }, () => null);
  DATA.states.forEach(st => { const p = TILES[CODES[st.state]]; if (p) cells[p[0] * 9 + p[1]] = st; });
  return `<div class="tile-grid">${cells.map(st => {
    if (!st) return '<div class="tile empty"></div>';
    const v = st.effective_grid_ef_g_kwh * scale, b = binOf(v);
    return `<button class="tile${st.state === selName ? ' sel' : ''}" data-state="${esc(st.state)}" data-v="${v.toFixed(1)}" style="background:${BIN_COLORS[b]};color:${b >= 4 ? '#fff' : INK}" aria-label="${esc(regionAria(st, scale))}"><span>${CODES[st.state]}</span><span>${nf(v)}</span></button>`;
  }).join('')}</div>`;
}
function legendHTML() {
  return `<div class="legend">${BIN_COLORS.map(c => `<div style="background:${c}"></div>`).join('')}</div>
  <div class="legend-ticks"><span>0</span><span>250</span><span>450</span><span>600</span><span>750</span><span>900+</span></div>`;
}

/* ---- helpers ---- */
function niceMax(v) { const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; }
function xTicks(km) {
  const raw = km / 5, steps = [5000, 10000, 15000, 20000, 25000, 30000, 40000, 50000, 100000];
  const step = steps.find(s => s >= raw) || 100000, out = [];
  for (let x = 0; x <= km + 1; x += step) out.push(x);
  if (km - out[out.length - 1] > step * .35) out.push(km);
  return out;
}
const spread = (items, min) => { // push end-labels apart vertically
  items.sort((a, b) => a.y - b.y);
  for (let i = 1; i < items.length; i++) if (items[i].y - items[i - 1].y < min) items[i].y = items[i - 1].y + min;
  return items;
};

/* ---- Cumulative lifecycle emissions (with P10–P90 band, parity marker, hover) ---- */
let LC = null;
function lineChartHTML(r, mode) {
  const W = 940, H = 392, pl = 72, pr = 196, pt = 26, pb = 54, iw = W - pl - pr, ih = H - pt - pb, N = 40, perKm = mode === 'km';
  const B = uncertaintyBands(r, N);
  const f = { ev: x => r.batNet + r.evGkm / 1000 * x, nc: x => r.batRaw + r.evGkm / 1000 * x, ice: x => r.iceGkm / 1000 * x };
  const val = (v, x) => perKm ? v / x * 1000 : v;
  let ymax = 0;
  for (let k = perKm ? 4 : 0; k <= N; k++) {
    const x = r.km * k / N || 1;
    [f.ev(x), f.nc(x), f.ice(x), B.ev[k][1], B.ice[k][1]].forEach(v => { ymax = Math.max(ymax, val(v, x)); });
  }
  ymax = niceMax(ymax * 1.06);
  const X = x => pl + x / r.km * iw, Y = v => pt + ih - clamp(v / ymax, 0, 1.08) * ih;
  const k0 = perKm ? 1 : 0, ks = []; for (let k = k0; k <= N; k++) ks.push(k);
  const line = fn => ks.map(k => { const x = r.km * k / N; return `${X(x).toFixed(1)},${Y(val(fn(x), x)).toFixed(1)}`; }).join(' ');
  const band = arr => {
    const top = ks.map(k => { const x = r.km * k / N; return `${X(x).toFixed(1)},${Y(val(arr[k][1], x)).toFixed(1)}`; });
    const bot = ks.slice().reverse().map(k => { const x = r.km * k / N; return `${X(x).toFixed(1)},${Y(val(arr[k][0], x)).toFixed(1)}`; });
    return top.concat(bot).join(' ');
  };
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = ymax / 4 * i, y = Y(v); g += `<line x1="${pl}" x2="${pl + iw}" y1="${y}" y2="${y}"/><text x="${pl - 10}" y="${y + 4}" text-anchor="end">${nf(v)}</text>`; }
  xTicks(r.km).forEach(x => { g += `<text x="${X(x)}" y="${pt + ih + 22}" text-anchor="middle">${nf(x)}</text>`; });
  const endX = x => X(x), kEnd = r.km;
  const ends = spread([
    { y: Y(val(f.ev(kEnd), kEnd)), c: TEAL, t: 'CHAKRA LCA EV', v: val(f.ev(kEnd), kEnd) },
    { y: Y(val(f.ice(kEnd), kEnd)), c: AMBER, t: 'Petrol / diesel', v: val(f.ice(kEnd), kEnd) },
    ...(r.creditOn ? [{ y: Y(val(f.nc(kEnd), kEnd)), c: SLATE, t: 'EV, no credit', v: val(f.nc(kEnd), kEnd) }] : []),
  ], 19);
  const endLabels = ends.map(e => `<text class="endlab" x="${endX(kEnd) + 12}" y="${e.y + 4}" fill="${e.c}" style="fill:${e.c}">${e.t} ${nf(e.v)}</text>`).join('');
  let marker = '';
  if (r.parity != null) {
    const px = X(r.parity), py = Y(val(f.ev(Math.max(r.parity, r.km / N)), Math.max(r.parity, r.km / N)));
    const right = px > pl + iw * .62, tx = right ? px - 10 : px + 10, an = right ? 'end' : 'start';
    marker = `<line x1="${px}" x2="${px}" y1="${pt}" y2="${pt + ih}" stroke="${INK}" stroke-dasharray="3 4"/>
      <circle cx="${px}" cy="${py}" r="6.5" fill="#fff" stroke="${INK}" stroke-width="2.6"/>
      <text x="${tx}" y="${pt + 14}" text-anchor="${an}" style="fill:${INK};font-size:13px;font-weight:600">Parity · ${nf(round10(r.parity))} km</text>
      <text x="${tx}" y="${pt + 31}" text-anchor="${an}" style="font-family:var(--sans);font-size:12px">${r.creditOn ? 'EV with credit drops below ICE' : 'EV drops below ICE'}</text>`;
  } else {
    marker = `<text x="${pl + 14}" y="${pt + 18}" style="font-family:var(--sans);font-size:12.5px;fill:${RUST}">No parity within ${nf(r.km)} km — ${r.evGkm >= r.iceGkm ? 'EV use-phase emits more per km than the ICE baseline' : 'battery burden is not recovered in time'}</text>`;
  }
  LC = { r, mode, W, pl, iw, pt, ih, f, val, perKm, X, Y };
  return `<div class="chart" id="lc"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative lifecycle emissions versus distance for EV and ICE">
    <defs><clipPath id="plotclip"><rect x="${pl}" y="${pt - 4}" width="${iw}" height="${ih + 8}"/></clipPath></defs>
    <g class="grid">${g}</g>
    <g clip-path="url(#plotclip)">
      <polygon points="${band(B.ice)}" fill="${AMBER}" fill-opacity=".16"/>
      <polygon points="${band(B.ev)}" fill="${TEAL}" fill-opacity=".17"/>
      ${r.creditOn ? `<polyline points="${line(f.nc)}" fill="none" stroke="${SLATE}" stroke-width="2" stroke-dasharray="6 5"/>` : ''}
      <polyline points="${line(f.ice)}" fill="none" stroke="${AMBER}" stroke-width="2.8"/>
      <polyline points="${line(f.ev)}" fill="none" stroke="${TEAL}" stroke-width="3"/>
    </g>
    <line x1="${pl}" x2="${pl + iw}" y1="${pt + ih}" y2="${pt + ih}" stroke="${INK}" stroke-opacity=".5"/>
    <text x="${pl + iw / 2}" y="${H - 8}" text-anchor="middle" style="font-family:var(--sans);font-size:13px">Cumulative distance driven (km)</text>
    ${marker}${endLabels}
    <line id="hovline" x1="0" x2="0" y1="${pt}" y2="${pt + ih}" stroke="${INK}" stroke-opacity=".45" visibility="hidden"/>
    <rect id="hovrect" x="${pl}" y="${pt}" width="${iw}" height="${ih}" fill="transparent"/>
  </svg><div class="cursor-tip" id="lctip" hidden></div></div>`;
}
function attachLineHover() {
  const box = document.getElementById('lc'); if (!box || !LC) return;
  const svg = box.querySelector('svg'), rect = svg.querySelector('#hovrect'), line = svg.querySelector('#hovline'), tip = box.querySelector('#lctip');
  const { r, pl, iw, f, val, perKm, X, W } = LC;
  const unit = perKm ? 'g/km' : 'kg';
  rect.addEventListener('mousemove', e => {
    const b = svg.getBoundingClientRect(), sx = (e.clientX - b.left) / b.width * W;
    let x = clamp((sx - pl) / iw, 0, 1) * r.km; if (perKm) x = Math.max(x, r.km / 40);
    line.setAttribute('x1', X(x)); line.setAttribute('x2', X(x)); line.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<span class="k">Distance</span> ${nf(round10(x))} km<br><span class="k" style="color:#8fd1b8">CHAKRA EV</span> ${nf(val(f.ev(x), x))} ${unit}` +
      (r.creditOn ? `<br><span class="k">EV, no credit</span> ${nf(val(f.nc(x), x))} ${unit}` : '') + `<br><span class="k" style="color:#e8b27b">Petrol / diesel</span> ${nf(val(f.ice(x), x))} ${unit}`;
    const bb = box.getBoundingClientRect(), lx = e.clientX - bb.left, flip = lx > bb.width * .6;
    tip.style.left = (flip ? lx - tip.offsetWidth - 14 : lx + 14) + 'px'; tip.style.top = Math.max(0, e.clientY - bb.top - 20) + 'px';
  });
  rect.addEventListener('mouseleave', () => { line.setAttribute('visibility', 'hidden'); tip.hidden = true; });
}

/* ---- Generic small line chart (Policy Lab) ---- */
function miniLine(xs, series, o = {}) {
  const W = 560, H = 270, pl = 58, pr = 16, pt = 16, pb = 40, iw = W - pl - pr, ih = H - pt - pb;
  const all = series.flatMap(s => s.ys); let lo = Math.min(...all, 0), hi = Math.max(...all, 0);
  if (hi === lo) hi = lo + 1;
  const span = niceMax(hi - lo), top = lo < 0 ? Math.ceil(hi / (span / 4)) * span / 4 : span, bot = lo < 0 ? Math.floor(lo / (span / 4)) * span / 4 : 0;
  const X = i => pl + i / (xs.length - 1) * iw, Y = v => pt + ih - (v - bot) / (top - bot) * ih;
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = bot + (top - bot) / 4 * i; g += `<line x1="${pl}" x2="${pl + iw}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${pl - 8}" y="${Y(v) + 4}" text-anchor="end">${nf(v)}</text>`; }
  xs.forEach((x, i) => { if (i % 2 === 0 || xs.length < 8) g += `<text x="${X(i)}" y="${H - 20}" text-anchor="middle">${x}</text>`; });
  const lines = series.map(s => `<polyline fill="none" stroke="${s.c}" stroke-width="${s.w || 2.6}" ${s.dash ? 'stroke-dasharray="6 5"' : ''} points="${s.ys.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`).join('');
  const zero = (bot < 0 && top > 0) ? `<line x1="${pl}" x2="${pl + iw}" y1="${Y(0)}" y2="${Y(0)}" stroke="${INK}" stroke-opacity=".5"/>` : '';
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'Line chart')}"><g class="grid">${g}</g>${zero}${lines}
    <text x="${pl + iw / 2}" y="${H - 2}" text-anchor="middle" style="font-family:var(--sans);font-size:12.5px">${esc(o.xlabel || '')}</text></svg></div>`;
}

/* ---- Stage breakdown (stacked bars) ---- */
function stageBarsHTML(r) {
  const total = Math.max(r.evNoCredit, r.iceKg), pc = v => (v / total * 100).toFixed(3) + '%';
  const seg = (cls, color, v, label) => v > 0 ? `<div class="seg-b ${cls}" style="width:${pc(v)};background:${color}" title="${label}">${v / total > .09 ? nf(v) : ''}</div>` : '';
  const row = (name, tot, segs, extra = '') => `<div class="bars-title"><b>${name}</b><span class="mono">${tot}</span></div><div class="stackbar">${segs}</div>${extra}`;
  return `<div class="legend-row"><span><i class="sw" style="background:${INK}"></i>Battery manufacturing</span><span><i class="sw" style="background:#D48C46"></i>Electricity supply (incl. losses)</span><span><i class="sw" style="background:#8C3B2B"></i>Tailpipe</span><span><i class="sw hatch"></i>Circularity credit</span></div>
  ${row('Petrol / diesel', nf(r.iceKg), seg('tail', '#8C3B2B', r.iceKg, 'Tailpipe'))}
  ${row('EV, no credit', nf(r.evNoCredit), seg('mfg', INK, r.batRaw, 'Battery manufacturing') + seg('supply', '#D48C46', r.useKg, 'Electricity supply'))}
  ${row('CHAKRA LCA EV' + (r.creditOn ? ', with credit' : ''), `<span class="${r.creditOn ? 'pos' : ''}">${nf(r.evTotal)} net</span>`,
    seg('mfg', INK, r.batRaw, 'Battery manufacturing') + seg('supply', '#D48C46', r.useKg, 'Electricity supply') + (r.creditKg < 0 ? `<div class="seg-b hatch" style="width:${pc(-r.creditKg)}" title="Circularity credit">${-r.creditKg / total > .07 ? nf(r.creditKg) : ''}</div>` : ''),
    r.creditKg < 0 ? `<div class="credit-note">${nf(r.creditKg)} credit</div>` : '')}`;
}

/* ---- Tornado (what moves the answer) ---- */
function tornadoHTML(sn) {
  const max = Math.max(...sn.rows.map(r => r.mag), 1), W = 44;
  return `<div class="tornado"><div class="ends"><span>← lower saving</span><span>higher saving →</span></div>${sn.rows.map(r => {
    const wl = -r.neg / max * W, wr = r.pos / max * W;
    return `<div class="row"><div class="lab">${esc(t(r.label))}</div><div class="track"><div class="axis"></div>
      ${wl > 0 ? `<div class="b l" style="width:${wl}%"></div><div class="v" style="right:calc(50% + ${wl}% + 8px)">${sgn(r.neg)}</div>` : ''}
      ${wr > 0 ? `<div class="b r" style="width:${wr}%"></div><div class="v" style="left:calc(50% + ${wr}% + 8px)">${sgn(r.pos)}</div>` : ''}</div></div>`;
  }).join('')}</div>`;
}

/* ---- Parity horizon at a glance (paired bars) ---- */
function parityBarsHTML(items) {
  const maxKm = Math.max(...items.map(i => i.r.km));
  const SC = 80;  // bars use 80 % of the track so value labels always fit
  const w = km => (km / maxKm * SC).toFixed(2) + '%';
  return `<div class="legend-row"><span><i class="sw" style="background:${TEAL}"></i>With second-life credit</span><span><i class="sw dash"></i>Without credit</span></div>
  <div class="hbars">${items.map(({ name, r }) => `<div class="hb"><div>${esc(name)}</div><div class="bars">
    <div class="track">${r.parity != null ? `<div class="bar" style="width:${w(r.parity)}"></div><span class="lbl" style="left:calc(${w(r.parity)} + 10px)">${nf(round10(r.parity))}</span>` : `<span class="lbl m" style="left:0">Not reached within ${nf(r.km)} km</span>`}</div>
    <div class="track">${r.parityNo != null ? `<div class="bar dash" style="width:${w(r.parityNo)}"></div><span class="lbl m" style="left:calc(${w(r.parityNo)} + 10px)">${nf(round10(r.parityNo))}</span>` : `<div class="bar dash" style="width:${w(r.km)}"></div><span class="lbl m" style="left:calc(${w(r.km)} + 10px)">beyond ${nf(r.km)}</span>`}</div>
  </div></div>`).join('')}</div>`;
}

/* ---------------------------------------------------------------------
   6. WORKSPACE VIEWS
   --------------------------------------------------------------------- */
const $ = (s, el = document) => el.querySelector(s);
const head = (n, title, lede) => `<div class="eyebrow">${S.lang === 'hi' ? 'कार्यक्षेत्र' : 'WORKSPACE'} ${n} · ${esc(t(ROUTE_LABEL[ROUTES[+n - 1]]).toUpperCase())}</div><h1 class="page-title">${esc(t(title))}</h1>${lede ? `<p class="lede">${esc(t(lede))}</p>` : ''}`;
const scnTag = s => { const a = []; if (s.discom_code) a.push(s.discom_code); if (s.grid_year > YEAR0) a.push('grid ' + s.grid_year); if (s.loss_reduction_pct > 0) a.push('loss −' + s.loss_reduction_pct + '%'); return a.join(' · '); };
const creditText = s => s.second_life && s.recycling ? 'Second-life + recycling credit' : s.second_life ? 'Second-life credit' : s.recycling ? 'Recycling credit' : 'No circular credit';
const sourcePills = s => `<span class="pill src">CEA FY 2025-26</span><span class="pill src">${s.loss_mode === 'physical' ? 'PFC FY 2024-25 · physical loss' : 'PFC FY 2024-25 · AT&C loss'}</span><span class="pill src">ICCT baseline</span>${(s.second_life || s.recycling) ? '<span class="pill src">ISO 14044 credit</span>' : ''}`;
const pc = v => v == null ? t('Not reached') : nf(round10(v));
const seg = (items, bindAttr, current, extra = '') => `<div class="seg ${extra}" role="group">${items.map(([k, label]) => `<button type="button" ${bindAttr}="${k}" aria-pressed="${k === current}">${esc(t(label))}</button>`).join('')}</div>`;

const VIEWS = {};

/* ---------- 01 Goal & Scope ---------- */
VIEWS.goal = {
  render() {
    const stages = [
      ['Battery manufacturing', 'kWh × chemistry EF (LFP 53.5 / NMC 68.0 kg CO₂e/kWh)', 1],
      ['Grid generation', 'CEA FY 2025-26 state station + RE mix, g CO₂/kWh', 1],
      ['Distribution loss', 'PFC FY 2024-25: physical loss (default) or AT&C', 1],
      ['Charging and driving', 'Wh/km × thermal penalty above 25 °C × congestion', 1],
      ['Second life and recycling', 'Credits × 0.78 and × 0.88 on the battery burden', 1],
    ];
    const outside = [['Vehicle glider manufacturing', 'Not modelled'], ['Fuel well-to-tank (ICE)', 'Not modelled; ICE baseline is tailpipe g/km'], ['Charger and grid infrastructure', 'Not modelled']];
    return `${head('01', 'Goal and scope', 'What this assessment answers, the system boundary, and the vehicle baselines it uses.')}
    <div class="stack">
    <section class="card prose"><h2>Goal</h2>
      <p>Quantify, for any Indian state or union territory and any DISCOM, the distance at which an electric vehicle’s lifecycle emissions fall below those of a comparable petrol or diesel vehicle — the <b>carbon-parity horizon</b> — and the net lifetime saving at the end of vehicle life.</p>
      <p>The study follows the structure of <b>ISO 14040 / 14044</b>: goal and scope, inventory, impact assessment (GWP, kg CO₂e), interpretation. Intended audiences are policy researchers, homologation engineers and fleet planners.</p>
      <h3>Functional unit</h3>
      <p>One vehicle of the selected segment driven for its lifetime distance (segment default below, editable in Inventory), compared with one ICE vehicle of the same segment over the same distance.</p></section>
    <section class="card"><h2>System boundary</h2><div class="sub">Electric vehicle chain — in scope</div>
      <div class="chain">${stages.map((s, i) => `${i ? '<span class="arrow">→</span>' : ''}<div class="st"><b>${s[0]}</b><span>${s[1]}</span><div class="tag">In scope</div></div>`).join('')}</div>
      <div class="sub">Outside the engine boundary</div>
      <div class="chain">${outside.map(s => `<div class="st out"><b>${s[0]}</b><span>${s[1]}</span><div class="tag">Excluded</div></div>`).join('')}</div>
      <div class="sub">ICE comparator: tailpipe g CO₂/km × lifetime distance, using the segment baseline below.</div></section>
    <section class="card"><h2>Vehicle baselines</h2><div class="sub">Used by the calculation engine (served by the API when online)</div>
      <div class="tablewrap" style="margin-top:14px"><table class="data"><thead><tr><th>Segment</th><th class="n">EV Wh/km</th><th class="n">ICE g CO₂/km</th><th class="n">Lifetime km</th></tr></thead><tbody>
      ${SEG_ORDER.map(k => `<tr><td>${esc(t(SEG_LABEL[k]))}</td><td class="n">${nf(SPECS[k].ev_wh_km, 1)}</td><td class="n">${nf(SPECS[k].ice_g_km, 1)}</td><td class="n">${nf(SPECS[k].km)}</td></tr>`).join('')}</tbody></table></div></section>
    <section class="card prose"><h2>Known limitations</h2><ul>
      <li>Grid intensity is an <b>annual state average</b>; hourly charging patterns and open-access/captive power are not resolved.</li>
      <li>Battery manufacturing factors are global benchmarks, not India-specific plant data.</li>
      <li>The thermal penalty applies only above 25 °C; cold-climate heating loads are not modelled.</li>
      <li>Grid-year pathways, the congestion multiplier and the P10–P90 spreads are <b>analyst assumptions</b>, shown as such, not published statistics.</li></ul></section></div>`;
  },
};

/* ---------- 02 Grid & Climate ---------- */
function inspectorHTML(inp) {
  const r = calc(inp), st = r.st, code = CODES[st.state];
  const conv = st.conv_gen_gwh / st.total_gen_gwh * 100, re = st.re_gen_gwh / st.total_gen_gwh * 100;
  const yr = inp.grid_year > YEAR0 ? `projected ${inp.grid_year}` : 'FY 2025-26';
  return `<div class="eyebrow">${t('SELECTED REGION')}</div>
  <h3 class="region">${esc(st.state)} <span class="pill mono" style="font-size:13px">${code}</span></h3>
  <div><span class="hero-num">${nf(r.gridEf)}</span><span class="hero-unit">g CO₂/kWh · ${yr}</span></div>
  <div class="pills" style="margin:14px 0 0"><span class="pill src">${esc(st.grid_basis)}</span></div>
  <div class="field-label"><span class="eyebrow">${t('DISCOM')}</span></div>
  <select class="sel-input" data-bind="discom_code" data-type="strOrNull" aria-label="DISCOM">
    <option value="">${t('State average')}</option>${st.discoms.map(d => `<option value="${esc(d.code)}"${d.code === inp.discom_code ? ' selected' : ''}>${esc(d.code)} — ${esc(d.name)}</option>`).join('')}</select>
  ${st.discoms.length ? '' : '<div class="sub" style="font-size:12.5px;color:var(--muted);margin-top:6px">No DISCOM-level data for this region; the state average applies.</div>'}
  <div style="margin-top:14px">${seg([['physical', 'Physical loss'], ['atc', 'AT&C loss']], 'data-act="loss" data-v', inp.loss_mode, 'block')}</div>
  <div class="rows">
    <div class="r"><span>${t('Distribution loss')} · ${esc(r.discomLabel === 'State Average' ? t('State average') : r.discomLabel)}</span><span class="mono">${nf(r.lossPct, 2)} %</span></div>
    <div class="r"><span>${t('Effective at the plug')}</span><span class="mono">${nf(r.chargingEf)} g/kWh</span></div>
    <div class="r"><span>${t('Summer maximum (IMD)')}</span><span class="mono">${nf(st.summer_max_temp_c, 1)} °C</span></div></div>
  <div class="field-label" style="margin-bottom:0"><span class="eyebrow">${t('GENERATION MIX')}</span></div>
  <div class="mixbar" role="img" aria-label="Generation mix: ${nf(conv, 1)}% CEA station, ${nf(re, 1)}% renewable"><i style="width:${conv}%;background:#4A2212"></i><i style="width:${re}%;background:${TEAL}"></i></div>
  <div class="mixkey"><span>${nf(conv, 1)}% CEA station generation</span><span>${nf(re, 1)}% renewable</span></div>`;
}
function paramsHTML(inp) {
  const r = calc(inp), st = r.st;
  return `<h2 style="font-size:19px;font-weight:600">${t('Operating parameters')}</h2>
  <div class="field-label"><span class="eyebrow">${t('VEHICLE SEGMENT')}</span></div>
  ${seg(SEG_ORDER.map(k => [k, SEG_LABEL[k]]), 'data-act="vehicle" data-v', inp.vehicle_type, 'block')}
  <div class="field-label"><span class="eyebrow">${t('AMBIENT SUMMER TEMPERATURE')}</span><span class="mono" id="tempVal">${nf(r.T, 1)} °C</span></div>
  <input type="range" min="15" max="48" step="0.5" value="${r.T}" data-bind="temp_c" data-type="num" aria-label="Ambient summer temperature">
  <div class="rangeends"><span>15 cool</span><span id="tempNote">${inp.temp_c == null ? 'IMD normal' : `<button class="linkbtn" data-act="reset-temp">reset to ${nf(st.summer_max_temp_c, 1)} °C</button>`}</span><span>48 heatwave</span></div>
  <div class="field-label"><span class="eyebrow">${t('URBAN CONGESTION INDEX')}</span><span class="mono" id="congVal">${nf(inp.congestion, 2)}×</span></div>
  <input type="range" min="1" max="1.45" step="0.01" value="${inp.congestion}" data-bind="congestion" data-type="num" aria-label="Urban congestion index">
  <div class="rangeends"><span>1.00 highway</span><span>1.45 tier-1 jam</span></div>
  <label class="check"><input type="checkbox" data-bind="second_life" data-type="bool" ${inp.second_life ? 'checked' : ''}><div><b>${t('Second-life BESS cascade')}</b><span>Stationary reuse after vehicle life (ISO 14044) · × ${CREDIT.second_life}</span></div></label>
  <label class="check"><input type="checkbox" data-bind="recycling" data-type="bool" ${inp.recycling ? 'checked' : ''}><div><b>${t('End-of-life recycling credit')}</b><span>Material recovery credit · × ${CREDIT.recycling}</span></div></label>
  <button class="btn primary" style="width:100%;margin-top:18px;padding:13px" data-act="run">${t('Run assessment')}</button>`;
}
VIEWS.grid = {
  render() {
    const a = cur(), scale = gridScaleOf(a);
    return `${head('02', 'Where will this vehicle charge?', 'Pick a state on the map. Grid intensity, distribution loss and summer temperature flow into the assessment.')}
    <div class="grid-ws">
      <section class="card" id="mapcard">
        <div class="card-head"><div><h2>${t('Grid carbon intensity')}</h2><div class="sub">g CO₂ per kWh, by state and union territory</div></div>
          ${seg([['boundary', 'Boundary map'], ['tile', 'Tile grid']], 'data-act="mapmode" data-v', S.mapMode)}</div>
        <div class="yearbar"><span class="eyebrow">${t('GRID YEAR')}</span>
          <input type="range" min="${YEAR0}" max="2035" step="1" value="${a.grid_year}" data-bind="grid_year" data-type="num" aria-label="Grid projection year"><span class="yr" id="yearVal">${a.grid_year}</span></div>
        <p class="yearnote" id="yearNote"></p>
        <div class="mapwrap" id="mapHost"></div>
        ${legendHTML()}
        <p class="footnote" style="margin-top:14px">Colour = effective grid intensity of the state’s supply (CEA FY 2025-26${a.grid_year > YEAR0 ? `, projected to ${a.grid_year}` : ''}). Boundaries are indicative state/UT outlines generated from 2011 Census district polygons; they are not an authority on administrative or international borders. Small UTs carry markers so they stay clickable.</p>
      </section>
      <aside class="stack"><section class="card inspector" id="inspHost"></section><section class="card" id="paramHost"></section></aside>
    </div>`;
  },
  mount() { this.live(true); $('#paramHost').innerHTML = paramsHTML(cur()); },
  live(first) {
    const a = cur(), scale = gridScaleOf(a);
    $('#mapHost').innerHTML = S.mapMode === 'boundary' ? boundaryMapSVG(a.state, scale) : tileGridHTML(a.state, scale);
    $('#inspHost').innerHTML = inspectorHTML(a);
    const y = $('#yearVal'); if (y) y.textContent = a.grid_year;
    const n = $('#yearNote'); if (n) n.innerHTML = a.grid_year === YEAR0 ? 'Showing verified FY 2025-26 data. Move the slider to apply a decarbonisation pathway.' : `Pathway assumption: grid intensity falls ${nf(a.decarb_rate, 1)} % per year from FY 2025-26 (scenario assumption, editable in Policy Lab — not CEA data).`;
    const r = calc(a), tv = $('#tempVal'); if (tv) tv.textContent = nf(r.T, 1) + ' °C';
    const cv = $('#congVal'); if (cv) cv.textContent = nf(a.congestion, 2) + '×';
    const tn = $('#tempNote'); if (tn) tn.innerHTML = a.temp_c == null ? 'IMD normal' : `<button class="linkbtn" data-act="reset-temp">reset to ${nf(r.st.summer_max_temp_c, 1)} °C</button>`;
  },
};

/* ---------- 03 Inventory ---------- */
VIEWS.inventory = {
  render() {
    const a = cur();
    return `${head('03', 'Inventory: battery and circularity', 'Pack size, chemistry, manufacturing burden and the credits that offset it.')}
    <div class="grid-2">
      <section class="card"><h2>Battery pack</h2>
        <div class="field-label"><span class="eyebrow">${t('Battery capacity')}</span><span><input class="num-input" type="number" min="1" max="200" step="0.5" value="${a.battery_kwh}" data-bind="battery_kwh" data-type="num" aria-label="Battery capacity in kWh"> <span class="mono">kWh</span></span></div>
        <input type="range" min="1" max="200" step="0.5" value="${a.battery_kwh}" data-bind="battery_kwh" data-type="num" aria-label="Battery capacity slider"><div class="rangeends"><span>1</span><span>200 kWh</span></div>
        <div class="field-label"><span class="eyebrow">${t('Chemistry')}</span></div>
        ${seg([['LFP', `LFP · ${BAT_EF.LFP} kg/kWh`], ['NMC', `NMC · ${BAT_EF.NMC} kg/kWh`]], 'data-act="chem" data-v', a.chemistry, 'block')}
        <div class="field-label"><span class="eyebrow">${t('Lifetime distance')}</span><span><input class="num-input" type="number" min="1000" max="1000000" step="1000" placeholder="${SPECS[a.vehicle_type].km}" value="${a.lifetime_km ?? ''}" data-bind="lifetime_km" data-type="numOrNull" aria-label="Lifetime distance in km"> <span class="mono">km</span></span></div>
        <div class="sub" style="font-size:12.5px;color:var(--muted)">Blank = segment default (${nf(SPECS[a.vehicle_type].km)} km for ${esc(t(SEG_LABEL[a.vehicle_type]))}).</div>
        <label class="check"><input type="checkbox" data-bind="second_life" data-type="bool" ${a.second_life ? 'checked' : ''}><div><b>${t('Second-life BESS cascade')}</b><span>Burden × ${CREDIT.second_life} when the pack is reused in stationary storage.</span></div></label>
        <label class="check"><input type="checkbox" data-bind="recycling" data-type="bool" ${a.recycling ? 'checked' : ''}><div><b>${t('End-of-life recycling credit')}</b><span>Burden × ${CREDIT.recycling} for material recovery.</span></div></label>
      </section>
      <section class="card" id="invOut"></section>
    </div>`;
  },
  mount() { this.live(); },
  live() {
    const a = cur(), r = calc(a), raw = r.batRaw, sl = a.second_life ? raw * CREDIT.second_life : raw, fin = r.batNet;
    const row = (n, v, c) => `<div class="bars-title"><b>${n}</b><span class="mono">${nf(v)} kg CO₂e</span></div><div class="stackbar"><div class="seg-b" style="width:${(v / raw * 100).toFixed(2)}%;background:${c}"></div></div>`;
    const cmp = ['LFP', 'NMC'].map(ch => { const q = calc(a, { chemistry: ch }); return `<tr><td>${ch}</td><td class="n">${nf(q.batRaw)}</td><td class="n">${nf(q.batNet)}</td><td class="n">${pc(q.parity)}</td><td class="n ${q.savings >= 0 ? 'pos' : 'neg'}">${sgn(q.savings)}</td></tr>`; }).join('');
    $('#invOut').innerHTML = `<h2>Manufacturing burden</h2><div class="sub">${nf(a.battery_kwh, 1)} kWh ${a.chemistry} pack</div>
      ${row('Manufacturing (gross)', raw, INK)}${a.second_life ? row('After second-life credit', sl, '#34506f') : ''}${row(a.recycling || a.second_life ? 'Net of credits' : 'Net (no credits applied)', fin, TEAL)}
      <div class="kv"><div><span class="eyebrow">Credit</span><span class="mono ${r.creditKg < 0 ? 'pos' : ''}">${sgn(r.creditKg)} kg</span></div><div><span class="eyebrow">Parity horizon</span><span class="mono">${pc(r.parity)}${r.parity != null ? ' km' : ''}</span></div></div>
      <h2 style="margin-top:22px;font-size:16px">LFP vs NMC at ${nf(a.battery_kwh, 1)} kWh · ${esc(a.state)}</h2>
      <div class="tablewrap" style="margin-top:10px"><table class="data"><thead><tr><th>Chem.</th><th class="n">Gross kg</th><th class="n">Net kg</th><th class="n">Parity km</th><th class="n">Net saving kg</th></tr></thead><tbody>${cmp}</tbody></table></div>`;
  },
};

/* ---------- 04 Results ---------- */
VIEWS.results = {
  render() {
    const a = cur(), r = calc(a), sn = sensitivity(a), sg = r.savings;
    const cl = a.second_life && a.recycling ? 'second-life and recycling credit' : a.second_life ? 'second-life credit' : a.recycling ? 'recycling credit' : null;
    const seg1 = SEG_LABEL[a.vehicle_type].replace('4W ', '').toLowerCase();
    let hero, p1, p2;
    if (r.parity != null) {
      hero = `<div class="big">${nf(round10(r.parity))}<small>km</small></div>`;
      p1 = `${cl ? `With ${cl}, an` : 'An'} EV in ${esc(a.state)} overtakes a petrol or diesel ${esc(seg1 === 'sedan' || seg1 === 'suv' ? seg1 : SEG_LABEL[a.vehicle_type].toLowerCase())} after ${nf(round10(r.parity))} km.`;
    } else {
      hero = `<div class="big no">${t('Not reached')}</div>`;
      p1 = `Within ${nf(r.km)} km, an EV in ${esc(a.state)} does not overtake a petrol or diesel ${esc(SEG_LABEL[a.vehicle_type].toLowerCase())}${cl ? ` even with ${cl}` : ''}.`;
    }
    if (cl) {
      p2 = r.parityNo != null ? `Without the credit it reaches parity at ${nf(round10(r.parityNo))} km.` : `Without the credit it does not reach parity within ${nf(r.km)} km${r.evGkm >= r.iceGkm ? ', because the grid here emits more per km than the ICE baseline' : ''}.`;
    } else p2 = r.parity == null && r.evGkm >= r.iceGkm ? 'The grid here emits more CO₂ per km than the ICE baseline, so the battery burden is never recovered.' : 'No circularity credit is applied; enable second-life or recycling in Inventory to see its effect.';
    const pills = [a.state, a.discom_code, t(SEG_LABEL[a.vehicle_type]), nf(r.T, 1) + ' °C', 'Congestion ' + nf(a.congestion, 2) + '×', creditText(a), a.loss_mode === 'physical' ? 'Physical loss' : 'AT&C loss', a.grid_year > YEAR0 ? 'Grid ' + a.grid_year : null].filter(Boolean);
    return `${head('04', 'Carbon parity and lifecycle audit')}
    <div class="pills">${pills.map(x => `<span class="pill">${esc(x)}</span>`).join('')}</div>
    <div class="grid-res">
      <section class="card parity-hero"><div class="eyebrow">${t('CARBON PARITY HORIZON')}</div>${hero}<p>${p1}</p><p class="sec">${p2}</p><div class="pills" style="margin:18px 0 0">${sourcePills(a)}</div></section>
      <section class="card kpis">
        <div><div class="eyebrow">${t('NET SAVING AT LIFETIME KM').replace('LIFETIME KM', nf(r.km) + ' KM')}</div><div class="kpi-v ${sg >= 0 ? 'pos' : 'neg'}">${sgn(sg)}<small>kg CO₂e vs ICE</small></div></div>
        <div><div class="eyebrow">${t('USE-PHASE INTENSITY')}</div><div class="kpi-v">${nf(r.evGkm, 1)}<small>g/km EV · ${nf(r.iceGkm, 1)} g/km ICE</small></div></div>
        <div><div class="eyebrow">${t('THERMAL AND TRAFFIC PENALTY')}</div><div class="kpi-v">${sgn(r.penaltyPct, 1)}%<small>thermal ${nf(r.thermalPct, 1)} · traffic ${nf(r.trafficPct, 1)}</small></div></div>
        <div><div class="eyebrow">${t('CIRCULARITY BATTERY CREDIT')}</div><div class="kpi-v ${r.creditKg < 0 ? 'pos' : ''}">${sgn(r.creditKg)}<small>kg · battery ${nf(r.batRaw)} → ${nf(r.batNet)}</small></div></div>
      </section></div>
    <section class="card" style="margin-bottom:22px"><div class="card-head"><div><h2>${t('Cumulative lifecycle emissions')}</h2><div class="sub">${S.chartMode === 'vehicle' ? 'kg CO₂e per vehicle' : 'g CO₂e per km, cumulative average'} · shaded bands show an illustrative P10–P90 range</div></div>
      ${seg([['vehicle', 'Per vehicle'], ['km', 'Per km']], 'data-act="chartmode" data-v', S.chartMode)}</div>${lineChartHTML(r, S.chartMode)}</section>
    <div class="grid-2">
      <section class="card"><h2>${t('Where the emissions come from')}</h2><div class="sub">kg CO₂e at ${nf(r.km)} km, by lifecycle stage</div>${stageBarsHTML(r)}<p class="footnote">Vehicle glider manufacturing and fuel well-to-tank are outside the engine boundary and are not shown.</p></section>
      <section class="card"><h2>${t('What moves the answer most')}</h2><div class="sub">Change in net saving at ${nf(r.km)} km, from a baseline of ${sgn(sn.base)} kg</div>${tornadoHTML(sn)}<p class="footnote">One-at-a-time variation; every other input held at its current value.</p></section></div>
    <p class="footnote"><span id="verifyHost">${verifyChip({ state: 'pending' })}</span> · Figures: CEA FY 2025-26 grid, PFC FY 2024-25 losses, IMD summer maxima, ICCT battery benchmarks.</p>`;
  },
  mount() { attachLineHover(); verifyAgainstApi(cur()).then(v => { const h = $('#verifyHost'); if (h && S.view === 'results') h.innerHTML = verifyChip(v); }); },
  live() { },
};

/* ---------- 05 Scenarios ---------- */
const MATRIX = [
  { l: 'Grid intensity', s: (r0, a0) => `${a0.grid_year > YEAR0 ? 'projected ' + a0.grid_year : 'CEA FY 2025-26'}, g CO₂/kWh`, v: r => nf(r.gridEf), d: (r, r0) => sgn(r.gridEf - r0.gridEf) + ' vs A' },
  { l: 'Effective at the plug', s: () => 'including distribution loss, g/kWh', v: r => nf(r.chargingEf), d: (r, r0) => sgn(r.chargingEf - r0.chargingEf) + ' vs A' },
  { l: 'EV use-phase intensity', s: r0 => `g/km, ICE baseline is ${nf(r0.iceGkm, 1)}`, v: r => nf(r.evGkm, 1), d: (r, r0) => sgn(r.evGkm - r0.evGkm, 1) + ' vs A' },
  { l: 'Thermal and traffic penalty', s: () => '', v: r => sgn(r.penaltyPct, 1) + '%' },
  { l: 'Battery credit', s: () => 'kg CO₂e, second-life and recycling', v: r => sgn(r.creditKg) },
  { l: 'EV lifecycle emissions', s: r0 => `kg CO₂e at ${nf(r0.km)} km, with credit`, v: r => nf(r.evTotal), d: (r, r0) => sgn(r.evTotal - r0.evTotal) + ' vs A' },
  { l: 'Net saving vs ICE', s: r0 => `ICE lifecycle is ${nf(r0.iceKg)} kg`, v: r => sgn(r.savings), cls: r => r.savings >= 0 ? 'pos' : 'neg', d: (r, r0) => sgn(r.savings - r0.savings) + ' vs A' },
  { l: 'Parity horizon, with credit', s: () => 'km', v: r => pc(r.parity), bold: 1, d: (r, r0) => (r.parity != null && r0.parity != null) ? (r.parity === r0.parity ? '' : nf(round10(Math.abs(r0.parity - r.parity))) + (r.parity < r0.parity ? ' sooner' : ' later')) : (r.parity != null && r0.parity == null ? 'reaches parity' : '') },
  { l: 'Parity horizon, no credit', s: () => 'km', v: r => pc(r.parityNo) },
];
VIEWS.scenarios = {
  render() {
    const R = S.scen.map(s => calc(s)), R0 = R[0], A0 = S.scen[0], n = S.scen.length;
    const same = new Set(S.scen.map(s => s.vehicle_type)).size === 1;
    const title = n === 1 ? 'Same car, one grid' : `Same car, ${WORDS.en[n]} grids`;
    const th = S.scen.map((s, i) => {
      const st = stateByName(s.state), tag = scnTag(s);
      return `<th class="${i ? '' : 'base'}"><div class="colhead"><div class="nm"><span>${LETTERS[i]} · ${esc(s.state)}</span>${i === 0 ? `<span class="baseline-pill">${t('Baseline')}</span>` : `<button class="x" data-act="rmScn" data-i="${i}" aria-label="Remove scenario ${LETTERS[i]}">×</button>`}</div>
        <select data-bind="state" data-scn="${i}" aria-label="State for scenario ${LETTERS[i]}">${DATA.states.map(x => `<option${x.state === s.state ? ' selected' : ''}>${esc(x.state)}</option>`).join('')}</select>
        ${st.discoms.length ? `<select data-bind="discom_code" data-type="strOrNull" data-scn="${i}" aria-label="DISCOM for scenario ${LETTERS[i]}"><option value="">${t('State average')}</option>${st.discoms.map(d => `<option value="${esc(d.code)}"${d.code === s.discom_code ? ' selected' : ''}>${esc(d.code)}</option>`).join('')}</select>` : ''}
        ${tag ? `<span class="pill" style="font-size:11.5px">${esc(tag)}</span>` : ''}</div></th>`;
    }).join('');
    const body = MATRIX.map(m => `<tr><td><b>${t(m.l)}</b><span>${m.s(R0, A0)}</span></td>${R.map((r, i) => `<td class="${i ? '' : 'base'}"><span class="v ${m.bold ? 'bold' : ''} ${m.cls ? m.cls(r) : ''}">${m.v(r)}</span>${i && m.d ? `<span class="d">${m.d(r, R0)}</span>` : ''}</td>`).join('')}</tr>`).join('');
    return `${head('05', title, 'Scenario A is pinned as the baseline. Every other column shows its difference from A.')}
    ${same ? '' : '<p class="footnote" style="margin:-8px 0 16px">Scenarios use different vehicle segments, so ICE baselines differ between columns.</p>'}
    <table class="matrix"><thead><tr><th>${t('METRIC')}</th>${th}</tr></thead><tbody>${body}</tbody></table>
    <section class="card" style="margin-top:26px"><h2>${t('Parity horizon at a glance')}</h2><div class="sub">Distance at which the EV overtakes petrol or diesel, scale 0 to ${nf(Math.max(...R.map(r => r.km)))} km</div>
      <div style="margin-top:14px">${parityBarsHTML(R.map((r, i) => ({ name: `${LETTERS[i]} · ${S.scen[i].state}${S.scen[i].discom_code ? ' · ' + S.scen[i].discom_code : ''}`, r })))}</div></section>
    <p class="footnote"><span id="verifyHost">${verifyChip({ state: 'pending' })}</span> · Add up to ${MAX_SCENARIOS} scenarios. Compare states, or DISCOMs within a state (for example PaVVNL vs PuVVNL).</p>`;
  },
  mount() { Promise.all(S.scen.map(verifyAgainstApi)).then(vs => { const h = $('#verifyHost'); if (!h || S.view !== 'scenarios') return; const bad = vs.find(v => v.state === 'mismatch'), off = vs.find(v => v.state === 'offline'); h.innerHTML = verifyChip(bad || off || { state: 'ok', dEv: Math.max(...vs.map(v => v.dEv || 0)) }); }); },
  live() { },
};

/* ---------- 06 Policy Lab ---------- */
const policyCase = (a, P, y) => ({ ...a, decarb_rate: P.rate, grid_year: y ?? P.year, loss_reduction_pct: P.lossRed, second_life: a.second_life || P.sl, recycling: a.recycling || P.rec });
VIEWS.policy = {
  render() {
    const a = cur(), P = S.policy;
    const lever = (label, id, min, max, step, val, unit, note) => `<div class="lever"><div class="field-label" style="margin-top:12px"><span class="eyebrow">${label}</span><span class="mono" id="${id}Val"></span></div><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-bind="policy.${id}" data-type="num" aria-label="${label}"><div class="rangeends"><span>${min}${unit}</span><span>${max}${unit}</span></div><div class="sub" style="font-size:12.5px;color:var(--muted);margin-top:4px">${note}</div></div>`;
    return `${head('06', 'Policy Lab', 'Move the levers a ministry or regulator can influence and see what they do to the active scenario.')}
    <div class="grid-2"><section class="card"><h2>Levers</h2><div class="sub">Applied to scenario ${LETTERS[S.active]} · ${esc(a.state)}</div>
      ${lever('Grid decarbonisation rate', 'rate', 0, 8, 0.25, P.rate, ' %/yr', 'Annual fall in the state grid intensity from FY 2025-26. A scenario assumption, not CEA data.')}
      ${lever('Target year', 'year', 2025, 2035, 1, P.year, '', 'Year at which the pathway is evaluated.')}
      ${lever('DISCOM loss reduction', 'lossRed', 0, 60, 1, P.lossRed, ' %', 'Share of today’s distribution loss eliminated (e.g. 20 % turns 13.7 % loss into 11.0 %).')}
      <label class="check"><input type="checkbox" data-bind="policy.sl" data-type="bool" ${P.sl ? 'checked' : ''}><div><b>Second-life mandate</b><span>Force the second-life BESS credit on for every pack.</span></div></label>
      <label class="check"><input type="checkbox" data-bind="policy.rec" data-type="bool" ${P.rec ? 'checked' : ''}><div><b>Recycling mandate</b><span>Force the end-of-life recycling credit on.</span></div></label>
      <button class="btn primary" style="margin-top:18px" data-act="pin-policy" ${S.scen.length >= MAX_SCENARIOS ? 'disabled' : ''}>Pin policy case as scenario</button></section>
    <section class="card" id="polOut"></section></div>`;
  },
  mount() { this.live(); },
  live() {
    const a = cur(), P = S.policy, b = calc(a), c = calc(policyCase(a, P));
    const set = (id, txt) => { const e = $('#' + id + 'Val'); if (e) e.textContent = txt; };
    set('rate', nf(P.rate, 2) + ' %/yr'); set('year', P.year); set('lossRed', P.lossRed + ' %');
    const years = []; for (let y = YEAR0; y <= 2035; y++) years.push(y);
    const pol = years.map(y => calc(policyCase(a, P, y)).savings), base = years.map(() => b.savings);
    const col = (r, n) => `<div><div class="eyebrow">${n}</div><div class="mono ${r.savings >= 0 ? 'pos' : 'neg'}" style="margin-top:6px">${sgn(r.savings)} kg</div><dl>
      <dt>Grid at source</dt><dd>${nf(r.gridEf)} g/kWh</dd><dt>At the plug</dt><dd>${nf(r.chargingEf)} g/kWh</dd><dt>Distribution loss</dt><dd>${nf(r.lossPct, 2)} %</dd><dt>EV lifecycle</dt><dd>${nf(r.evTotal)} kg</dd><dt>Parity horizon</dt><dd>${pc(r.parity)}${r.parity != null ? ' km' : ''}</dd></dl></div>`;
    $('#polOut').innerHTML = `<h2>Effect on ${esc(a.state)}</h2><div class="sub">Net saving vs ICE at ${nf(b.km)} km</div>
      <div class="cmp">${col(b, 'AS CONFIGURED')}${col(c, `POLICY CASE · ${P.year}`)}</div>
      <p style="margin:16px 0 0"><b>${sgn(c.savings - b.savings)} kg</b> change in net saving${(b.parity != null && c.parity != null) ? `; parity ${nf(round10(Math.abs(b.parity - c.parity)))} km ${c.parity <= b.parity ? 'sooner' : 'later'}` : (b.parity == null && c.parity != null ? '; parity becomes reachable' : '')}.</p>
      <h2 style="font-size:16px;margin-top:22px">Net saving by target year</h2>
      <div class="legend-row" style="margin:8px 0 0"><span><i class="sw" style="background:${TEAL}"></i>Policy case</span><span><i class="sw dash"></i>As configured</span></div>
      ${miniLine(years, [{ c: SLATE, ys: base, dash: 1, w: 2 }, { c: TEAL, ys: pol }], { xlabel: 'Target year', label: 'Net saving by target year' })}`;
  },
};

/* ---------- 07 Data & Methods ---------- */
const COLS = [['state', 'State / UT', 0], ['basis', 'Grid basis', 0], ['ef', 'Grid g/kWh', 1], ['phys', 'Physical loss %', 1], ['atc', 'AT&C loss %', 1], ['pef', 'At plug (phys.)', 1], ['aef', 'At plug (AT&C)', 1], ['temp', 'IMD max °C', 1], ['dis', 'DISCOMs', 1]];
function dataRows() {
  const q = S.dataFilter.trim().toLowerCase(), { col, dir } = S.dataSort;
  const get = { state: s => s.state, basis: s => s.grid_basis, ef: s => s.effective_grid_ef_g_kwh, phys: s => s.default_physical_loss_pct, atc: s => s.default_atc_loss_pct, pef: s => s.physical_adjusted_ef_g_kwh, aef: s => s.atc_adjusted_ef_g_kwh, temp: s => s.summer_max_temp_c, dis: s => s.discoms.length }[col];
  return DATA.states.filter(s => !q || (s.state + ' ' + s.grid_basis + ' ' + s.discoms.map(d => d.code + ' ' + d.name).join(' ')).toLowerCase().includes(q))
    .sort((x, y) => { const a = get(x), b = get(y); return (typeof a === 'string' ? a.localeCompare(b) : a - b) * dir; });
}
function dataTableHTML() {
  const rows = dataRows(), q = S.dataFilter.trim().toLowerCase();
  const dis = DATA.states.flatMap(s => s.discoms.map(d => ({ s: s.state, ...d }))).filter(d => !q || (d.s + d.code + d.name).toLowerCase().includes(q));
  return `<div class="tablewrap"><table class="data"><thead><tr>${COLS.map(c => `<th class="${c[2] ? 'n' : ''}" data-act="sort" data-col="${c[0]}">${c[1]}${S.dataSort.col === c[0] ? (S.dataSort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(s => `<tr><td>${esc(s.state)}</td><td>${esc(s.grid_basis)}</td><td class="n">${nf(s.effective_grid_ef_g_kwh, 1)}</td><td class="n">${nf(s.default_physical_loss_pct, 2)}</td><td class="n">${nf(s.default_atc_loss_pct, 2)}</td><td class="n">${nf(s.physical_adjusted_ef_g_kwh, 1)}</td><td class="n">${nf(s.atc_adjusted_ef_g_kwh, 1)}</td><td class="n">${nf(s.summer_max_temp_c, 1)}</td><td class="n">${s.discoms.length || '—'}</td></tr>`).join('') || '<tr><td colspan="9">No matching region.</td></tr>'}</tbody></table></div>
  <h3 style="margin:26px 0 10px;font-size:16px">DISCOMs (${dis.length})</h3><div class="tablewrap"><table class="data"><thead><tr><th>State</th><th>Code</th><th>Name</th><th class="n">Billing eff. %</th><th class="n">Collection eff. %</th><th class="n">Physical loss %</th><th class="n">AT&C loss %</th><th class="n">At plug (phys.)</th></tr></thead><tbody>
    ${dis.map(d => `<tr><td>${esc(d.s)}</td><td class="mono">${esc(d.code)}</td><td>${esc(d.name)}</td><td class="n">${nf(d.billing_eff_pct, 2)}</td><td class="n">${nf(d.collection_eff_pct, 2)}</td><td class="n">${nf(d.physical_energy_loss_pct, 2)}</td><td class="n">${nf(d.atc_loss_pct, 2)}</td><td class="n">${nf(d.physical_adjusted_ef_g_kwh, 1)}</td></tr>`).join('') || '<tr><td colspan="8">No matching DISCOM.</td></tr>'}</tbody></table></div>`;
}
VIEWS.data = {
  render() {
    return `${head('07', 'Data and methods', 'Every number traces to a source table below. Nothing on screen is a placeholder.')}
    <div class="stack">
    <section class="card prose"><h2>Sources and vintages</h2>
      <ul><li><b>Grid carbon intensity</b> — ${esc(DATA.grid_vintage || 'CEA Baseline Database & Annual Report, FY 2025-26')}. States marked <i>CEA Station + RE Generation Direct</i> are computed from local generation; hydro-dominant and import-dependent regions use a labelled regional or national blend (<code>grid_basis</code>).</li>
      <li><b>Distribution losses</b> — ${esc(DATA.utility_vintage || 'PFC Performance Report, FY 2024-25')}.</li>
      <li><b>Summer maximum temperature</b> — IMD state-level summer normals (as stored in the master data).</li>
      <li><b>Battery manufacturing</b> — ICCT-based benchmarks: LFP ${BAT_EF.LFP}, NMC ${BAT_EF.NMC} kg CO₂e/kWh. Circularity credits follow ISO 14044 cascade logic (× ${CREDIT.second_life}, × ${CREDIT.recycling}).</li>
      <li><b>National reference</b> — ${nf(DATA.national_grid_ef_g_kwh)} g CO₂/kWh grid, ${nf(DATA.national_physical_loss_pct, 2)} % physical loss, ${nf(DATA.national_atc_loss_pct, 2)} % AT&C loss.</li></ul></section>
    <section class="card prose"><h2>Physical loss versus AT&C loss</h2>
      <p><b>Physical energy loss</b> is <code>100 − billing efficiency</code>: energy that is generated but never reaches a meter. Every kWh lost still emitted CO₂, so this is the correct basis for emissions at the plug and is the default.</p>
      <p><b>AT&C loss</b> adds the collection shortfall (unpaid bills). That is a financial loss, not extra physical energy, so it can overstate emissions; it is kept as a reference mode (<code>loss_mode: "atc"</code>). Telangana illustrates the gap: ${nf(stateByName('Telangana').default_physical_loss_pct, 2)} % physical against ${nf(stateByName('Telangana').default_atc_loss_pct, 2)} % AT&C.</p></section>
    <section class="card prose"><h2>Calculation</h2>
      <div class="formula">charging_ef  = grid_ef × grid_scale / (1 − loss% × (1 − loss_reduction))
ev_wh_km     = base_wh_km × (1 + 0.0045 × (T − 25) if T > 25) × congestion
ev_use_kg    = ev_wh_km / 1000 × charging_ef × km / 1000
battery_kg   = kWh × EF_chemistry × 0.78 (second life) × 0.88 (recycling)
ice_kg       = ice_g_km × km / 1000
net_saving   = ice_kg − ev_use_kg − battery_kg
parity_km    = battery_kg × 1000 / (ice_g_km − ev_g_km)     (if reached within lifetime)</div>
      <h3>Assumptions that are mine, not source data</h3>
      <ul><li><b>Grid pathway</b> (Grid Year slider, Policy Lab): <code>grid_scale = (1 − rate)^(year − 2025)</code>, default 3 %/yr, user-editable.</li>
      <li><b>Congestion index</b> multiplies EV Wh/km only; the ICE baseline is held at its segment value (conservative for the EV).</li>
      <li><b>P10–P90 bands</b> come from a seeded Monte-Carlo (600 draws) with 1σ spreads: grid 8 %, EV consumption 5 %, battery 10 %, ICE 4 %. They are illustrative.</li>
      <li><b>Sensitivity ranges</b> (±20 % grid, ±10 % ICE, ±25 % battery, 20–48 °C) are analyst-chosen test ranges.</li></ul></section>
    <section class="card"><div class="card-head"><div><h2>Master data</h2><div class="sub">${DATA.states.length} states and union territories · click a header to sort</div></div>
      <input class="sel-input" style="width:260px" type="search" placeholder="Filter state, basis or DISCOM" value="${esc(S.dataFilter)}" data-bind="filter" data-live="1" aria-label="Filter master data"></div><div id="dataTable">${dataTableHTML()}</div></section></div>`;
  },
  mount() { },
  live() { const e = $('#dataTable'); if (e) e.innerHTML = dataTableHTML(); },
};

/* ---------- 08 Reports ---------- */
function briefHTML(inp, name) {
  const r = calc(inp), sn = sensitivity(inp), d = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const rows = a => a.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
  return `<article class="brief"><div class="eyebrow">CHAKRA LCA · AUDIT BRIEF</div><h1>${esc(name)}</h1><div class="sub" style="color:#5F6672">Generated ${d} · ${esc(SEG_LABEL[inp.vehicle_type])} · ${esc(inp.state)}${inp.discom_code ? ' · ' + esc(inp.discom_code) : ''}</div>
    <h2>Headline</h2><p style="font-size:17px;margin:6px 0">${r.parity != null ? `The EV reaches carbon parity with a comparable ICE vehicle after <b>${nf(round10(r.parity))} km</b>${r.creditOn ? ' (with circularity credit)' : ''}.` : `The EV does <b>not</b> reach carbon parity within ${nf(r.km)} km.`} Net saving at ${nf(r.km)} km: <b>${sgn(r.savings)} kg CO₂e</b>.</p>
    <h2>Inputs</h2><table>${rows([['Region', esc(inp.state)], ['DISCOM', esc(r.discomLabel)], ['Loss basis', inp.loss_mode === 'physical' ? 'Physical energy loss' : 'AT&C loss'], ['Vehicle segment', esc(SEG_LABEL[inp.vehicle_type])], ['Battery', `${nf(inp.battery_kwh, 1)} kWh ${inp.chemistry}`], ['Circularity', creditText(inp)], ['Ambient temperature', nf(r.T, 1) + ' °C' + (inp.temp_c == null ? ' (IMD normal)' : ' (override)')], ['Congestion index', nf(inp.congestion, 2) + '×'], ['Lifetime distance', nf(r.km) + ' km'], ['Grid year', inp.grid_year > YEAR0 ? inp.grid_year + ` (−${inp.decarb_rate} %/yr pathway)` : 'FY 2025-26 data'], ['Distribution loss reduction', inp.loss_reduction_pct + ' %']])}</table>
    <h2>Results</h2><table>${rows([['Grid intensity (source)', nf(r.gridEf, 1) + ' g CO₂/kWh'], ['Distribution loss', nf(r.lossPct, 2) + ' %'], ['Effective at the plug', nf(r.chargingEf, 1) + ' g CO₂/kWh'], ['EV use-phase intensity', nf(r.evGkm, 1) + ' g/km'], ['ICE baseline', nf(r.iceGkm, 1) + ' g/km'], ['Thermal and traffic penalty', sgn(r.penaltyPct, 1) + ' %'], ['Battery manufacturing (gross)', nf(r.batRaw) + ' kg CO₂e'], ['Circularity credit', sgn(r.creditKg) + ' kg CO₂e'], ['EV lifecycle emissions', nf(r.evTotal) + ' kg CO₂e'], ['ICE lifecycle emissions', nf(r.iceKg) + ' kg CO₂e'], ['Net saving vs ICE', sgn(r.savings) + ' kg CO₂e'], ['Parity horizon, with credit', pc(r.parity) + (r.parity != null ? ' km' : '')], ['Parity horizon, no credit', pc(r.parityNo) + (r.parityNo != null ? ' km' : '')]])}</table>
    <h2>Sensitivity of net saving (kg CO₂e)</h2><table>${rows(sn.rows.map(x => [esc(x.label), `${sgn(x.neg)} / ${sgn(x.pos)}`]))}</table>
    <h2>Data vintage and method</h2><p style="font-size:13px;color:#5F6672">${esc(DATA.grid_vintage || '')}. ${esc(DATA.utility_vintage || '')}. IMD summer normals. ICCT battery benchmarks; ISO 14040/14044 structure. Boundary excludes vehicle glider manufacturing and fuel well-to-tank. Uncertainty ranges, grid pathways and the congestion multiplier are analyst assumptions.</p></article>`;
}
VIEWS.reports = {
  render() {
    const a = cur();
    return `${head('08', 'Audit brief and exports', 'A printable brief for the active scenario, plus machine-readable JSON.')}
    <div class="actions"><button class="btn primary" data-act="print">${t('Print / save as PDF')}</button><button class="btn" data-act="dl-html">${t('Download HTML brief')}</button><button class="btn" data-act="dl-json">${t('Download JSON')}</button>${S.scen.length > 1 ? '<button class="btn" data-act="dl-csv">Download comparison CSV</button>' : ''}</div>
    ${briefHTML(a, scnName(S.active))}`;
  },
  mount() { },
};

/* ---------- downloads ---------- */
function download(name, mime, text) {
  const url = URL.createObjectURL(new Blob([text], { type: mime })), el = document.createElement('a');
  el.href = url; el.download = name; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const fileSafe = s => s.replace(/[^A-Za-z0-9 ._-]/g, '').trim().replace(/\s+/g, '_');
function exportHTML() {
  const a = cur(), css = Array.from(document.styleSheets).map(s => { try { return Array.from(s.cssRules).map(r => r.cssText).join('\n'); } catch (e) { return ''; } }).join('\n');
  download(`CHAKRA_LCA_brief_${fileSafe(a.state)}.html`, 'text/html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>CHAKRA LCA brief · ${esc(a.state)}</title><style>${css}\nbody{padding:32px;background:#fff}</style></head><body>${briefHTML(a, scnName(S.active))}</body></html>`);
}
function exportJSON() {
  const out = S.scen.map((s, i) => { const r = calc(s); return { scenario: LETTERS[i], inputs: s, results: { grid_ef_g_kwh: r.gridEf, loss_pct: r.lossPct, charging_ef_g_kwh: r.chargingEf, ev_g_km: r.evGkm, ice_g_km: r.iceGkm, battery_gross_kg: r.batRaw, battery_net_kg: r.batNet, ev_total_kg: r.evTotal, ice_total_kg: r.iceKg, savings_kg: r.savings, parity_km_with_credit: r.parity, parity_km_no_credit: r.parityNo, lifetime_km: r.km }, sensitivity_kg: sensitivity(s).rows.map(x => ({ lever: x.label, lower: x.neg, higher: x.pos })) }; });
  download('CHAKRA_LCA_results.json', 'application/json', JSON.stringify({ project: 'CHAKRA LCA', generated: new Date().toISOString(), grid_vintage: DATA.grid_vintage, utility_vintage: DATA.utility_vintage, engine: S.api.live ? 'FastAPI backend + client mirror' : 'client engine', active: LETTERS[S.active], scenarios: out }, null, 2));
}
function exportCSV() {
  const R = S.scen.map(s => calc(s));
  const lines = [['Metric', ...S.scen.map((s, i) => `${LETTERS[i]} ${s.state}${s.discom_code ? ' ' + s.discom_code : ''}`)]];
  const raw = [['Grid intensity g/kWh', r => r.gridEf.toFixed(2)], ['Effective at the plug g/kWh', r => r.chargingEf.toFixed(2)], ['EV use-phase g/km', r => r.evGkm.toFixed(2)], ['ICE baseline g/km', r => r.iceGkm.toFixed(2)], ['Thermal and traffic penalty %', r => r.penaltyPct.toFixed(2)], ['Battery credit kg', r => r.creditKg.toFixed(1)], ['EV lifecycle kg', r => r.evTotal.toFixed(1)], ['ICE lifecycle kg', r => r.iceKg.toFixed(1)], ['Net saving kg', r => r.savings.toFixed(1)], ['Parity km with credit', r => r.parity == null ? 'Not reached' : round10(r.parity)], ['Parity km no credit', r => r.parityNo == null ? 'Not reached' : round10(r.parityNo)]];
  raw.forEach(([n, f]) => lines.push([n, ...R.map(f)]));
  download('CHAKRA_LCA_comparison.csv', 'text/csv', lines.map(l => l.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'));
}

/* ---------------------------------------------------------------------
   7. SHELL, EVENTS, ROUTER, BOOT
   --------------------------------------------------------------------- */
function renderRail() {
  $('#rail').innerHTML = `<div class="brand"><h1>CHAKRA-LCA</h1><p>${t('India-localized EV lifecycle and carbon-parity simulator')}</p><small>MHI · Government of India</small></div>
  <nav class="nav" aria-label="Workspaces">${ROUTES.map((k, i) => `<a href="#/${k}" ${S.view === k ? 'aria-current="page"' : ''}><i>0${i + 1}</i>${esc(t(ROUTE_LABEL[k]))}</a>`).join('')}</nav>
  <div class="vintage"><div class="eyebrow">${t('DATA VINTAGE')}</div><ul><li>CEA FY 2025-26</li><li>PFC FY 2024-25</li><li>IMD summer normals</li><li>ICCT segment baseline</li></ul>
    <div class="status"><span class="dot ${S.api.live ? '' : 'off'}"></span>${S.api.live ? t('Engine live') : t('Offline engine')} · ${DATA.states.length} ${t('regions')}</div></div>`;
}
const ICON_UNDO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>';
const ICON_REDO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg>';
function renderTopbar() {
  const langBtn = `<div class="seg lang" role="group" aria-label="Language"><button data-act="lang" data-v="en" aria-pressed="${S.lang === 'en'}">EN</button><button data-act="lang" data-v="hi" aria-pressed="${S.lang === 'hi'}">हिं</button></div>`;
  const badge = `<span class="badge" title="Saved in this browser">${t('Autosaved')}</span>`;
  let h;
  if (S.view === 'scenarios') {
    const segs = [...new Set(S.scen.map(s => t(SEG_LABEL[s.vehicle_type])))];
    h = `<div class="ctx"><span class="eyebrow">${t('COMPARING')}</span><span class="ctx-title">${S.scen.length} ${S.lang === 'hi' ? 'परिदृश्य' : 'scenarios'} · ${esc(segs.length === 1 ? segs[0] : 'mixed segments')}</span>${badge}</div>
      <button class="btn" data-act="add" ${S.scen.length >= MAX_SCENARIOS ? 'disabled' : ''}>${t('Add scenario')}</button>${langBtn}<button class="btn primary" data-act="dl-csv">${t('Export comparison')}</button>`;
  } else {
    const opts = S.scen.map((s, i) => `<option value="${i}"${i === S.active ? ' selected' : ''}>${LETTERS[i]} · ${esc(s.state)}${scnTag(s) ? ' · ' + esc(scnTag(s)) : ''} · ${esc(t(SEG_LABEL[s.vehicle_type]))}</option>`).join('');
    h = `<div class="ctx"><span class="eyebrow">${t('SCENARIO')}</span><select class="scn-select" data-bind="__active" aria-label="Active scenario">${opts}</select>${badge}</div>
      <button class="btn icon" data-act="undo" ${S.undo.length ? '' : 'disabled'} aria-label="${t('Undo')}" title="${t('Undo')}">${ICON_UNDO}</button><button class="btn icon" data-act="redo" ${S.redo.length ? '' : 'disabled'} aria-label="${t('Redo')}" title="${t('Redo')}">${ICON_REDO}</button>
      <button class="btn" data-act="dup" ${S.scen.length >= MAX_SCENARIOS ? 'disabled' : ''}>${t('Duplicate')}</button>${langBtn}<button class="btn primary" data-act="dl-html">${t(S.view === 'results' || S.view === 'reports' ? 'Export homologation brief' : 'Export brief')}</button>`;
  }
  $('#topbar').innerHTML = h;
}
function renderView() {
  const v = VIEWS[S.view]; $('#view').innerHTML = v.render(); v.mount && v.mount();
}
function renderAll() { document.documentElement.lang = S.lang === 'hi' ? 'hi' : 'en'; renderRail(); renderTopbar(); renderView(); }

function go(view) { if (location.hash !== '#/' + view) location.hash = '#/' + view; else onRoute(); }
function onRoute() {
  if (!DATA) return;   // boot() renders once the data has loaded
  const v = (location.hash.match(/^#\/(\w+)/) || [])[1];
  S.view = ROUTES.includes(v) ? v : 'grid';
  renderAll(); window.scrollTo(0, 0);
}

function onBind(el, final) {
  const k = el.dataset.bind, type = el.dataset.type || 'str';
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (type === 'num') { v = parseFloat(v); if (!isFinite(v)) return; }
  else if (type === 'numOrNull') { v = v === '' ? null : parseFloat(v); if (v != null && !isFinite(v)) return; }
  else if (type === 'strOrNull') v = v === '' ? null : v;
  if (k === '__active') { S.active = +v; commit(); renderAll(); return; }
  if (k === 'filter') { S.dataFilter = v; VIEWS.data.live(); return; }
  if (k.startsWith('policy.')) S.policy[k.slice(7)] = v;
  else {
    const i = el.dataset.scn != null ? +el.dataset.scn : S.active, sc = S.scen[i];
    if (k === 'battery_kwh') v = clamp(v, 1, 200);
    if (k === 'lifetime_km' && v != null) v = clamp(v, 1000, 1000000);
    sc[k] = v;
    if (k === 'state') { sc.discom_code = null; sc.temp_c = null; }
  }
  if (final) { commit(); renderAll(); } else if (VIEWS[S.view].live) VIEWS[S.view].live();
}
function pickState(name) {
  const a = cur(); a.state = name; a.discom_code = null; a.temp_c = null; commit(); renderAll();
}
function addScenario(from) {
  if (S.scen.length >= MAX_SCENARIOS) return;
  const base = JSON.parse(JSON.stringify(from || cur()));
  if (!from) { const others = DATA.states.map(s => s.state).filter(n => !S.scen.some(x => x.state === n)); base.state = others[0] || base.state; base.discom_code = null; base.temp_c = null; }
  S.scen.push(newScenario(base)); S.active = S.scen.length - 1; commit(); renderAll();
}

document.addEventListener('click', e => {
  const st = e.target.closest('[data-state]');
  if (st && $('#view').contains(st)) { pickState(st.dataset.state); return; }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, v = el.dataset.v, a = cur();
  switch (act) {
    case 'undo': undo(); break;
    case 'redo': redo(); break;
    case 'dup': addScenario(JSON.parse(JSON.stringify(a))); break;
    case 'add': addScenario(); break;
    case 'rmScn': S.scen.splice(+el.dataset.i, 1); S.active = clamp(S.active, 0, S.scen.length - 1); commit(); renderAll(); break;
    case 'lang': S.lang = v; persist(); renderAll(); break;
    case 'mapmode': S.mapMode = v; persist(); renderAll(); break;
    case 'vehicle': a.vehicle_type = v; commit(); renderAll(); break;
    case 'chem': a.chemistry = v; commit(); renderAll(); break;
    case 'loss': a.loss_mode = v; commit(); renderAll(); break;
    case 'chartmode': S.chartMode = v; renderView(); break;
    case 'reset-temp': a.temp_c = null; commit(); renderAll(); break;
    case 'run': go('results'); break;
    case 'sort': { const c = el.dataset.col; S.dataSort = { col: c, dir: S.dataSort.col === c ? -S.dataSort.dir : 1 }; VIEWS.data.live(); break; }
    case 'pin-policy': addScenario(policyCase(a, S.policy)); break;
    case 'print': window.print(); break;
    case 'dl-html': exportHTML(); break;
    case 'dl-json': exportJSON(); break;
    case 'dl-csv': exportCSV(); break;
  }
});
document.addEventListener('input', e => { const el = e.target.closest('[data-bind]'); if (el && (el.type === 'range' || el.dataset.live)) onBind(el, false); });
document.addEventListener('change', e => { const el = e.target.closest('[data-bind]'); if (el) onBind(el, true); });
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.rg[data-state]')) { e.preventDefault(); pickState(e.target.dataset.state); }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !e.target.matches('input[type=number],input[type=search]')) { e.preventDefault(); undo(); }
});
/* hover tooltip for the map / tile grid */
const tip = () => document.getElementById('tip');
document.addEventListener('mousemove', e => {
  const t0 = tip(), el = e.target.closest && e.target.closest('#mapHost [data-state]');
  if (!el) { t0.hidden = true; return; }
  const st = stateByName(el.dataset.state), v = +el.dataset.v;
  t0.innerHTML = `<b>${esc(st.state)}</b> <span class="mono">${CODES[st.state]}</span><br><span class="mono">${nf(v)} g CO₂/kWh</span> · ${nf(st.default_physical_loss_pct, 1)}% loss`;
  t0.hidden = false;
  const w = t0.offsetWidth, x = e.clientX + 16 + w > innerWidth ? e.clientX - w - 12 : e.clientX + 16;
  t0.style.left = x + 'px'; t0.style.top = (e.clientY + 14) + 'px';
});
window.addEventListener('hashchange', onRoute);
window.addEventListener('beforeprint', () => document.body.classList.add('printing'));

(async function boot() {
  $('#view').innerHTML = '<p class="lede">Loading CHAKRA LCA…</p>';
  const ok = await loadData();
  if (!ok) {
    $('#view').innerHTML = `<div class="error-banner"><b>Could not load master data.</b> The API at ${esc(API_BASE_URL)} is unreachable and no local copy of ChakraMasterData.json was found. Start the backend (<code>uvicorn backend.main:app</code>) or serve this folder over HTTP so the JSON fallback can load.</div>`;
    return;
  }
  restore();
  // drop scenarios that reference regions missing from the data
  S.scen = S.scen.filter(s => stateByName(s.state)); if (!S.scen.length) S.scen = [newScenario()];
  S.active = clamp(S.active, 0, S.scen.length - 1);
  S.last = snapshot();
  if (!location.hash) history.replaceState(null, '', '#/grid');
  onRoute();
})();
