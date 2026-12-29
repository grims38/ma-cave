// Stockage : cache local (IndexedDB, marche hors-ligne) + synchro cloud Supabase.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const SUPABASE_SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
const LOCAL = 'local';

/* ---------- réglages de l'appareil ---------- */
const SETTINGS_KEY = 'macave.settings';
const defaults = { apiKey: '', model: 'claude-opus-5-5', shelves: { gauche: 8, droite: 8 }, sbUrl: '', sbKey: '', caveId: '' };
export const settings = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch {}
  return { ...defaults, ...s, shelves: { ...defaults.shelves, ...(s.shelves || {}) } };
})();
export function saveSettings(patch = {}) {
  Object.assign(settings, patch);
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}
export const cloudConfig = () => ({
  url: (settings.sbUrl || SUPABASE_URL || '').trim(),
  key: (settings.sbKey || SUPABASE_ANON_KEY || '').trim(),
  fromFile: !!(SUPABASE_URL && SUPABASE_ANON_KEY),
});

/* ---------- IndexedDB ---------- */
let dbp;
function idb() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('ma-cave', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('bottles')) d.createObjectStore('bottles', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(storeName, mode, fn) {
  const d = await idb();
  return new Promise((res, rej) => {
    const t = d.transaction(storeName, mode);
    const req = fn(t.objectStore(storeName));
    t.oncomplete = () => res(req && 'result' in req ? req.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
const idbAll = () => tx('bottles', 'readonly', s => s.getAll());
const idbPut = arr => tx('bottles', 'readwrite', s => { arr.forEach(b => s.put(b)); });
const idbDel = ids => tx('bottles', 'readwrite', s => { ids.forEach(id => s.delete(id)); });
const metaGet = k => tx('meta', 'readonly', s => s.get(k));
const metaSet = (k, v) => tx('meta', 'readwrite', s => { s.put(v, k); });

/* ---------- état ---------- */
const all = new Map();          // id -> bouteille (toutes caves confondues)
let sb = null;                  // client Supabase
let channel = null;
let listener = () => {};
export const status = {
  cloud: false,                 // Supabase configuré
  user: null,                   // utilisateur connecté
  caves: [],                    // caves accessibles
  cave: null,                   // cave courante
  syncing: false,
  pending: 0,                   // modifs pas encore envoyées
  error: '',
  online: navigator.onLine,
};
const emit = () => { status.pending = [...all.values()].filter(b => b._dirty).length; listener(); };
const currentCaveId = () => (status.user && status.cave ? status.cave.id : LOCAL);

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

/* ---------- API bouteilles ---------- */
export function bottles() {
  const c = currentCaveId();
  return [...all.values()].filter(b => b.caveId === c && !b.deleted && b.status !== 'layout');
}

/* ---------- emplacements (caves physiques + étagères), partagés avec la cave ---------- */
const layoutId = () => 'layout-' + currentCaveId();
export function layout() {
  const r = all.get(layoutId());
  if (r && !r.deleted && Array.isArray(r.units) && r.units.length) return r.units;
  return [
    { id: 'gauche', name: 'Cave de gauche', shelves: settings.shelves.gauche || 8 },
    { id: 'droite', name: 'Cave de droite', shelves: settings.shelves.droite || 8 },
  ];
}
export async function saveLayout(units) {
  const cur = all.get(layoutId());
  await save({ ...(cur || {}), id: layoutId(), status: 'layout', units });
}
export function get(id) { return all.get(id); }

export async function save(list) {
  list = Array.isArray(list) ? list : [list];
  const now = new Date().toISOString();
  const c = currentCaveId();
  const out = list.map(b => {
    const caveId = b.caveId || c;
    return { ...b, caveId, updatedAt: now, _dirty: caveId !== LOCAL };
  });
  out.forEach(b => all.set(b.id, b));
  await idbPut(out);
  emit();
  push();
  return out;
}
export async function remove(ids) {
  const list = ids.map(id => all.get(id)).filter(Boolean).map(b => ({ ...b, deleted: true }));
  if (currentCaveId() === LOCAL) {
    list.forEach(b => all.delete(b.id));
    await idbDel(ids);
    emit();
    return;
  }
  await save(list);
}
export async function importBottles(list) {
  const c = currentCaveId();
  await save(list.filter(b => b.status !== 'layout').map(b => ({ ...b, caveId: c, _dirty: undefined })));
}

/* ---------- cloud ---------- */
export async function init(onChange) {
  listener = onChange;
  try { navigator.storage?.persist?.(); } catch {}
  (await idbAll()).forEach(b => all.set(b.id, b));
  emit();
  addEventListener('online', () => { status.online = true; emit(); sync(); });
  addEventListener('offline', () => { status.online = false; emit(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  await connectCloud();
}

export async function connectCloud() {
  const { url, key } = cloudConfig();
  status.cloud = !!(url && key);
  if (!status.cloud) { emit(); return; }
  try {
    const { createClient } = await import(SUPABASE_SDK);
    sb = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    const { data } = await sb.auth.getSession();
    status.user = data.session?.user || null;
    sb.auth.onAuthStateChange((_e, session) => {
      const was = status.user?.id;
      status.user = session?.user || null;
      if (status.user?.id !== was) afterLogin();
      else emit();
    });
    await afterLogin();
  } catch (e) {
    status.error = 'Cloud injoignable : ' + (e.message || e);
    emit();
  }
}

async function afterLogin() {
  if (!status.user) { status.caves = []; status.cave = null; unsubscribe(); emit(); return; }
  await refreshCaves();
  const pick = status.caves.find(c => c.id === settings.caveId) || status.caves[0] || null;
  await selectCave(pick?.id || null);
}

export async function refreshCaves() {
  if (!sb || !status.user) return;
  const { data, error } = await sb.from('caves').select('id,name,invite_code,created_by,cave_members(user_id,email,role)').order('created_at');
  if (error) { status.error = error.message; emit(); return; }
  status.caves = data || [];
  if (status.cave) status.cave = status.caves.find(c => c.id === status.cave.id) || null;
  emit();
}

export async function selectCave(id) {
  unsubscribe();
  status.cave = status.caves.find(c => c.id === id) || null;
  saveSettings({ caveId: status.cave?.id || '' });
  if (status.cave) {
    // Les bouteilles créées avant la connexion rejoignent la cave cloud
    const orphans = [...all.values()].filter(b => b.caveId === LOCAL && !b.deleted && b.status !== 'layout');
    if (orphans.length) {
      const moved = orphans.map(b => ({ ...b, caveId: status.cave.id, _dirty: true }));
      moved.forEach(b => all.set(b.id, b));
      await idbPut(moved);
    }
    subscribe();
    await sync();
  }
  emit();
}

export async function sync() {
  if (!sb || !status.user || !status.cave || !navigator.onLine || status.syncing) return;
  status.syncing = true; status.error = ''; emit();
  try { await push(true); await pull(); }
  catch (e) { status.error = e.message || String(e); }
  status.syncing = false; emit();
}

const photoSize = b => 1000 + (b.photo || '').length + (b.morePhotos || []).reduce((s, p) => s + p.length, 0);
let pushing = false;
async function push(force) {
  if (!sb || !status.user || !status.cave || !navigator.onLine) return;
  if (pushing && !force) return;
  pushing = true;
  try {
    const dirty = [...all.values()].filter(b => b._dirty && b.caveId === status.cave.id);
    for (let i = 0; i < dirty.length;) {
      // au plus 50 bouteilles et environ 2 Mo par envoi
      const chunk = [];
      for (let size = 0; i < dirty.length && chunk.length < 50; i++) {
        const n = photoSize(dirty[i]);
        if (chunk.length && size + n > 2e6) break;
        chunk.push(dirty[i]); size += n;
      }
      const rows = chunk.map(b => ({ id: b.id, cave_id: b.caveId, deleted: !!b.deleted, data: clean(b) }));
      const { error } = await sb.from('bottles').upsert(rows);
      if (error) throw error;
      const done = [];
      chunk.forEach(b => {
        const cur = all.get(b.id);
        if (cur && cur.updatedAt === b.updatedAt) { const c = { ...cur }; delete c._dirty; all.set(c.id, c); done.push(c); }
      });
      await idbPut(done);
    }
    status.error = '';
  } catch (e) {
    status.error = 'Envoi impossible : ' + (e.message || e);
  } finally { pushing = false; emit(); }
}

async function pull() {
  const caveId = status.cave.id;
  const key = 'lastSync:' + caveId;
  let since = (await metaGet(key)) || '1970-01-01T00:00:00Z';
  for (;;) {
    const { data, error } = await sb.from('bottles').select('id,data,deleted,updated_at')
      .eq('cave_id', caveId).gt('updated_at', since).order('updated_at').limit(50);
    if (error) throw error;
    if (!data.length) break;
    await applyRemote(data, caveId);
    since = data[data.length - 1].updated_at;
    await metaSet(key, since);
    if (data.length < 50) break;
  }
}

async function applyRemote(rows, caveId) {
  const put = [], del = [];
  for (const r of rows) {
    const local = all.get(r.id);
    const remote = { ...r.data, id: r.id, caveId, deleted: r.deleted };
    if (local?._dirty && (local.updatedAt || '') > (remote.updatedAt || '')) continue; // ma version locale est plus récente
    if (r.deleted) { all.delete(r.id); del.push(r.id); }
    else { all.set(r.id, remote); put.push(remote); }
  }
  if (put.length) await idbPut(put);
  if (del.length) await idbDel(del);
  if (put.length || del.length) emit();
}

function subscribe() {
  if (!sb || !status.cave) return;
  const caveId = status.cave.id;
  channel = sb.channel('bottles:' + caveId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bottles', filter: 'cave_id=eq.' + caveId }, p => {
      if (p.new && p.new.id) applyRemote([p.new], caveId);
    })
    .subscribe();
}
function unsubscribe() { if (channel && sb) sb.removeChannel(channel); channel = null; }

function clean(b) { const c = { ...b }; delete c._dirty; delete c.caveId; delete c.deleted; return c; }

/* ---------- compte et partage ---------- */
function need() { if (!sb) throw new Error('Cloud non configuré'); }
export async function sendCode(email) {
  need();
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) throw error;
}
export async function verifyCode(email, token) {
  need();
  const { error } = await sb.auth.verifyOtp({ email, token: token.trim(), type: 'email' });
  if (error) throw error;
}
export async function signUp(email, password) {
  need();
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) throw error;
  return !!data.session; // false = confirmation par email requise
}
export async function signIn(email, password) {
  need();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
}
export async function signOut() { need(); unsubscribe(); await sb.auth.signOut(); }
export async function createCave(name) {
  need();
  const { data, error } = await sb.rpc('create_cave', { cave_name: name });
  if (error) throw error;
  await refreshCaves(); await selectCave(data.id);
}
export async function joinCave(code) {
  need();
  const { data, error } = await sb.rpc('join_cave', { code });
  if (error) throw error;
  await refreshCaves(); await selectCave(data.id);
}
export async function renameCave(name) {
  need();
  const { error } = await sb.from('caves').update({ name }).eq('id', status.cave.id);
  if (error) throw error;
  await refreshCaves();
}
export async function leaveCave() {
  need();
  const id = status.cave.id;
  const { error } = await sb.from('cave_members').delete().eq('cave_id', id).eq('user_id', status.user.id);
  if (error) throw error;
  const mine = [...all.values()].filter(b => b.caveId === id).map(b => b.id);
  mine.forEach(i => all.delete(i));
  await idbDel(mine);
  await refreshCaves();
  await selectCave(status.caves[0]?.id || null);
}
export async function reconfigureCloud() {
  unsubscribe(); sb = null; status.user = null; status.caves = []; status.cave = null;
  await connectCloud();
}
