import * as store from './store.js';
import { settings, saveSettings, status } from './store.js';
import { analyzeLabel, estimateWindow, testKey, suggestPairing } from './claude.js';

/* ================= constantes & utilitaires ================= */
const COLORS = { rouge: 'Rouge', blanc: 'Blanc', rose: 'Rosé', effervescent: 'Effervescent', liquoreux: 'Liquoreux', autre: 'Autre' };
const units = () => store.layout();
const unitOf = id => units().find(u => u.id === id);
const unitName = id => unitOf(id)?.name || ({ gauche: 'Cave de gauche', droite: 'Cave de droite' }[id]) || 'Emplacement supprimé';
const locLabel = (b, sep = ' · ') => b.cellar ? unitName(b.cellar) + (b.shelf ? sep + 'étagère ' + b.shelf : '') : '';
const REASONS = { offerte: 'Offerte', vendue: 'Vendue', cassee: 'Cassée / bouchonnée', autre: 'Autre' };
const YEAR = new Date().getFullYear();

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const fmtDate = d => d ? new Date(d + (d.length === 10 ? 'T12:00' : '')).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fmtMonth = d => {
  if (!d) return 'Sans date';
  const s = new Date(d + (d.length === 10 ? 'T12:00' : '')).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return s[0].toUpperCase() + s.slice(1);
};
const plural = (n, w, p = w + 's') => `${n} ${n > 1 ? p : w}`;
const stars = n => n ? '★'.repeat(n) + '<span style="opacity:.3">' + '★'.repeat(5 - n) + '</span>' : '';
const title = b => b.name || b.producer || 'Vin sans nom';
const sub = b => [b.name && b.producer && b.producer !== b.name ? b.producer : '', b.appellation || b.region, b.vintage].filter(Boolean).join(' · ');
const icon = {
  glass: '<svg viewBox="0 0 24 24" class="glass"><path d="M7 3h10l-1 7a4 4 0 0 1-8 0L7 3z"/><path d="M12 14v6"/><path d="M8 21h8"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M3 8h3l2-3h8l2 3h3v12H3z"/><circle cx="12" cy="13" r="4"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M3 21V9l9-6 9 6v12"/><path d="M7 21v-8h10v8"/><path d="M7 17h10"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  fork: '<svg viewBox="0 0 24 24"><path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8a2 2 0 0 1-2 2M9 3v6"/><path d="M17 21V3c-2 1-3 4-3 8h3"/></svg>',
  cloud: '<svg viewBox="0 0 24 24"><path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8z"/></svg>',
};

let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ================= état de l'interface ================= */
const st = {
  tab: 'cave',
  cave: { cellar: 'all', shelf: '', color: 'all', groupBy: 'shelf', q: '' },
  bues: { mode: 'bues', degust: false, q: '' },
  degust: { q: '' },
};
const exits = () => store.bottles().filter(b => b.status === 'sortie');

/* ================= cartes ================= */
function thumb(b) {
  return `<div class="thumb">${b.photo ? `<img src="${b.photo}" alt="" loading="lazy">` : `<span style="color:var(--${b.color === 'rose' ? 'rose' : b.color === 'blanc' ? 'blanc' : 'rouge'})">${icon.glass}</span>`}</div>`;
}
function locTags(b) {
  const t = [];
  if (b.cellar) t.push(`<span class="tag">${esc(unitName(b.cellar))}${b.shelf ? ' · ét. ' + esc(b.shelf) : ''}</span>`);
  if (b.position) t.push(`<span class="tag">${esc(b.position)}</span>`);
  return t.join('');
}
function apogee(b) {
  if (b.drinkUntil && b.drinkUntil < YEAR) return '<span class="tag warn">Apogée passée</span>';
  if (b.drinkFrom && b.drinkFrom > YEAR) return `<span class="tag">Dès ${b.drinkFrom}</span>`;
  if (b.drinkFrom || b.drinkUntil) return '<span class="tag gold">À boire</span>';
  return '';
}
function caveCard(g) {
  const b = g.rep;
  return `<button class="bottle" data-act="open" data-ids="${g.ids.join(',')}">
    ${thumb(b)}
    <div class="t">
      <div class="name"><span class="dot c-${b.color || 'autre'}"></span> ${esc(title(b))}</div>
      <div class="meta">${esc(sub(b))}</div>
      <div class="loc">${locTags(b)}${apogee(b)}</div>
    </div>
    <div class="qty">${g.ids.length > 1 ? '×' + g.ids.length : ''}</div>
  </button>`;
}
function logCard(b) {
  const drunk = b.status === 'degust' || b.exit?.drunk;
  const rating = b.status === 'degust' ? b.rating : b.exit?.rating;
  const date = b.status === 'degust' ? b.tastedAt : b.exit?.date;
  const tag = b.status === 'degust'
    ? `<span class="tag gold">Dégustation${b.place ? ' · ' + esc(b.place) : ''}</span>`
    : drunk ? `<span class="tag">Ma cave</span>` : `<span class="tag">${esc(REASONS[b.exit?.reason] || 'Sortie')}</span>`;
  return `<button class="bottle" data-act="open" data-ids="${b.id}">
    ${thumb(b)}
    <div class="t">
      <div class="name"><span class="dot c-${b.color || 'autre'}"></span> ${esc(title(b))}</div>
      <div class="meta">${esc(sub(b))}</div>
      <div class="loc">${tag}<span class="tag">${esc(fmtDate(date))}</span></div>
    </div>
    <div class="stars">${stars(rating)}</div>
  </button>`;
}
const empty = (ic, h, p, btn = '') => `<div class="empty">${ic}<h3>${h}</h3><p>${p}</p>${btn}</div>`;
const searchBox = (key, ph) => `<label class="search">${icon.search}<input type="search" data-q="${key}" placeholder="${ph}" value="${esc(st[key].q)}" autocomplete="off"></label>`;
function matches(b, q) {
  if (!q) return true;
  const hay = norm([b.name, b.producer, b.appellation, b.region, b.country, b.grapes, b.vintage, b.notes, b.position, b.place, b.exit?.notes].join(' '));
  return norm(q).split(/\s+/).every(w => hay.includes(w));
}
function bucketList(buckets, cardFn) {
  return buckets.map(([name, items, extra]) => `<section class="group">
    <div class="group-h"><h3>${esc(name)}</h3><span>${extra ?? plural(items.length, 'bouteille')}</span></div>
    <div class="list">${items.map(cardFn).join('')}</div></section>`).join('');
}

/* ================= vue : ma cave ================= */
function groupKey(b) { return [norm(b.producer), norm(b.name), b.vintage || '', b.color, b.cellar, b.shelf || '', norm(b.position)].join('|'); }
function aggregate(list) {
  const m = new Map();
  for (const b of list) {
    const k = groupKey(b);
    if (!m.has(k)) m.set(k, { rep: b, ids: [] });
    m.get(k).ids.push(b.id);
  }
  return [...m.values()];
}
function bucketize(groups, by) {
  const m = new Map();
  const add = (k, g, order) => { if (!m.has(k)) m.set(k, { items: [], order }); m.get(k).items.push(g); };
  for (const g of groups) {
    const b = g.rep;
    if (by === 'shelf') {
      const ui = units().findIndex(u => u.id === b.cellar);
      add(b.cellar ? `${unitName(b.cellar)} · ${b.shelf ? 'étagère ' + b.shelf : 'sans étagère'}` : 'Emplacement à définir', g, `${String(ui < 0 ? 999 : ui).padStart(3, '0')}-${String(b.shelf || 999).padStart(3, '0')}`);
    }
    else if (by === 'vintage') add(b.vintage ? String(b.vintage) : 'Non millésimé', g, b.vintage ? String(9999 - b.vintage) : 'zzzz');
    else if (by === 'region') add(b.region || b.country || 'Région inconnue', g, b.region || b.country ? norm(b.region || b.country) : 'zzz');
    else if (by === 'color') add(COLORS[b.color] || 'Autre', g, String(Object.keys(COLORS).indexOf(b.color || 'autre')));
    else if (by === 'apogee') {
      if (b.drinkUntil && b.drinkUntil < YEAR) add('À boire vite — apogée passée', g, '0');
      else if (b.drinkUntil && b.drinkUntil <= YEAR + 1 && (!b.drinkFrom || b.drinkFrom <= YEAR)) add('À boire cette année ou la prochaine', g, '1');
      else if (b.drinkFrom && b.drinkFrom > YEAR) add('À garder encore', g, '3');
      else if (b.drinkFrom || b.drinkUntil) add('Prêt à boire', g, '2');
      else add('Fenêtre non renseignée', g, '4');
    }
  }
  const sortIn = (a, b) => norm(title(a.rep)).localeCompare(norm(title(b.rep))) || (a.rep.vintage || 0) - (b.rep.vintage || 0);
  return [...m.entries()].sort((a, b) => a[1].order.localeCompare(b[1].order))
    .map(([k, v]) => { const n = v.items.reduce((s, g) => s + g.ids.length, 0); return [k, v.items.sort(sortIn), plural(n, 'bouteille')]; });
}
function shelfMap(all, ids) {
  const shown = st.cave.cellar === 'all' ? ids : [st.cave.cellar];
  return `<div class="cellars" style="${shown.length === 1 ? 'grid-template-columns:1fr' : ''}">${shown.map(id => {
    const inC = all.filter(b => b.cellar === id);
    const max = Math.max(unitOf(id)?.shelves || 0, ...inC.map(b => +b.shelf || 0));
    const rows = [];
    for (let n = 1; n <= max; n++) {
      const items = inC.filter(b => +b.shelf === n);
      const on = st.cave.cellar === id && st.cave.shelf === String(n);
      const dots = items.slice(0, 16).map(b => `<i class="c-${b.color || 'autre'}"></i>`).join('') + (items.length > 16 ? `<em>+${items.length - 16}</em>` : '');
      rows.push(`<button class="shelf ${on ? 'on' : ''}" data-act="map-shelf" data-c="${esc(id)}" data-v="${n}"><span class="n">${n}</span><span class="b">${dots}</span></button>`);
    }
    return `<div class="cellar"><h3><button class="cellar-name" data-act="cellar" data-v="${esc(id)}">${esc(unitName(id))}</button> <span>${plural(inC.length, 'bout.', 'bout.')}</span></h3>${rows.join('')}</div>`;
  }).join('')}</div>`;
}
const views = {};
const inWindow = b => (b.drinkUntil && b.drinkUntil < YEAR) || ((b.drinkFrom || b.drinkUntil) && (!b.drinkFrom || b.drinkFrom <= YEAR) && (!b.drinkUntil || b.drinkUntil >= YEAR));
views.cave = {
  shell() {
    const all = store.bottles().filter(b => b.status === 'cave');
    const c = st.cave;
    if (c.cellar !== 'all' && !unitOf(c.cellar) && !all.some(b => b.cellar === c.cellar)) { c.cellar = 'all'; c.shelf = ''; }
    const refs = aggregate(all).length;
    const ready = all.filter(inWindow).length;
    const chip = (k, v, l) => `<button class="chip ${st.cave[k] === v ? 'on' : ''}" data-act="set" data-k="cave.${k}" data-v="${v}">${l}</button>`;
    const count = (n) => n ? ` <span class="cnt">${n}</span>` : '';
    // emplacements : ceux définis + ceux encore utilisés par des bouteilles
    const ids = [...units().map(u => u.id), ...new Set(all.map(b => b.cellar).filter(id => id && !unitOf(id)))];
    const locChips = ids.map(id => `<button class="chip ${c.cellar === id ? 'on' : ''}" data-act="cellar" data-v="${esc(id)}">${esc(unitName(id))}${count(all.filter(b => b.cellar === id).length)}</button>`).join('');
    let shelfChips = '';
    if (c.cellar !== 'all') {
      const inC = all.filter(b => b.cellar === c.cellar);
      const max = Math.max(unitOf(c.cellar)?.shelves || 0, ...inC.map(b => +b.shelf || 0));
      const nos = inC.filter(b => !b.shelf).length;
      shelfChips = `<div class="chips"><span class="chip-label">Étagère</span>
        <button class="chip ${!c.shelf ? 'on' : ''}" data-act="shelf" data-v="">Toutes</button>
        ${Array.from({ length: max }, (_, i) => i + 1).map(n => { const k = inC.filter(b => +b.shelf === n).length; return `<button class="chip ${c.shelf === String(n) ? 'on' : ''} ${k ? '' : 'dim'}" data-act="shelf" data-v="${n}">${n}${count(k)}</button>`; }).join('')}
        ${nos ? `<button class="chip ${c.shelf === '0' ? 'on' : ''}" data-act="shelf" data-v="0">Sans étagère${count(nos)}</button>` : ''}</div>`;
    }
    return `<header class="head"><div><h1>Ma cave</h1><div class="sub">${store.status.cave ? esc(store.status.cave.name) : 'Sur cet appareil'}</div></div>${syncBadge()}</header>
      <div class="stats">
        <div class="stat"><b>${all.length}</b><span>Bouteilles</span></div>
        <div class="stat"><b>${refs}</b><span>Références</span></div>
        <button class="stat ${c.groupBy === 'apogee' ? 'on' : ''}" data-act="set" data-k="cave.groupBy" data-v="apogee"><b>${ready}</b><span>À boire</span></button>
      </div>
      ${all.length ? `<button class="pair-cta" data-act="pair"><span class="ic">${icon.fork}</span><span><b>Qu’est-ce qu’on mange ?</b><span>Claude choisit la meilleure bouteille de ta cave</span></span></button>` : ''}
      ${searchBox('cave', 'Rechercher un vin, une région, un cépage…')}
      <div class="chips"><span class="chip-label">Où</span><button class="chip ${c.cellar === 'all' ? 'on' : ''}" data-act="cellar" data-v="all">Partout${count(all.length)}</button>${locChips}</div>
      ${shelfChips}
      <div class="chips"><span class="chip-label">Couleur</span>${chip('color', 'all', 'Toutes')}${Object.entries(COLORS).filter(([k]) => all.some(b => b.color === k)).map(([k, l]) => chip('color', k, l)).join('')}</div>
      <div class="chips"><span class="chip-label">Trier</span>${chip('groupBy', 'shelf', 'Emplacement')}${chip('groupBy', 'vintage', 'Millésime')}${chip('groupBy', 'region', 'Région')}${chip('groupBy', 'color', 'Couleur')}${chip('groupBy', 'apogee', 'À boire')}</div>
      ${c.groupBy === 'shelf' && all.length ? shelfMap(all, ids) : ''}
      <div id="results"></div>`;
  },
  results() {
    const all = store.bottles().filter(b => b.status === 'cave');
    if (!all.length) return empty(icon.box, 'Ta cave est vide', 'Ajoute ta première bouteille en scannant son étiquette.', `<div class="btns"><button class="btn" data-act="add-cave">${icon.camera} Ajouter une bouteille</button></div>`);
    const c = st.cave;
    const list = all.filter(b => (c.cellar === 'all' || b.cellar === c.cellar)
      && (!c.shelf || (c.shelf === '0' ? !b.shelf : String(b.shelf) === c.shelf))
      && (c.color === 'all' || b.color === c.color) && matches(b, c.q));
    if (!list.length) return empty(icon.search, 'Aucune bouteille', 'Rien ne correspond à ces filtres.');
    return bucketList(bucketize(aggregate(list), c.groupBy), caveCard);
  },
};

/* ================= vue : bouteilles bues ================= */
views.bues = {
  shell() {
    const ex = exits();
    const drunk = ex.filter(b => b.exit?.drunk);
    const deg = store.bottles().filter(b => b.status === 'degust');
    const pool = [...drunk, ...(st.bues.degust ? deg : [])];
    const yr = pool.filter(b => (b.exit?.date || b.tastedAt || '').startsWith(String(YEAR))).length;
    const rated = pool.map(b => b.exit?.rating || b.rating).filter(Boolean);
    const avg = rated.length ? (rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1) : '–';
    const chip = (k, v, l) => `<button class="chip ${st.bues[k] === v ? 'on' : ''}" data-act="set" data-k="bues.${k}" data-v="${v}">${l}</button>`;
    return `<header class="head"><div><h1>Bouteilles bues</h1><div class="sub">Sorties de ta cave</div></div>${syncBadge()}</header>
      <div class="stats"><div class="stat"><b>${pool.length}</b><span>Bues</span></div><div class="stat"><b>${yr}</b><span>En ${YEAR}</span></div><div class="stat"><b>${avg}</b><span>Note moy.</span></div></div>
      ${searchBox('bues', 'Rechercher…')}
      <div class="chips">${chip('mode', 'bues', `Bues (${drunk.length})`)}${chip('mode', 'autres', `Sorties non bues (${ex.length - drunk.length})`)}
      ${st.bues.mode === 'bues' ? `<button class="chip ${st.bues.degust ? 'on' : ''}" data-act="toggle-degust">+ Dégustations (${deg.length})</button>` : ''}</div>
      <div id="results"></div>`;
  },
  results() {
    const ex = exits();
    let list = st.bues.mode === 'bues' ? ex.filter(b => b.exit?.drunk) : ex.filter(b => !b.exit?.drunk);
    if (st.bues.mode === 'bues' && st.bues.degust) list = list.concat(store.bottles().filter(b => b.status === 'degust'));
    list = list.filter(b => matches(b, st.bues.q));
    if (!list.length) return st.bues.q ? empty(icon.search, 'Aucun résultat', 'Essaie un autre mot.')
      : empty(icon.glass, st.bues.mode === 'bues' ? 'Aucune bouteille bue' : 'Aucune sortie', 'Ouvre une bouteille de ta cave puis « Sortir de la cave ».');
    return bucketList(byMonth(list), logCard);
  },
};
function byMonth(list) {
  const d = b => b.status === 'degust' ? b.tastedAt : b.exit?.date;
  list.sort((a, b) => (d(b) || '').localeCompare(d(a) || ''));
  const m = new Map();
  list.forEach(b => { const k = fmtMonth(d(b)); if (!m.has(k)) m.set(k, []); m.get(k).push(b); });
  return [...m.entries()];
}

/* ================= vue : dégustations ================= */
views.degust = {
  shell() {
    const n = store.bottles().filter(b => b.status === 'degust').length;
    return `<header class="head"><div><h1>Dégustations</h1><div class="sub">Vins goûtés ailleurs · ${plural(n, 'vin')}</div></div>
      <button class="icon-btn" data-act="add-degust" aria-label="Nouvelle dégustation">${icon.plus}</button></header>
      ${searchBox('degust', 'Rechercher une dégustation…')}
      <div id="results"></div>`;
  },
  results() {
    const list = store.bottles().filter(b => b.status === 'degust' && matches(b, st.degust.q));
    if (!list.length) return st.degust.q ? empty(icon.search, 'Aucun résultat', '')
      : empty(icon.star, 'Aucune dégustation', 'Note ici les vins bus au restaurant ou chez des amis, sans les ajouter à ta cave.', `<div class="btns"><button class="btn" data-act="add-degust">${icon.camera} Nouvelle dégustation</button></div>`);
    return bucketList(byMonth(list), logCard);
  },
};

/* ================= vue : réglages ================= */
function syncBadge() {
  if (!status.cloud || !status.user || !status.cave) return '';
  const label = !status.online ? 'Hors-ligne' : status.syncing ? 'Synchro…' : status.pending ? `${status.pending} en attente` : status.error ? 'Erreur' : 'À jour';
  return `<button class="icon-btn" style="width:auto;padding:0 10px;gap:6px;display:flex;font-size:12px;color:${status.error ? 'var(--danger)' : 'var(--muted)'}" data-act="tab" data-v="reglages">${icon.cloud}${label}</button>`;
}
const auth = { email: '', mode: 'signup', busy: false, info: '' };
views.reglages = {
  shell() {
    const cfg = store.cloudConfig();
    let cloud;
    if (!status.cloud) {
      cloud = `<p>Pour retrouver ta cave sur plusieurs téléphones et la partager, connecte une base Supabase gratuite (voir le guide LISEZMOI). Sans ça, les données restent sur cet appareil.</p>
        <div class="field"><label>URL du projet Supabase</label><input class="input" data-s="sbUrl" placeholder="https://xxxx.supabase.co" value="${esc(settings.sbUrl)}"></div>
        <div class="field"><label>Clé « anon public »</label><input class="input" data-s="sbKey" placeholder="eyJhbGciOi…" value="${esc(settings.sbKey)}"></div>
        <button class="btn ghost" data-act="cloud-connect">Connecter le cloud</button>`;
    } else if (!status.user) {
      cloud = `<p>Connecte-toi pour retrouver ta cave sur tous tes appareils. Même compte = même cave partout.</p>
        <div class="seg" style="margin-bottom:12px"><button type="button" class="${auth.mode !== 'signup' ? 'on' : ''}" data-act="auth-mode" data-v="signin">J’ai un compte</button><button type="button" class="${auth.mode === 'signup' ? 'on' : ''}" data-act="auth-mode" data-v="signup">Créer un compte</button></div>
        <div class="field"><label>Email</label><input class="input" type="email" id="auth-email" value="${esc(auth.email)}" placeholder="toi@exemple.fr" autocomplete="email"></div>
        <div class="field"><label>Mot de passe${auth.mode === 'signup' ? ' (6 caractères min.)' : ''}</label><input class="input" type="password" id="auth-pw" autocomplete="${auth.mode === 'signup' ? 'new-password' : 'current-password'}"></div>
        <button class="btn" data-act="auth-go" ${auth.busy ? 'disabled' : ''}>${auth.busy ? '<span class="spinner"></span>' : ''}${auth.mode === 'signup' ? 'Créer mon compte' : 'Se connecter'}</button>
        ${auth.info ? `<div class="status ok">${esc(auth.info)}</div>` : ''}`;
      cloud += `
        ${cfg.fromFile ? '' : '<button class="chip" style="margin-top:12px" data-act="cloud-reset">Changer de projet Supabase</button>'}`;
    } else if (!status.cave) {
      cloud = `<p>Connecté : <b>${esc(status.user.email)}</b>. Crée ta cave, ou rejoins celle de quelqu’un avec son code d’invitation.</p>
        <div class="field"><label>Nom de la nouvelle cave</label><input class="input" id="cave-name" placeholder="Cave de la maison"></div>
        <button class="btn" data-act="cave-create">Créer ma cave</button>
        <div class="section-t">ou</div>
        <div class="field"><label>Code d’invitation</label><input class="input" id="cave-code" placeholder="AB12CD34" style="text-transform:uppercase"></div>
        <button class="btn ghost" data-act="cave-join">Rejoindre la cave</button>
        <button class="chip" style="margin-top:12px" data-act="signout">Se déconnecter</button>`;
    } else {
      const c = status.cave;
      const members = c.cave_members || [];
      cloud = `<p>Connecté : <b>${esc(status.user.email)}</b></p>
        ${status.caves.length > 1 ? `<div class="field"><label>Cave affichée</label><select class="input" data-act-change="cave-select">${status.caves.map(x => `<option value="${x.id}" ${x.id === c.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>` : ''}
        <div class="field"><label>Nom de la cave</label><div class="key-row"><input class="input" id="cave-rename" value="${esc(c.name)}"><button class="btn ghost" style="width:auto;padding:0 14px" data-act="cave-rename">OK</button></div></div>
        <div class="field"><label>Code d’invitation — à donner pour partager</label>
          <div class="key-row"><input class="input" readonly value="${esc(c.invite_code)}" style="font:600 20px Fraunces,serif;letter-spacing:.12em;text-align:center"><button class="btn" style="width:auto;padding:0 16px" data-act="share">Partager</button></div></div>
        <div class="lbl">Membres (${members.length})</div>
        <div style="color:var(--muted);font-size:13px;margin-bottom:12px">${members.map(m => esc(m.email || 'membre') + (m.role === 'propriétaire' ? ' (propriétaire)' : '')).join('<br>')}</div>
        <div class="status ${status.error ? 'err' : 'ok'}">${status.error ? esc(status.error) : !status.online ? 'Hors-ligne : les modifications seront envoyées au retour du réseau.' : status.pending ? `${status.pending} modification(s) en attente d’envoi` : 'Tout est synchronisé ✓'}</div>
        <div class="btns two"><button class="btn ghost" data-act="sync">Synchroniser</button><button class="btn ghost" data-act="cave-new">Autre cave…</button></div>
        <div class="btns two"><button class="btn danger" data-act="cave-leave">Quitter cette cave</button><button class="btn danger" data-act="signout">Déconnexion</button></div>`;
    }
    return `<header class="head"><div><h1>Réglages</h1></div></header>
      <div class="card"><h3>Cloud & partage</h3>${cloud}</div>
      <div class="card"><h3>Scan des étiquettes (Claude)</h3>
        <p>Colle ta clé API Anthropic (console.anthropic.com). Elle reste sur cet appareil et n’est envoyée qu’à Anthropic.</p>
        <div class="field"><label>Clé API</label><input class="input" type="password" data-s="apiKey" value="${esc(settings.apiKey)}" placeholder="sk-ant-…" autocomplete="off"></div>
        <div class="status" style="margin:-4px 0 12px">Modèle utilisé : Claude Sonnet 5.5</div>
        <button class="btn ghost" data-act="test-key">Tester la clé</button>
        <div class="status" id="key-status"></div>
      </div>
      <div class="card"><h3>Mes emplacements</h3><p>Tes caves, armoires ou casiers, et leur nombre d\u2019étagères.${store.status.cave ? ' Partagés avec tous les membres de la cave.' : ''}</p>
        ${units().map(u => { const n = store.bottles().filter(b => b.status === 'cave' && b.cellar === u.id).length; return `<div class="unit">
          <input class="input" data-unit-name="${esc(u.id)}" value="${esc(u.name)}" aria-label="Nom">
          <div class="unit-row"><span>Étagères</span>${stepper('u-' + u.id, u.shelves)}<button class="icon-btn" data-act="unit-del" data-id="${esc(u.id)}" aria-label="Supprimer" ${n ? 'title="Contient des bouteilles"' : ''}>${icon.close}</button></div>
          <div class="unit-n">${plural(n, 'bouteille')}</div></div>`; }).join('')}
        <button class="btn ghost" data-act="unit-add">${icon.plus} Ajouter un emplacement</button></div>
      <div class="card"><h3>Sauvegarde</h3><p>Exporte toutes les bouteilles (photos comprises) dans un fichier, ou réimporte une sauvegarde.</p>
        <div class="btns two"><button class="btn ghost" data-act="export">Exporter</button><button class="btn ghost" data-act="import">Importer</button></div></div>
      <div class="card"><h3>Installer l’app</h3><p>iPhone : Safari → Partager → « Sur l’écran d’accueil ». Android : menu ⋮ → « Installer l’application ».</p></div>`;
  },
  results() { return ''; },
};
function stepper(key, val) {
  return `<div class="stepper"><button type="button" data-act="step" data-k="${key}" data-d="-1">−</button><input inputmode="numeric" data-step-input="${key}" value="${esc(val ?? '')}"><button type="button" data-act="step" data-k="${key}" data-d="1">+</button></div>`;
}

/* ================= rendu principal ================= */
function render() {
  const v = views[st.tab];
  const active = document.activeElement;
  const keepSearch = active?.dataset?.q === st.tab ? active.selectionStart : null;
  $('#view').innerHTML = v.shell();
  renderResults();
  if (keepSearch !== null) { const i = $(`[data-q="${st.tab}"]`); if (i) { i.focus(); i.setSelectionRange(keepSearch, keepSearch); } }
  document.querySelectorAll('.tabbar [data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === st.tab));
}
function renderResults() { const r = $('#results'); if (r) r.innerHTML = views[st.tab].results(); }
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    // ne pas casser une saisie en cours dans Réglages
    if (st.tab === 'reglages' && document.activeElement?.matches('input,select,textarea')) return;
    render();
    if (sheet && sheet.live) renderSheet();
  });
}

/* ================= feuilles (modales) ================= */
let sheet = null;   // { render: () => html, live?: bool }
let F = null;       // formulaire en cours
function openSheet(s) {
  sheet = s;
  $('#sheet-root').innerHTML = `<div class="backdrop" data-act="close"></div><div class="sheet"><div class="grip"></div><div class="sheet-body"></div></div>`;
  renderSheet();
}
function renderSheet() {
  if (!sheet) return;
  const el = $('.sheet');
  const top = el.scrollTop;
  // garder le curseur si on est en train d'écrire
  const a = document.activeElement, key = a?.dataset?.f;
  let pos = null;
  try { pos = a.selectionStart; } catch {}
  el.querySelector('.sheet-body').innerHTML = sheet.render();
  if (key) {
    const i = el.querySelector(`[data-f="${key}"]`);
    if (i) { i.focus({ preventScroll: true }); try { if (pos !== null) i.setSelectionRange(pos, pos); } catch {} }
  }
  el.scrollTop = top;
}
function closeSheet() { F?.abort?.abort(); sheet = null; F = null; $('#sheet-root').innerHTML = ''; }
const sheetHead = (h, lead = '') => `<div class="sheet-top"><div><h2>${h}</h2>${lead ? `<p class="lead" style="margin:0">${lead}</p>` : ''}</div><button class="icon-btn" data-act="close" aria-label="Fermer">${icon.close}</button></div>`;

/* ---- choix d'ajout ---- */
function addChoice() {
  openSheet({ render: () => `${sheetHead('Ajouter')}
    <div class="tiles">
      <button class="tile" data-act="add-cave"><span class="ic">${icon.box}</span><span><b>Une bouteille dans ma cave</b><span>Scanne l’étiquette et indique où tu la ranges.</span></span></button>
      <button class="tile" data-act="add-degust"><span class="ic">${icon.star}</span><span><b>Une dégustation</b><span>Un vin bu ailleurs, sans l’ajouter à ta cave.</span></span></button>
    </div>` });
}

/* ---- formulaire bouteille ---- */
const WINE_FIELDS = ['name', 'producer', 'vintage', 'color', 'appellation', 'region', 'country', 'grapes', 'photo', 'morePhotos', 'price', 'drinkFrom', 'drinkUntil', 'aiSummary'];
function bottleForm(mode, base = {}, ids = null) {
  F = {
    mode, ids,
    name: '', producer: '', vintage: '', color: 'rouge', appellation: '', region: '', country: '', grapes: '', photo: '', price: '',
    drinkFrom: '', drinkUntil: '', aiSummary: '',
    cellar: st.cave.cellar !== 'all' && unitOf(st.cave.cellar) ? st.cave.cellar : units()[0]?.id || '', shelf: st.cave.shelf && st.cave.shelf !== '0' ? +st.cave.shelf : 1, position: '', qty: 1, notes: '',
    tastedAt: today(), place: '', rating: 0,
    ...base,
  };
  if (ids) F.qty = ids.length;
  // photos : { thumb: image enregistrée, big: version nette pour l'analyse (absente si déjà enregistrée) }
  F.photos = [base.photo, ...(base.morePhotos || [])].filter(Boolean).map(thumb => ({ thumb }));
  // champs saisis à la main (ou déjà enregistrés) : le scan ne les écrase pas
  F.locked = new Set(LABEL_FIELDS.filter(k => base[k]));
  F.winVintage = toInt(F.vintage);   // millésime auquel correspond la garde affichée
  openSheet({ render: formHtml });
}
const LABEL_FIELDS = ['name', 'producer', 'vintage', 'color', 'appellation', 'region', 'country', 'grapes'];
const isLocked = k => F.locked.has(k) && String(F[k] ?? '').trim() !== '';
function field(label, key, attrs = '') { return `<div class="field"><label>${label}</label><input class="input" data-f="${key}" value="${esc(F[key])}" ${attrs}></div>`; }
function formHtml() {
  const isCave = F.mode === 'cave';
  const editing = !!F.ids || !!F.id;
  return `${sheetHead(editing ? 'Modifier' : isCave ? 'Nouvelle bouteille' : 'Nouvelle dégustation')}
    ${photosHtml()}
    ${F.vintageMissing && !F.scanning && !toInt(F.vintage) ? `<div class="ai-note warn"><b>Millésime introuvable sur ${F.photos.length > 1 ? 'ces photos' : 'cette photo'}.</b> Ajoute une photo du dos ou de la collerette, ou saisis-le : la garde sera calculée.</div>` : ''}
    ${F.aiSummary ? `<div class="ai-note">${esc(F.aiSummary)}</div>` : ''}
    ${field('Vin / cuvée', 'name', 'placeholder="Château Margaux"')}
    ${field('Producteur', 'producer', 'placeholder="Domaine, château, maison"')}
    <div class="row">${field('Millésime', 'vintage', 'inputmode="numeric" placeholder="2018"')}${field('Prix (€)', 'price', 'inputmode="decimal" placeholder="25"')}</div>
    <div class="field"><label>Couleur</label><div class="colors">${Object.entries(COLORS).map(([k, l]) => `<button type="button" class="${F.color === k ? 'on' : ''}" data-act="fset" data-k="color" data-v="${k}"><span class="dot c-${k}"></span>${l}</button>`).join('')}</div></div>
    ${field('Appellation', 'appellation', 'placeholder="Pauillac"')}
    <div class="row">${field('Région', 'region', 'placeholder="Bordeaux"')}${field('Pays', 'country', 'placeholder="France"')}</div>
    ${field('Cépages', 'grapes', 'placeholder="Cabernet sauvignon, merlot"')}
    ${isCave ? `
      <div class="section-t">Rangement</div>
      <div class="field"><label>Emplacement</label><div class="colors">${units().map(u => `<button type="button" class="${F.cellar === u.id ? 'on' : ''}" data-act="fset" data-k="cellar" data-v="${esc(u.id)}">${esc(u.name)}</button>`).join('')}</div></div>
      <div class="field"><label>Étagère</label><div class="shelf-pick">${Array.from({ length: Math.max(unitOf(F.cellar)?.shelves || 1, +F.shelf || 0) }, (_, i) => i + 1).map(n => `<button type="button" class="${String(F.shelf) === String(n) ? 'on' : ''}" data-act="fset" data-k="shelf" data-v="${n}">${n}</button>`).join('')}<button type="button" class="${!F.shelf ? 'on' : ''}" data-act="fset" data-k="shelf" data-v="">—</button></div></div>
      <div class="field"><label>${editing ? 'Bouteilles à cet emplacement' : 'Nombre de bouteilles'}</label>${stepper('f-qty', F.qty)}</div>
      ${field('Précision (facultatif)', 'position', 'placeholder="Fond à gauche, 2e rang…"')}
      <div class="section-t">Garde</div>
      <div class="row">${field('À boire à partir de', 'drinkFrom', 'inputmode="numeric" placeholder="' + YEAR + '"')}${field('Jusqu’à', 'drinkUntil', 'inputmode="numeric" placeholder="' + (YEAR + 8) + '"')}</div>
      <div class="status garde" id="garde-status">${gardeHtml()}</div>
      <div class="field"><label>Notes</label><textarea class="input" data-f="notes" placeholder="Acheté chez…, cadeau de…">${esc(F.notes)}</textarea></div>`
    : `
      <div class="section-t">Dégustation</div>
      <div class="row"><div class="field"><label>Date</label><input class="input" type="date" data-f="tastedAt" value="${esc(F.tastedAt)}"></div>${field('Où / avec qui', 'place', 'placeholder="Restaurant, chez Paul…"')}</div>
      <div class="field"><label>Ma note</label>${ratingHtml('rating', F.rating)}</div>
      <div class="field"><label>Commentaires</label><textarea class="input" data-f="notes" placeholder="Nez, bouche, accord…">${esc(F.notes)}</textarea></div>`}
    <div class="btns"><button class="btn" data-act="save-bottle" ${F.scanning ? 'disabled' : ''}>${editing ? 'Enregistrer' : isCave ? `Ajouter ${F.qty > 1 ? F.qty + ' bouteilles' : 'à ma cave'}` : 'Enregistrer la dégustation'}</button></div>`;
}
function ratingHtml(key, val) {
  return `<div class="rating">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="${val >= n ? 'on' : ''}" data-act="rate" data-k="${key}" data-v="${n}">★</button>`).join('')}</div>`;
}
const toInt = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
async function saveBottle() {
  if (F.saving || F.scanning) return;
  if (!F.name.trim() && !F.producer.trim()) { toast('Indique au moins le nom du vin ou le producteur'); return; }
  const form = F;
  form.saving = true;
  try {
    const pending = refreshWindow();   // garde manquante ou calculée pour un autre millésime
    if (pending) { const b = $('[data-act="save-bottle"]'); if (b) { b.disabled = true; b.innerHTML = '<span class="spinner"></span>Calcul de la garde…'; } await pending; }
    if (F !== form) return;            // formulaire fermé entre-temps
    await storeBottle();
  } finally { form.saving = false; if (F === form) renderSheet(); }
}
async function storeBottle() {
  const wine = {
    name: F.name.trim(), producer: F.producer.trim(), vintage: toInt(F.vintage), color: F.color,
    appellation: F.appellation.trim(), region: F.region.trim(), country: F.country.trim(), grapes: F.grapes.trim(),
    photo: F.photos[0]?.thumb || '', morePhotos: F.photos.slice(1).map(p => p.thumb), price: F.price === '' ? null : parseFloat(String(F.price).replace(',', '.')) || null,
    drinkFrom: toInt(F.drinkFrom), drinkUntil: toInt(F.drinkUntil), aiSummary: F.aiSummary, notes: F.notes.trim(),
  };
  if (F.mode === 'cave') {
    const loc = { cellar: F.cellar || null, shelf: toInt(F.shelf), position: F.position.trim() };
    const qty = Math.max(1, toInt(F.qty) || 1);
    if (F.ids) {
      const existing = F.ids.map(store.get).filter(Boolean);
      const updated = existing.slice(0, qty).map(b => ({ ...b, ...wine, ...loc }));
      const extra = Array.from({ length: Math.max(0, qty - existing.length) }, () => ({ id: store.uid(), status: 'cave', addedAt: today(), ...wine, ...loc }));
      await store.save([...updated, ...extra]);
      const removed = existing.slice(qty).map(b => b.id);
      if (removed.length) await store.remove(removed);
      toast('Modifications enregistrées');
    } else {
      await store.save(Array.from({ length: qty }, () => ({ id: store.uid(), status: 'cave', addedAt: today(), ...wine, ...loc })));
      toast(qty > 1 ? `${qty} bouteilles ajoutées` : 'Bouteille ajoutée à ta cave');
    }
  } else {
    const rec = { ...(F.id ? store.get(F.id) : { id: store.uid(), status: 'degust', addedAt: today() }), ...wine, tastedAt: F.tastedAt || today(), place: F.place.trim(), rating: F.rating || 0 };
    await store.save(rec);
    toast(F.id ? 'Dégustation modifiée' : 'Dégustation enregistrée');
  }
  closeSheet();
}

/* ---- photo + scan ---- */
function loadImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { res(img); URL.revokeObjectURL(url); };
    img.onerror = () => { rej(new Error('Image illisible')); URL.revokeObjectURL(url); };
    img.src = url;
  });
}
function resize(img, max, q) {
  const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * r); c.height = Math.round(img.naturalHeight * r);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
const MAX_PHOTOS = 6;
function photosHtml() {
  const n = F.photos.length;
  if (!n) return `<button class="scan" data-act="scan"><span class="ph">${icon.camera}</span><span><b>Scanner l\u2019étiquette</b><span>${settings.apiKey ? 'Devant, puis le dos si besoin : Claude lit toutes les photos' : 'Photo seule — ajoute une clé API dans Réglages pour le remplissage auto'}</span></span></button>
    <button type="button" class="chip gallery-btn" data-act="gallery">Choisir dans mes photos</button>`;
  return `<div class="photos">${F.photos.map((p, i) => `<div class="ph"><img src="${p.thumb}" alt="Photo ${i + 1}"><button type="button" class="del" data-act="photo-del" data-i="${i}" aria-label="Retirer la photo ${i + 1}">${icon.close}</button></div>`).join('')}
      ${n < MAX_PHOTOS ? `<button type="button" class="ph add" data-act="scan">${icon.camera}<span>${n === 1 ? 'Ajouter le dos' : 'Ajouter'}</span></button>` : ''}</div>
    <div class="photo-bar">${F.scanning ? `<span class="status"><span class="spinner"></span>Claude lit ${n > 1 ? `les ${n} photos` : 'la photo'}…</span>`
      : F.scanError ? `<span class="status err">${esc(F.scanError)}</span><button type="button" class="chip" data-act="rescan">Réessayer</button>` : ''}
      ${n < MAX_PHOTOS ? '<button type="button" class="chip" data-act="gallery">Choisir dans mes photos</button>' : ''}</div>`;
}
async function addPhotos(files) {
  const form = F;
  if (!form?.photos || !files.length) return;
  const room = MAX_PHOTOS - form.photos.length;
  if (files.length > room) toast(`${MAX_PHOTOS} photos maximum par bouteille`);
  let added = 0;
  for (const file of files.slice(0, Math.max(0, room))) {
    try {
      const img = await loadImage(file);
      form.photos.push({ thumb: resize(img, form.photos.length ? 800 : 480, 0.72), big: resize(img, 2000, 0.85) });
      added++;
    } catch (e) { toast(e.message); }
  }
  if (F !== form || !added) return;
  if (!settings.apiKey) { renderSheet(); toast('Photo ajoutée. Ajoute une clé API pour le scan auto.'); return; }
  await runScan();
}
// Analyse toutes les photos ensemble. Une nouvelle photo annule l'analyse en cours et relance avec l'ensemble.
async function runScan() {
  const form = F;
  form.abort?.abort();
  form.abort = new AbortController();
  const run = form.scanRun = (form.scanRun || 0) + 1;
  const known = {};
  LABEL_FIELDS.forEach(k => { if (isLocked(k)) known[k] = form[k]; });
  form.scanning = true; form.scanError = ''; renderSheet();
  const current = () => F === form && form.scanRun === run;
  try {
    const r = await analyzeLabel(form.photos.map(p => (p.big || p.thumb).split(',')[1]), known, form.abort.signal);
    if (!current()) return;
    form.aiSummary = r.summary || form.aiSummary;
    if (r.is_wine === false) { toast('Ce n\u2019est pas une étiquette de vin ?'); return; }
    const has = v => v !== null && v !== undefined && v !== '';
    LABEL_FIELDS.forEach(k => { if (has(r[k]) && !isLocked(k) && (k !== 'color' || COLORS[r[k]])) form[k] = String(r[k]); });
    form.vintageMissing = r.vintage_status === 'non_visible' && !toInt(form.vintage);
    const used = toInt(known.vintage) || r.vintage || null;
    const stale = form.winVintage !== used || (!form.drinkFrom && !form.drinkUntil);
    if (form.mode === 'cave' && stale && !windowLocked() && (r.drink_from || r.drink_until)) {
      form.drinkFrom = String(r.drink_from ?? ''); form.drinkUntil = String(r.drink_until ?? ''); form.winVintage = used;
    }
    toast(form.vintageMissing ? 'Fiche remplie, mais millésime introuvable' : 'Fiche remplie — vérifie et complète');
  } catch (e) {
    if (current()) form.scanError = e.message;
  } finally {
    if (current()) { form.scanning = false; renderSheet(); refreshWindow(); }
  }
}

/* ---- garde : recalculée quand le millésime change ---- */
const windowLocked = () => isLocked('drinkFrom') || isLocked('drinkUntil');
const gardeHtml = () => F.winBusy ? '<span class="spinner"></span>Calcul de la garde…' : esc(F.winMsg || '');
function showGarde() {
  // mise à jour sur place : un rendu complet ferait perdre le clic ou la saisie en cours
  ['drinkFrom', 'drinkUntil'].forEach(k => { const i = $(`.sheet [data-f="${k}"]`); if (i) i.value = F[k]; });
  const s = $('#garde-status'); if (s) s.innerHTML = gardeHtml();
}
// Renvoie une promesse si un calcul est en cours, sinon null.
function refreshWindow() {
  const form = F;
  if (!form?.photos || form.mode !== 'cave' || form.scanning) return null;
  const vintage = toInt(form.vintage);
  const empty = !form.drinkFrom && !form.drinkUntil;
  const cleared = empty && (form.locked.has('drinkFrom') || form.locked.has('drinkUntil')) && form.winVintage === vintage;
  if (!vintage || vintage < 1900 || vintage > YEAR + 1 || !(form.name.trim() || form.producer.trim())
    || windowLocked() || cleared || (!empty && form.winVintage === vintage)
    || !settings.apiKey || !navigator.onLine) { form.winRun = (form.winRun || 0) + 1; form.winKey = ''; if (form.winBusy) { form.winBusy = false; showGarde(); } return null; }
  const wine = { vintage };
  LABEL_FIELDS.forEach(k => { if (k !== 'vintage' && form[k]) wine[k] = form[k]; });
  const key = JSON.stringify(wine);
  if (form.winKey === key) return form.winBusy ? form.winPromise : null;
  form.winKey = key;
  const run = form.winRun = (form.winRun || 0) + 1;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  form.winBusy = true; form.winMsg = ''; showGarde();
  return form.winPromise = (async () => {
    let r = null;
    try { r = await estimateWindow(wine, ctl.signal); } catch {}
    clearTimeout(timer);
    if (F !== form || form.winRun !== run) return;
    form.winBusy = false;
    if (windowLocked()) { /* saisie à la main pendant le calcul : on la garde */ }
    else if (r?.drink_from || r?.drink_until) {
      form.drinkFrom = String(r.drink_from ?? ''); form.drinkUntil = String(r.drink_until ?? '');
      form.winVintage = vintage; form.winMsg = `Garde estimée par Claude pour le millésime ${vintage}`;
    } else form.winMsg = 'Garde non calculée : saisis-la ou réessaie plus tard';
    showGarde();
  })();
}

/* ---- fiche détail ---- */
function openDetail(ids) {
  openSheet({ live: true, render: () => {
    const items = ids.map(store.get).filter(b => b && !b.deleted && b.status === store.get(ids[0])?.status);
    if (!items.length) { setTimeout(closeSheet); return ''; }
    ids = items.map(b => b.id);
    return detailHtml(items);
  } });
}
function kv(pairs) {
  const rows = pairs.filter(([, v]) => v !== null && v !== undefined && v !== '');
  return rows.length ? `<dl class="kv">${rows.map(([k, v, w]) => `<div class="${w ? 'wide' : ''}"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : '';
}
function detailHtml(items) {
  const b = items[0];
  const ids = items.map(x => x.id).join(',');
  const pics = [b.photo, ...(b.morePhotos || [])].filter(Boolean);
  const gallery = pics.length ? `<div class="photos view">${pics.map((p, i) => `<button class="ph" data-act="zoom" aria-label="Agrandir la photo ${i + 1}"><img src="${p}" alt=""></button>`).join('')}</div>` : '';
  const hero = `<div class="detail-hero">${thumb(b)}<div><h2>${esc(title(b))}</h2><div class="meta">${esc(sub(b))}</div>
    <span class="badge off"><span class="dot c-${b.color || 'autre'}"></span>${COLORS[b.color] || 'Autre'}</span></div></div>${gallery}`;
  const wineKv = [
    ['Appellation', esc(b.appellation)], ['Région', esc([b.region, b.country].filter(Boolean).join(', '))],
    ['Cépages', esc(b.grapes), true], ['Prix', b.price ? esc(b.price) + ' €' : ''],
    ['À boire', b.drinkFrom || b.drinkUntil ? `${b.drinkFrom || '…'} – ${b.drinkUntil || '…'}` : ''],
  ];
  const ai = b.aiSummary ? `<div class="ai-note" style="margin:12px 0 0">${esc(b.aiSummary)}</div>` : '';
  if (b.status === 'cave') {
    return `${sheetHead('', '')}${hero}
      <span class="badge gold" style="margin:0 0 12px">${plural(items.length, 'bouteille')}${b.cellar ? ' · ' + esc(locLabel(b)) : ''}</span>
      ${kv([...wineKv, ['Précision', esc(b.position), true], ['Ajoutée le', esc(fmtDate(b.addedAt))], ['Notes', esc(b.notes), true]])}${ai}
      <div class="btns"><button class="btn" data-act="exit" data-id="${items[items.length - 1].id}">Sortir une bouteille de la cave</button></div>
      <div class="btns two" style="margin-top:8px"><button class="btn ghost" data-act="edit" data-ids="${ids}">Modifier / déplacer</button><button class="btn danger" data-act="delete" data-ids="${ids}">Supprimer</button></div>`;
  }
  if (b.status === 'sortie') {
    const e = b.exit || {};
    return `${sheetHead('', '')}${hero}
      <span class="badge ${e.drunk ? 'ok' : 'off'}" style="margin:0 0 12px">${e.drunk ? 'Bue' : 'Sortie · ' + (REASONS[e.reason] || '')} le ${esc(fmtDate(e.date))}</span>
      ${e.rating ? `<div class="stars" style="font-size:22px;margin-bottom:10px">${stars(e.rating)}</div>` : ''}
      ${kv([['Occasion', esc(e.occasion), true], ['Commentaires', esc(e.notes), true], ['Rangée dans', esc(locLabel(b, ', '))], ...wineKv])}${ai}
      <div class="btns two"><button class="btn ghost" data-act="exit" data-id="${b.id}">Modifier la sortie</button><button class="btn ghost" data-act="restore" data-id="${b.id}">Remettre en cave</button></div>
      <div class="btns"><button class="btn danger" data-act="delete" data-ids="${b.id}">Supprimer</button></div>`;
  }
  return `${sheetHead('', '')}${hero}
    <span class="badge gold" style="margin:0 0 12px">Dégustée le ${esc(fmtDate(b.tastedAt))}${b.place ? ' · ' + esc(b.place) : ''}</span>
    ${b.rating ? `<div class="stars" style="font-size:22px;margin-bottom:10px">${stars(b.rating)}</div>` : ''}
    ${kv([['Commentaires', esc(b.notes), true], ...wineKv])}${ai}
    <div class="btns"><button class="btn" data-act="to-cave" data-id="${b.id}">J’en achète — ajouter à ma cave</button></div>
    <div class="btns two" style="margin-top:8px"><button class="btn ghost" data-act="edit" data-ids="${b.id}">Modifier</button><button class="btn danger" data-act="delete" data-ids="${b.id}">Supprimer</button></div>`;
}

/* ---- sortie de cave ---- */
function exitForm(id) {
  const b = store.get(id);
  const e = b.exit || {};
  F = { id, date: e.date || today(), drunk: e.drunk ?? true, rating: e.rating || 0, reason: e.reason || 'offerte', occasion: e.occasion || '', notes: e.notes || '' };
  openSheet({ render: () => `${sheetHead(b.status === 'sortie' ? 'Modifier la sortie' : 'Sortir de la cave', esc(title(b)) + (b.vintage ? ' ' + b.vintage : ''))}
    <div class="field"><label>L’as-tu bue ?</label><div class="seg"><button type="button" class="${F.drunk ? 'on' : ''}" data-act="fset" data-k="drunk" data-v="1">Oui, bue 🍷</button><button type="button" class="${!F.drunk ? 'on' : ''}" data-act="fset" data-k="drunk" data-v="0">Non</button></div></div>
    <div class="field"><label>Date</label><input class="input" type="date" data-f="date" value="${esc(F.date)}"></div>
    ${F.drunk ? `
      <div class="field"><label>Ma note</label>${ratingHtml('rating', F.rating)}</div>
      <div class="field"><label>Occasion</label><input class="input" data-f="occasion" value="${esc(F.occasion)}" placeholder="Dîner avec…, anniversaire…"></div>
      <div class="field"><label>Commentaires de dégustation</label><textarea class="input" data-f="notes" placeholder="Nez, bouche, accord mets-vin…">${esc(F.notes)}</textarea></div>`
    : `
      <div class="field"><label>Raison</label><div class="colors">${Object.entries(REASONS).map(([k, l]) => `<button type="button" class="${F.reason === k ? 'on' : ''}" data-act="fset" data-k="reason" data-v="${k}">${l}</button>`).join('')}</div></div>
      <div class="field"><label>Commentaire</label><textarea class="input" data-f="notes" placeholder="Offerte à…">${esc(F.notes)}</textarea></div>`}
    <div class="btns"><button class="btn" data-act="save-exit">Valider</button></div>` });
}

/* ---- accord mets-vin ---- */
const P = { dish: '', busy: false, result: null };
const DISH_IDEAS = ['Côte de bœuf', 'Poisson grillé', 'Raclette', 'Sushis', 'Plateau de fromages', 'Poulet rôti', 'Curry', 'Dessert au chocolat'];
function openPair() {
  openSheet({ render: () => {
    const groups = new Map(aggregate(store.bottles().filter(b => b.status === 'cave')).map(g => [g.ids[0], g]));
    let res = '';
    if (P.busy) res = `<div class="empty" style="padding:30px 10px"><span class="spinner"></span> Claude parcourt ta cave…</div>`;
    else if (P.result) {
      const r = P.result;
      const fav = r.favorite && groups.has(r.favorite.bottle_id) ? r.favorite : null;
      const seen = new Set(fav ? [fav.bottle_id] : []);
      const good = (r.good || []).filter(p => groups.has(p.bottle_id) && !seen.has(p.bottle_id) && seen.add(p.bottle_id));
      const ready = good.filter(p => inWindow(groups.get(p.bottle_id).rep));
      const later = good.filter(p => !inWindow(groups.get(p.bottle_id).rep));
      const readyTag = b => b.drinkUntil && b.drinkUntil < YEAR ? 'À boire vite' : 'À boire maintenant';
      const item = (p, hl) => `<div class="pick ${hl ? 'pick-ready' : ''}">
          ${hl ? `<div class="pick-flag">🍷 ${readyTag(groups.get(p.bottle_id).rep)}</div>` : ''}
          ${caveCard(groups.get(p.bottle_id))}
          <p class="pick-why">${esc(p.reason)}</p></div>`;
      res = `${fav ? `<div class="section-t">Coup de cœur</div>
        <div class="pick pick-fav">
          <div class="pick-n">❤️ Mon coup de cœur${inWindow(groups.get(fav.bottle_id).rep) ? ' · ' + readyTag(groups.get(fav.bottle_id).rep).toLowerCase() : ''}</div>
          ${caveCard(groups.get(fav.bottle_id))}
          <p class="pick-why">${esc(fav.reason)}</p>
          ${r.serving ? `<p class="pick-serve">🌡️ ${esc(r.serving)}</p>` : ''}
        </div>` : '<div class="section-t">Aucune bouteille idéale</div>'}
        ${ready.length ? `<div class="section-t">Aussi très bien — à boire maintenant (${ready.length})</div>${ready.map(p => item(p, true)).join('')}` : ''}
        ${later.length ? `<div class="section-t">${ready.length ? 'Iraient bien aussi' : 'Aussi très bien'} (${later.length})</div>${later.map(p => item(p, false)).join('')}` : ''}
        ${r.advice ? `<div class="ai-note" style="margin-top:12px">${esc(r.advice)}</div>` : ''}`;
    }
    return `${sheetHead('Que boire avec ça ?', 'Décris ton repas, Claude choisit dans ta cave.')}
      <div class="field"><textarea class="input" data-p="dish" placeholder="Ex. : magret de canard aux cerises, purée de céleri" ${P.busy ? 'disabled' : ''}>${esc(P.dish)}</textarea></div>
      <div class="colors" style="margin-bottom:14px">${DISH_IDEAS.map(d => `<button type="button" data-act="pair-idea" data-v="${esc(d)}">${esc(d)}</button>`).join('')}</div>
      <button class="btn" data-act="pair-go" ${P.busy ? 'disabled' : ''}>${icon.fork} Trouver la bouteille</button>
      ${res}`;
  } });
}
async function runPair() {
  const dish = P.dish.trim();
  if (!dish) { toast('Décris ce que tu vas manger'); return; }
  if (!settings.apiKey) { toast('Ajoute ta clé API Claude dans Réglages'); return; }
  const groups = aggregate(store.bottles().filter(b => b.status === 'cave'));
  if (!groups.length) { toast('Ta cave est vide'); return; }
  const wines = groups.map(g => {
    const b = g.rep;
    return {
      id: g.ids[0], vin: b.name || null, producteur: b.producer || null, millesime: b.vintage || null,
      couleur: COLORS[b.color] || null, appellation: b.appellation || null, region: [b.region, b.country].filter(Boolean).join(', ') || null,
      cepages: b.grapes || null, a_boire: b.drinkFrom || b.drinkUntil ? `${b.drinkFrom || '?'}-${b.drinkUntil || '?'}` : null,
      quantite: g.ids.length, notes: b.notes || null,
    };
  });
  P.busy = true; P.result = null; renderSheet();
  try { P.result = await suggestPairing(dish, wines); }
  catch (e) { toast(e.message); }
  finally { P.busy = false; if (sheet) renderSheet(); }
}

/* ================= actions ================= */
async function guard(fn) { try { await fn(); } catch (e) { toast(e.message || String(e)); } }
const actions = {
  close: closeSheet,
  pair: () => openPair(),
  'pair-idea': el => { P.dish = P.dish.trim() ? P.dish.trim() + ', ' + el.dataset.v.toLowerCase() : el.dataset.v; P.result = null; renderSheet(); },
  'pair-go': () => runPair(),
  tab: el => switchTab(el.dataset.v),
  'add-cave': () => bottleForm('cave'),
  'add-degust': () => bottleForm('degust'),
  open: el => openDetail(el.dataset.ids.split(',')),
  cellar: el => { st.cave.cellar = el.dataset.v; st.cave.shelf = ''; render(); },
  shelf: el => {
    st.cave.shelf = st.cave.shelf === el.dataset.v ? '' : el.dataset.v; render();
  },
  'map-shelf': el => {
    const c = el.dataset.c, n = el.dataset.v;
    const same = st.cave.cellar === c && st.cave.shelf === n;
    st.cave.cellar = same && st.cave.shelf ? st.cave.cellar : c;
    st.cave.shelf = same ? '' : n;
    render();
    if (!same) $('#results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  set: el => { const [v, k] = el.dataset.k.split('.'); st[v][k] = el.dataset.v; render(); },
  'toggle-degust': () => { st.bues.degust = !st.bues.degust; render(); },
  fset: el => {
    const k = el.dataset.k; F[k] = k === 'drunk' ? el.dataset.v === '1' : el.dataset.v;
    F.locked?.add(k);
    if (k === 'cellar' && toInt(F.shelf) > (unitOf(F.cellar)?.shelves || 0)) F.shelf = 1;
    renderSheet();
  },
  'unit-add': () => guard(async () => {
    const list = units();
    await store.saveLayout([...list, { id: 'u' + store.uid().slice(0, 8), name: `Emplacement ${list.length + 1}`, shelves: 6 }]);
    render(); toast('Emplacement ajouté — renomme-le');
  }),
  'unit-del': el => guard(async () => {
    const id = el.dataset.id;
    const n = store.bottles().filter(b => b.status === 'cave' && b.cellar === id).length;
    if (n) { toast(`Il contient ${plural(n, 'bouteille')} : déplace-les d\u2019abord`); return; }
    if (units().length <= 1) { toast('Il faut au moins un emplacement'); return; }
    if (!confirm(`Supprimer « ${unitName(id)} » ?`)) return;
    await store.saveLayout(units().filter(u => u.id !== id)); render();
  }),
  rate: el => { const n = +el.dataset.v; F[el.dataset.k] = F[el.dataset.k] === n ? 0 : n; renderSheet(); },
  step: el => {
    const k = el.dataset.k, d = +el.dataset.d;
    if (k.startsWith('u-')) {
      const id = k.slice(2);
      guard(async () => { await store.saveLayout(units().map(u => u.id === id ? { ...u, shelves: Math.max(1, Math.min(40, (u.shelves || 0) + d)) } : u)); render(); });
      return;
    }
    const f = k.slice(2);
    F[f] = Math.max(1, (toInt(F[f]) || 0) + d);
    renderSheet();
  },
  scan: () => { const i = $('#photo-input'); i.value = ''; i.click(); },
  gallery: () => { const i = $('#gallery-input'); i.value = ''; i.click(); },
  rescan: () => runScan(),
  'photo-del': el => {
    F.photos.splice(+el.dataset.i, 1);
    if (F.scanning) { if (F.photos.length) return runScan(); F.abort?.abort(); F.scanRun++; F.scanning = false; }
    renderSheet();
  },
  zoom: el => {
    const d = document.createElement('button');
    d.className = 'zoom'; d.setAttribute('aria-label', 'Fermer la photo');
    d.append(el.querySelector('img').cloneNode()); d.onclick = () => d.remove();
    document.body.append(d);
  },
  'save-bottle': () => guard(saveBottle),
  edit: el => {
    const ids = el.dataset.ids.split(',');
    const b = store.get(ids[0]);
    const base = {};
    [...WINE_FIELDS, 'cellar', 'shelf', 'position', 'notes', 'tastedAt', 'place', 'rating'].forEach(k => { if (b[k] !== undefined && b[k] !== null) base[k] = b[k]; });
    if (b.status === 'degust') bottleForm('degust', { ...base, id: b.id });
    else bottleForm('cave', base, ids);
  },
  delete: el => guard(async () => {
    const ids = el.dataset.ids.split(',');
    if (!confirm(ids.length > 1 ? `Supprimer ces ${ids.length} bouteilles ?` : 'Supprimer cette bouteille ?')) return;
    await store.remove(ids); closeSheet(); toast('Supprimé');
  }),
  exit: el => exitForm(el.dataset.id),
  'save-exit': () => guard(async () => {
    const b = store.get(F.id);
    const exit = { date: F.date || today(), drunk: F.drunk, rating: F.drunk ? F.rating : 0, reason: F.drunk ? null : F.reason, occasion: F.drunk ? F.occasion.trim() : '', notes: F.notes.trim() };
    await store.save({ ...b, status: 'sortie', exit });
    closeSheet();
    toast(F?.drunk ?? exit.drunk ? 'Santé ! 🍷 Ajoutée aux bouteilles bues' : 'Bouteille sortie de la cave');
  }),
  restore: el => guard(async () => {
    const b = store.get(el.dataset.id);
    await store.save({ ...b, status: 'cave', exit: null });
    closeSheet(); toast('Remise en cave');
  }),
  'to-cave': el => {
    const b = store.get(el.dataset.id);
    const base = {};
    WINE_FIELDS.forEach(k => { if (b[k] !== undefined && b[k] !== null) base[k] = b[k]; });
    bottleForm('cave', base);
  },
  // réglages
  'test-key': () => guard(async () => {
    const s = $('#key-status'); s.className = 'status'; s.innerHTML = '<span class="spinner"></span>Test en cours…';
    try { const m = await testKey(); s.className = 'status ok'; s.textContent = `Clé valide ✓ (${m})`; }
    catch (e) { s.className = 'status err'; s.textContent = e.message; }
  }),
  'cloud-connect': () => guard(async () => {
    if (!settings.sbUrl || !settings.sbKey) { toast('Remplis l’URL et la clé'); return; }
    await store.reconfigureCloud(); render();
    toast(status.cloud && !status.error ? 'Cloud connecté' : status.error || 'Échec');
  }),
  'cloud-reset': () => guard(async () => { saveSettings({ sbUrl: '', sbKey: '' }); await store.reconfigureCloud(); render(); }),
  'auth-mode': el => { auth.mode = el.dataset.v; auth.email = ($('#auth-email')?.value || auth.email).trim(); auth.info = ''; render(); },
  'auth-go': async () => {
    auth.email = ($('#auth-email')?.value || '').trim();
    const pw = $('#auth-pw')?.value || '';
    if (!/^\S+@\S+\.\S+$/.test(auth.email)) { toast('Email invalide'); return; }
    if (pw.length < 6) { toast('Mot de passe : 6 caractères minimum'); return; }
    auth.busy = true; render();
    try {
      if (auth.mode === 'signup') {
        const ok = await store.signUp(auth.email, pw);
        if (ok) toast('Compte créé ✓');
        else { auth.mode = 'signin'; auth.info = 'Compte créé. Clique sur le lien de confirmation reçu par email, puis connecte-toi ici.'; }
      } else {
        await store.signIn(auth.email, pw); toast('Connecté ✓');
      }
    } catch (e) {
      const m = e.message || String(e);
      toast(/invalid login/i.test(m) ? 'Email ou mot de passe incorrect'
        : /already registered|already exists/i.test(m) ? 'Ce compte existe déjà : connecte-toi'
        : /not confirmed/i.test(m) ? 'Confirme d\u2019abord ton email (lien reçu)'
        : /rate limit/i.test(m) ? 'Trop de tentatives, réessaie dans quelques minutes'
        : m);
    } finally { auth.busy = false; render(); }
  },
  signout: () => guard(async () => { if (confirm('Se déconnecter ? Les bouteilles restent dans le cloud.')) { await store.signOut(); render(); } }),
  'cave-create': () => guard(async () => { await store.createCave($('#cave-name')?.value || 'Ma cave'); toast('Cave créée ✓'); render(); }),
  'cave-join': () => guard(async () => {
    const code = $('#cave-code')?.value || '';
    if (!code.trim()) { toast('Entre le code d’invitation'); return; }
    await store.joinCave(code); toast('Bienvenue dans la cave ✓'); render();
  }),
  'cave-new': () => openSheet({ render: () => `${sheetHead('Autre cave')}
    <div class="field"><label>Créer une nouvelle cave</label><input class="input" id="cave-name" placeholder="Cave de la maison de campagne"></div>
    <button class="btn" data-act="cave-create-sheet">Créer</button>
    <div class="section-t">ou rejoindre</div>
    <div class="field"><label>Code d’invitation</label><input class="input" id="cave-code" placeholder="AB12CD34" style="text-transform:uppercase"></div>
    <button class="btn ghost" data-act="cave-join-sheet">Rejoindre</button>` }),
  'cave-create-sheet': () => guard(async () => { await store.createCave($('#cave-name')?.value || 'Ma cave'); closeSheet(); toast('Cave créée ✓'); render(); }),
  'cave-join-sheet': () => guard(async () => { await store.joinCave($('#cave-code')?.value || ''); closeSheet(); toast('Cave rejointe ✓'); render(); }),
  'cave-rename': () => guard(async () => { const n = $('#cave-rename').value.trim(); if (n) { await store.renameCave(n); toast('Renommée'); } }),
  'cave-leave': () => guard(async () => {
    if (!confirm(`Quitter « ${status.cave.name} » ? Tu n’y auras plus accès sans le code d’invitation.`)) return;
    await store.leaveCave(); render();
  }),
  share: () => {
    const code = status.cave.invite_code;
    const text = `Rejoins ma cave « ${status.cave.name} » dans l’app Ma Cave : ${location.origin + location.pathname}\nCode d’invitation : ${code}`;
    if (navigator.share) navigator.share({ title: 'Ma Cave', text }).catch(() => {});
    else navigator.clipboard?.writeText(text).then(() => toast('Invitation copiée'), () => toast(code));
  },
  sync: () => guard(async () => { await store.sync(); toast(status.error || 'Synchronisé ✓'); }),
  export: () => {
    const data = { app: 'ma-cave', version: 1, exportedAt: new Date().toISOString(), bottles: store.bottles().map(b => { const c = { ...b }; delete c._dirty; delete c.caveId; return c; }) };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `ma-cave-${today()}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  import: () => { const i = $('#import-input'); i.value = ''; i.click(); },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && actions[el.dataset.act]) { e.preventDefault(); actions[el.dataset.act](el, e); }
});
let vintageT;
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.p) P[t.dataset.p] = t.value;
  else if (t.dataset.f && F) {
    F[t.dataset.f] = t.value; F.locked?.add(t.dataset.f);
    if (t.dataset.f === 'vintage') { clearTimeout(vintageT); if (/^\d{4}$/.test(t.value.trim())) vintageT = setTimeout(refreshWindow, 700); }
  }
  else if (t.dataset.q) { st[t.dataset.q].q = t.value; renderResults(); }
  else if (t.dataset.stepInput) {
    const k = t.dataset.stepInput;
    if (!k.startsWith('u-') && F) F[k.slice(2)] = t.value;
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.f === 'vintage') refreshWindow();
  if (t.dataset.s) {
    saveSettings({ [t.dataset.s]: t.value.trim() });
    if (t.dataset.s === 'apiKey' || t.dataset.s === 'model') toast('Enregistré');
  }
  if (t.dataset.unitName !== undefined) {
    const name = t.value.trim();
    if (name) guard(async () => { await store.saveLayout(units().map(u => u.id === t.dataset.unitName ? { ...u, name } : u)); toast('Renommé'); });
  }
  if (t.dataset.stepInput?.startsWith('u-')) {
    const id = t.dataset.stepInput.slice(2), n = toInt(t.value);
    if (n) guard(async () => { await store.saveLayout(units().map(u => u.id === id ? { ...u, shelves: Math.max(1, Math.min(40, n)) } : u)); });
  }
  if (t.dataset.actChange === 'cave-select') guard(async () => { await store.selectCave(t.value); render(); });
});
['#photo-input', '#gallery-input'].forEach(s => $(s).addEventListener('change', e => addPhotos([...e.target.files])));
$('#import-input').addEventListener('change', e => guard(async () => {
  const f = e.target.files[0]; if (!f) return;
  const data = JSON.parse(await f.text());
  const list = Array.isArray(data) ? data : data.bottles;
  if (!Array.isArray(list)) throw new Error('Fichier non reconnu');
  if (!confirm(`Importer ${list.length} bouteilles dans la cave actuelle ?`)) return;
  await store.importBottles(list); toast(`${list.length} bouteilles importées`);
}));
function switchTab(t) {
  if (t === 'add') { addChoice(); return; }
  st.tab = t; window.scrollTo(0, 0); render();
}
document.querySelectorAll('.tabbar [data-tab]').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

/* ================= démarrage ================= */
render();
store.init(scheduleRender).then(render).catch(e => toast('Erreur de stockage : ' + e.message));
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // Mise à jour automatique : on vérifie à chaque retour dans l'app, et on recharge quand une nouvelle version est prête.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    if (!sheet) location.reload(); else toast('Nouvelle version installée — elle s\u2019appliquera à la prochaine ouverture');
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}
