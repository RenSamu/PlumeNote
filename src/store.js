// État de l'application en mémoire + persistance IndexedDB.
import { db } from './db.js';
import {
  titleOf, snippetOf, plainText, extractTags, parseTasks, ymd, longDay, parseYmd, dueDate,
  advanceLine, setDueOnLine, clearDueOnLine, timeStr, addDays, startOfDay, dueLabel, normKey, extractLinks, wikiSpans, stripInline, parseProps, normalizeDates, spokenTask,
} from './md.js';

const TRASH_DAYS = 30;
const DEFAULT_SETTINGS = {
  openOnNew: false,
  reminderTime: '09:00',
  morningOn: true,
  morningTime: '07:30',
  reviewOn: true,
  reviewTime: '18:00',
  lastReview: null,
  sort: 'updated',
};

export const state = {
  notes: new Map(),
  folders: new Map(),
  atts: new Map(),
  drafts: new Map(),
  settings: { ...DEFAULT_SETTINGS },
  deviceId: null,
  ready: false,
};

// ——— Événements ———
const subs = new Set();
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
function emit(evt) { subs.forEach((fn) => fn(evt)); }

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

// ——— Dérivation ———
function derive(n) {
  n.title = titleOf(n.body);
  n.snippet = snippetOf(n.body);
  n.tags = extractTags(n.body);
  n._s = (n.title + '\n' + plainText(n.body)).toLowerCase();
  n._key = normKey(n.title);
  n._links = extractLinks(n.body);
  n.props = parseProps(n.body);
  n._tasks = null;
}

function serialize(n) {
  const { id, body, title, snippet, tags, folderId, pinned, kind, date, createdAt, updatedAt, deletedAt, rv } = n;
  return { id, body, title, snippet, tags, folderId, pinned, kind, date, createdAt, updatedAt, deletedAt, rv };
}

// ——— Initialisation ———
export async function init() {
  const [notes, folders, atts, meta] = await Promise.all([
    db.getAll('notes'), db.getAll('folders'), db.getAll('attachments'), db.getAll('meta'),
  ]);
  const metaMap = new Map(meta.map((m) => [m.key, m.value]));
  state.deviceId = metaMap.get('deviceId');
  if (!state.deviceId) { state.deviceId = uid(); await db.put('meta', { key: 'deviceId', value: state.deviceId }); }
  state.settings = { ...DEFAULT_SETTINGS, ...(metaMap.get('settings') || {}) };

  folders.forEach((f) => { if (!f.deletedAt) state.folders.set(f.id, f); });
  atts.forEach((a) => state.atts.set(a.id, a));

  const limit = Date.now() - TRASH_DAYS * 86400000;
  const purge = [];
  for (const n of notes) {
    if (n.deletedAt && n.deletedAt < limit) { purge.push(n.id); continue; }
    derive(n);
    state.notes.set(n.id, n);
  }
  if (purge.length) await purgeIds(purge);
  state.ready = true;
  emit({ type: 'ready' });
}

let syncEnabled = false;
export function setSyncEnabled(v) { syncEnabled = !!v; }

async function addPurged(entries) {
  if (!entries.length) return;
  const cur = (await db.get('meta', 'purged'))?.value || [];
  await db.put('meta', { key: 'purged', value: cur.concat(entries) });
}

async function purgeIds(ids, { record = true } = {}) {
  const attIds = [...state.atts.values()].filter((a) => ids.includes(a.noteId)).map((a) => a.id);
  if (record && syncEnabled) await addPurged([...ids.map((id) => ({ t: 'notes', id })), ...attIds.map((id) => ({ t: 'attachments', id }))]);
  for (const id of ids) { clearTimeout(timers.get(id)); timers.delete(id); }
  await db.delMany('notes', ids);
  try { for (const id of ids) { const vs = await db.versionsOf(id); if (vs.length) await db.delMany('versions', vs.map((v) => v.id)); } } catch {}
  if (attIds.length) { await db.deleteAttachments(attIds); attIds.forEach((i) => { state.atts.delete(i); revoke(i); }); }
  ids.forEach((i) => state.notes.delete(i));
}

// ——— Réglages ———
export function setSetting(key, value) {
  state.settings[key] = value;
  db.put('meta', { key: 'settings', value: { ...state.settings } });
  emit({ type: 'settings' });
}

// ——— Notes ———
const timers = new Map();

function persistSoon(note) {
  clearTimeout(timers.get(note.id));
  timers.set(note.id, setTimeout(() => { timers.delete(note.id); db.put('notes', serialize(note)); }, 350));
}

export function flush() {
  for (const [id, t] of timers) {
    clearTimeout(t);
    const n = state.notes.get(id);
    if (n) db.put('notes', serialize(n));
  }
  timers.clear();
}

export function getNote(id) { return state.notes.get(id) || state.drafts.get(id) || null; }

export function createDraft({ folderId = null, body = '', kind = 'note', date = null, id = null } = {}) {
  const now = Date.now();
  const n = { id: id || uid(), body, folderId, pinned: false, kind, date, createdAt: now, updatedAt: now, deletedAt: null };
  derive(n);
  state.drafts.set(n.id, n);
  return n;
}

/** Vide, ou simple modèle de fiche (titre et symboles ☎ ✉ sans texte). */
const isBlank = (n) => !n.body.trim() || (n.kind === 'person' && n.body.replace(/[#☎✉\s]/g, '') === '');

export function discardIfEmpty(id) {
  const d = state.drafts.get(id);
  if (d && isBlank(d)) state.drafts.delete(id);
}

/** source : 'editor' (frappe) ou autre (ex. case cochée depuis la vue Tâches). */
export function setBody(id, body, source = 'editor') {
  const n = getNote(id);
  if (!n || n.body === body) return;
  n.body = body;
  n.updatedAt = Date.now();
  derive(n);
  if (state.drafts.has(id)) {
    if (isBlank(n)) return;
    state.drafts.delete(id);
    state.notes.set(id, n);
    db.put('notes', serialize(n));
    emit({ type: 'notes', id, source });
    return;
  }
  persistSoon(n);
  emit({ type: 'body', id, source });
}

function touch(n, patch) {
  Object.assign(n, patch, { updatedAt: Date.now() });
  if (!state.drafts.has(n.id)) db.put('notes', serialize(n));
}

export function togglePin(id) { const n = getNote(id); if (n) { touch(n, { pinned: !n.pinned }); emit({ type: 'notes', id }); } }
export function moveToFolder(id, folderId) { const n = getNote(id); if (n) { touch(n, { folderId }); emit({ type: 'notes', id }); } }

export function trashNote(id) {
  const n = state.notes.get(id);
  if (!n) { state.drafts.delete(id); emit({ type: 'notes', id }); return; }
  touch(n, { deletedAt: Date.now() });
  emit({ type: 'notes', id });
}
export function restoreNote(id) { const n = state.notes.get(id); if (n) { touch(n, { deletedAt: null }); emit({ type: 'notes', id }); } }
export async function deleteForever(id) { await purgeIds([id]); emit({ type: 'notes', id }); }
export async function emptyTrash() {
  const ids = [...state.notes.values()].filter((n) => n.deletedAt).map((n) => n.id);
  await purgeIds(ids);
  emit({ type: 'notes' });
}

export function dailyFor(dateStr, { create = true } = {}) {
  for (const n of state.notes.values()) if (!n.deletedAt && n.kind === 'daily' && n.date === dateStr) return n;
  for (const n of state.drafts.values()) if (n.kind === 'daily' && n.date === dateStr) return n;
  if (!create) return null;
  const d = createDraft({ kind: 'daily', date: dateStr, body: `# ${longDay(parseYmd(dateStr))}\n\n` });
  return d;
}

/** Tâches ouvertes de la veille (ou du dernier journal précédent). */
export function openTasksBefore(dateStr) {
  const prev = [...state.notes.values()]
    .filter((n) => !n.deletedAt && n.kind === 'daily' && n.date < dateStr)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (!prev) return null;
  const tasks = tasksOf(prev).filter((t) => !t.done);
  return tasks.length ? { note: prev, tasks } : null;
}

// ——— Dossiers ———
export function createFolder(name) {
  const f = { id: uid(), name: name.trim() || 'Sans titre', createdAt: Date.now(), updatedAt: Date.now(), deletedAt: null };
  state.folders.set(f.id, f);
  db.put('folders', f);
  emit({ type: 'folders' });
  return f;
}
export function renameFolder(id, name) {
  const f = state.folders.get(id); if (!f || !name.trim()) return;
  f.name = name.trim(); f.updatedAt = Date.now(); db.put('folders', f); emit({ type: 'folders' });
}
export function deleteFolder(id) {
  const f = state.folders.get(id); if (!f) return;
  for (const n of state.notes.values()) if (n.folderId === id) touch(n, { folderId: null });
  f.deletedAt = Date.now(); f.updatedAt = f.deletedAt;
  state.folders.delete(id);
  db.put('folders', f);
  emit({ type: 'folders' }); emit({ type: 'notes' });
}
export const foldersList = () => [...state.folders.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));

// ——— Requêtes ———
export function liveNotes() { return [...state.notes.values()].filter((n) => !n.deletedAt); }

/** Les éléments de la boîte de réception et les fiches de personnes ont leur propre rubrique. */
export const DATA_KIND = new Set(['shopping', 'budget', 'health']);
const apart = (n) => n.kind === 'inbox' || n.kind === 'person' || n.kind === 'habit' || n.kind === 'template' || n.kind === 'shopping' || n.kind === 'budget' || n.kind === 'health';

export function query({ view = 'all', folderId = null, tag = null, text = '' } = {}) {
  let list;
  if (view === 'trash') list = [...state.notes.values()].filter((n) => n.deletedAt);
  else if (view === 'journal') list = liveNotes().filter((n) => n.kind === 'daily');
  else if (view === 'inbox') list = liveNotes().filter((n) => n.kind === 'inbox');
  else if (view === 'people') list = liveNotes().filter((n) => n.kind === 'person');
  else if (view === 'habits') list = liveNotes().filter((n) => n.kind === 'habit');
  else if (view === 'templates') list = liveNotes().filter((n) => n.kind === 'template');
  else {
    list = liveNotes().filter((n) => !apart(n));
    if (view === 'folder') list = list.filter((n) => n.folderId === folderId);
    if (view === 'tag') list = list.filter((n) => n.tags.includes(tag));
  }
  const terms = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) list = list.filter((n) => terms.every((t) => n._s.includes(t)));
  const sort = state.settings.sort;
  const cmp = {
    updated: (a, b) => b.updatedAt - a.updatedAt,
    created: (a, b) => b.createdAt - a.createdAt,
    title: (a, b) => a.title.localeCompare(b.title, 'fr'),
  }[sort] || ((a, b) => b.updatedAt - a.updatedAt);
  if (view === 'journal') list.sort((a, b) => (a.date < b.date ? 1 : -1));
  else if (view === 'trash') list.sort((a, b) => b.deletedAt - a.deletedAt);
  else if (view === 'people') list.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  else if (view === 'inbox') list.sort((a, b) => b.createdAt - a.createdAt);
  else list.sort((a, b) => (b.pinned - a.pinned) || cmp(a, b));
  return list;
}

export function searchAll(text, limit = 12) {
  const terms = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored = [];
  for (const n of liveNotes()) {
    if (!terms.every((t) => n._s.includes(t))) continue;
    const t = n.title.toLowerCase();
    let score = 0;
    for (const term of terms) { if (t.startsWith(term)) score += 4; else if (t.includes(term)) score += 3; else score += 1; }
    scored.push([score + (n.pinned ? 0.5 : 0) + n.updatedAt / 1e14, n]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map((x) => x[1]);
}

export function counts() {
  const live = liveNotes();
  const byFolder = new Map(); const byTag = new Map();
  let inbox = 0, people = 0;
  for (const n of live) {
    if (n.kind === 'inbox') inbox++;
    if (n.kind === 'person') people++;
    if (apart(n)) continue;
    if (n.folderId) byFolder.set(n.folderId, (byFolder.get(n.folderId) || 0) + 1);
    for (const t of n.tags) byTag.set(t, (byTag.get(t) || 0) + 1);
  }
  const trash = [...state.notes.values()].filter((n) => n.deletedAt).length;
  return { all: live.filter((n) => !apart(n)).length, byFolder, byTag, trash, inbox, people };
}

// ——— Liens entre notes ———

/** Note dont le titre correspond à `title` (sans tenir compte des accents ni de la casse), ou null. */
export function resolveTitle(title, { except = null } = {}) {
  const key = normKey(title);
  if (!key) return null;
  let best = null;
  for (const n of liveNotes()) {
    if (n.id === except || n._key !== key) continue;
    if (!best || n.updatedAt > best.updatedAt) best = n;
  }
  return best;
}

/** Notes qui contiennent un lien [[…]] vers la note `id`, avec la ligne où le lien apparaît. */
export function backlinks(id) {
  const me = getNote(id);
  if (!me || !me._key) return [];
  const out = [];
  for (const n of liveNotes()) {
    if (n.id === id || !n._links.includes(me._key)) continue;
    let line = '';
    for (const raw of n.body.split('\n')) {
      if (wikiSpans(raw).some((w) => normKey(w.title) === me._key)) { line = stripInline(raw); break; }
    }
    out.push({ note: n, line: line.slice(0, 140) });
  }
  return out.sort((a, b) => b.note.updatedAt - a.note.updatedAt);
}

/** Titres proposés quand on tape [[…]] : notes dont le titre commence par / contient le texte. */
export function linkSuggestions(text, { except = null, limit = 8 } = {}) {
  const k = normKey(text);
  const out = [];
  for (const n of liveNotes()) {
    if (n.id === except || !n.title || n.kind === 'inbox') continue;
    const i = n._key.indexOf(k);
    if (k && i < 0) continue;
    out.push([k ? (i === 0 ? 0 : 1) : 2, n]);
  }
  out.sort((a, b) => a[0] - b[0] || (b[1].kind === 'person') - (a[1].kind === 'person') || b[1].updatedAt - a[1].updatedAt);
  return out.slice(0, limit).map((x) => x[1]);
}

/** Crée (et enregistre) une note dont le titre est `title`. */
export function createNoteTitled(title, { kind = 'note', extra = '' } = {}) {
  const d = createDraft({ body: '', kind });
  setBody(d.id, `# ${title}\n${extra ? extra + '\n' : ''}\n`);
  return d;
}

// ——— Versions d'une note (locales) ———
export async function saveVersion(noteId, label = '') {
  const n = getNote(noteId);
  if (!n || !n.body.trim()) return null;
  const last = (await db.versionsOf(noteId))[0];
  if (last && last.body === n.body) return last;
  const v = { id: uid(), noteId, at: Date.now(), body: n.body, label };
  await db.put('versions', v);
  return v;
}
export const listVersions = (noteId) => db.versionsOf(noteId);

export function setKind(id, kind) {
  const n = getNote(id);
  if (n && n.kind !== kind) { touch(n, { kind }); emit({ type: 'notes', id }); }
}

// ——— Tâches ———
export function tasksOf(n) { return (n._tasks ??= parseTasks(n.body)); }

export function allTasks() {
  const out = [];
  for (const n of liveNotes()) if (!DATA_KIND.has(n.kind)) for (const t of tasksOf(n)) out.push({ ...t, noteId: n.id, noteTitle: n.title });
  return out;
}

/**
 * Coche ou décoche une tâche. Une tâche récurrente cochée reste ouverte et passe à la prochaine échéance :
 * dans ce cas le résultat est { next: 'AAAA-MM-JJ', time }.
 */
export function toggleTaskLine(noteId, line) {
  const n = getNote(noteId); if (!n) return null;
  const lines = n.body.split('\n');
  const l = lines[line]; if (l === undefined) return null;
  let result = null;
  if (/\[ \]/.test(l)) {
    const adv = advanceLine(l);
    if (adv) { lines[line] = adv.line; result = { next: adv.date, time: adv.time }; }
    else lines[line] = l.replace('[ ]', '[x]');
  } else lines[line] = l.replace(/\[[xX]\]/, '[ ]');
  setBody(noteId, lines.join('\n'), 'tasks');
  return result;
}

/** Tâches ouvertes qui mentionnent la note `id` par un lien [[…]]. */
export function tasksMentioning(id) {
  const me = getNote(id);
  if (!me || !me._key) return [];
  const out = [];
  for (const n of liveNotes()) {
    if (n.id === id || !n._links.includes(me._key)) continue;
    const lines = n.body.split('\n');
    for (const t of tasksOf(n)) {
      if (t.done) continue;
      if (wikiSpans(lines[t.line] || '').some((w) => normKey(w.title) === me._key)) out.push({ ...t, noteId: n.id, noteTitle: n.title });
    }
  }
  return out;
}

/** Retrouve une tâche ouverte par son texte (la ligne a pu bouger depuis la programmation du rappel). */
function findOpenTask(n, text, hint) {
  const open = parseTasks(n.body).filter((t) => !t.done && t.text === text);
  return open.find((t) => t.line === hint) || open[0] || null;
}

/**
 * Actions des boutons de notification : 'done', 'hour' (dans 1 h), 'tomorrow'.
 * Retourne { text, label } pour confirmer à l'écran, ou null si la tâche n'existe plus.
 */
export function applyTaskAction(noteId, { text, line }, action, now = new Date()) {
  const n = getNote(noteId); if (!n) return null;
  const t = findOpenTask(n, text, line); if (!t) return null;
  if (action === 'done') {
    const r = toggleTaskLine(noteId, t.line);
    return { text: t.text, label: r ? `Prochaine fois : ${dueLabel({ date: r.next, time: r.time }, now)}` : 'Terminée' };
  }
  const lines = n.body.split('\n');
  if (action === 'hour') {
    const at = new Date(Math.ceil((now.getTime() + 3600000) / 300000) * 300000); // dans 1 h, arrondi aux 5 min
    lines[t.line] = setDueOnLine(lines[t.line], ymd(at), timeStr(at));
    setBody(noteId, lines.join('\n'), 'tasks');
    return { text: t.text, label: `Reportée à ${timeStr(at)}` };
  }
  if (action === 'tomorrow' || action === 'today' || action === 'monday') {
    let d = startOfDay(now);
    if (action === 'tomorrow') d = addDays(d, 1);
    if (action === 'monday') d = addDays(d, ((8 - d.getDay()) % 7) || 7); // lundi suivant
    lines[t.line] = setDueOnLine(lines[t.line], ymd(d), t.due?.time || null);
    setBody(noteId, lines.join('\n'), 'tasks');
    return { text: t.text, label: action === 'tomorrow' ? 'Reportée à demain' : action === 'today' ? 'Prévue aujourd’hui' : 'Reportée à lundi' };
  }
  if (action === 'clear') {
    lines[t.line] = clearDueOnLine(lines[t.line]);
    setBody(noteId, lines.join('\n'), 'tasks');
    return { text: t.text, label: 'Échéance retirée' };
  }
  return null;
}

export function appendTaskToToday(text) {
  const today = ymd(new Date());
  const n = dailyFor(today);
  // « demain migration Windows 11 » → échéance reconnue, donc visible dans « Tâches », le widget et les rappels.
  const line = normalizeDates('- [ ] ' + spokenTask(text)).replace(/^- \[ \] /, '');
  const body = n.body.replace(/\s*$/, '') + `\n- [ ] ${line.trim()}\n`;
  setBody(n.id, body, 'tasks');
  return n;
}

export function taskStats() {
  const now = new Date();
  let open = 0, overdue = 0;
  for (const t of allTasks()) {
    if (t.done) continue;
    open++;
    if (t.due && dueDate(t.due, '23:59') < now && t.due.date !== ymd(now)) overdue++;
  }
  return { open, overdue };
}

// ——— Pièces jointes ———
const urlCache = new Map();
function revoke(id) { const u = urlCache.get(id); if (u) { URL.revokeObjectURL(u); urlCache.delete(id); } }

export async function addAttachment(blob, { name, noteId, duration = null }) {
  const type = blob.type || 'application/octet-stream';
  const kind = type.startsWith('image/') ? 'image' : type.startsWith('audio/') ? 'audio' : 'file';
  const meta = { id: uid(), noteId, name, type, size: blob.size, kind, duration, createdAt: Date.now(), updatedAt: Date.now(), deletedAt: null };
  await db.putAttachment(meta, blob);
  state.atts.set(meta.id, meta);
  return meta;
}
export async function attachmentUrl(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const blob = await db.getBlob(id);
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  urlCache.set(id, u);
  return u;
}
export const attachmentBlob = (id) => db.getBlob(id);

export function storageStats() {
  let bytes = 0;
  for (const a of state.atts.values()) bytes += a.size;
  return { notes: liveNotes().length, attachments: state.atts.size, attachmentBytes: bytes };
}

// ——— Export / import ———
const toB64 = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] || '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});
const fromB64 = (b64, type) => {
  const bin = atob(b64); const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type });
};

export async function exportAll() {
  flush();
  const attachments = [];
  for (const a of state.atts.values()) {
    const blob = await db.getBlob(a.id);
    if (blob) { const { rv, up, ...meta } = a; attachments.push({ ...meta, data: await toB64(blob) }); }
  }
  const payload = {
    app: 'plume', version: 1, exportedAt: new Date().toISOString(), deviceId: state.deviceId,
    notes: [...state.notes.values()].map(serialize).map(({ rv, ...x }) => x),
    folders: [...state.folders.values()].map(({ rv, ...x }) => x),
    attachments,
  };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

export async function importAll(text) {
  const data = JSON.parse(text);
  if (data.app !== 'plume') throw new Error("Ce fichier n'est pas une sauvegarde Plume.");
  let added = 0;
  for (const f of data.folders || []) if (!state.folders.has(f.id)) { delete f.rv; state.folders.set(f.id, f); await db.put('folders', f); }
  for (const n of data.notes || []) {
    const cur = state.notes.get(n.id);
    if (cur && cur.updatedAt >= n.updatedAt) continue;
    delete n.rv; derive(n); state.notes.set(n.id, n); await db.put('notes', serialize(n)); added++;
  }
  for (const a of data.attachments || []) {
    if (state.atts.has(a.id)) continue;
    const { data: b64, rv, up, ...meta } = a;
    await db.putAttachment(meta, fromB64(b64, meta.type));
    state.atts.set(meta.id, meta);
  }
  emit({ type: 'notes' }); emit({ type: 'folders' });
  return added;
}

// ——— Synchronisation (utilisé par sync.js) ———
// rv = updatedAt de la version connue du serveur. Un enregistrement est « à envoyer » tant que rv !== updatedAt.

export async function collectChanges() {
  flush();
  const notes = [...state.notes.values()].filter((n) => n.rv !== n.updatedAt).map(serialize);
  const folders = (await db.getAll('folders')).filter((f) => f.rv !== f.updatedAt);
  const atts = [...state.atts.values()].filter((a) => a.rv !== a.updatedAt || (!a.up && !a.deletedAt)).map((a) => ({ ...a }));
  const purged = (await db.get('meta', 'purged'))?.value || [];
  return { notes, folders, atts, purged };
}

export async function markPushed({ notes = [], folders = [], atts = [], purgedCount = 0 }) {
  for (const { id, u } of notes) {
    const n = state.notes.get(id); if (!n) continue;
    n.rv = u; await db.put('notes', serialize(n));
  }
  for (const { id, u } of folders) {
    const f = state.folders.get(id) || await db.get('folders', id); if (!f) continue;
    f.rv = u; await db.put('folders', f);
  }
  for (const { id, u } of atts) {
    const a = state.atts.get(id); if (!a) continue;
    a.rv = u; a.up = true; await db.put('attachments', a);
  }
  if (purgedCount) {
    const cur = (await db.get('meta', 'purged'))?.value || [];
    await db.put('meta', { key: 'purged', value: cur.slice(purgedCount) });
  }
}

/** Applique des lignes distantes déjà converties au format local (avec rv = updatedAt distant). */
export async function applyRemote({ notes = [], folders = [] }) {
  const changed = [];
  let foldersChanged = false;
  for (const r of folders) {
    const cur = state.folders.get(r.id) || await db.get('folders', r.id);
    if (cur && cur.updatedAt >= r.updatedAt) {
      if (cur.updatedAt === r.updatedAt && cur.rv !== r.updatedAt) { cur.rv = r.updatedAt; await db.put('folders', cur); }
      continue;
    }
    const f = { id: r.id, name: r.name || 'Sans titre', createdAt: r.createdAt || r.updatedAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt ?? null, rv: r.updatedAt };
    if (f.deletedAt || r.purged) state.folders.delete(f.id); else state.folders.set(f.id, f);
    await db.put('folders', f);
    foldersChanged = true;
  }
  for (const r of notes) {
    const cur = state.notes.get(r.id);
    if (cur && cur.updatedAt >= r.updatedAt) {
      if (cur.updatedAt === r.updatedAt && cur.rv !== r.updatedAt) { cur.rv = r.updatedAt; await db.put('notes', serialize(cur)); }
      continue;
    }
    clearTimeout(timers.get(r.id)); timers.delete(r.id);
    if (r.purged) { if (cur) await purgeIds([r.id], { record: false }); changed.push(r.id); continue; }
    const n = {
      id: r.id, body: r.body ?? '', folderId: r.folderId ?? null, pinned: !!r.pinned, kind: r.kind || 'note', date: r.date ?? null,
      createdAt: r.createdAt || r.updatedAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt ?? null, rv: r.updatedAt,
    };
    // Même objet qu'avant : le volet de note garde sa référence et se met à jour.
    const target = cur ? Object.assign(cur, n) : n;
    derive(target);
    state.drafts.delete(target.id);
    state.notes.set(target.id, target);
    await db.put('notes', serialize(target));
    changed.push(target.id);
  }
  if (changed.length) { emit({ type: 'notes', source: 'sync' }); changed.forEach((id) => emit({ type: 'body', id, source: 'sync' })); }
  if (foldersChanged) emit({ type: 'folders', source: 'sync' });
  return changed.length + (foldersChanged ? 1 : 0);
}

export async function putRemoteAttachment(meta, blob) {
  await db.putAttachment(meta, blob);
  state.atts.set(meta.id, meta);
}

export async function removeLocalAttachments(ids) {
  const have = ids.filter((i) => state.atts.has(i));
  if (!have.length) return;
  await db.deleteAttachments(have);
  have.forEach((i) => { state.atts.delete(i); revoke(i); });
}

export async function resetSyncState() {
  for (const n of state.notes.values()) { delete n.rv; await db.put('notes', serialize(n)); }
  for (const f of await db.getAll('folders')) { delete f.rv; await db.put('folders', f); }
  for (const a of state.atts.values()) { delete a.rv; delete a.up; await db.put('attachments', a); }
  await db.put('meta', { key: 'purged', value: [] });
}
