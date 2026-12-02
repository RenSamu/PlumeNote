// Barre latérale, liste des notes, vue des tâches.
import { dictateSheet, supported as dictSupported } from './dictate-ui.js';
import { openTriage } from './inbox.js';
import { renderHabits, pendingToday } from './habits.js';
import { renderTime } from './time.js';
import { renderShopping, openCount as shoppingOpen } from './shopping.js';
import { renderBudget } from './budget.js';
import { renderHealth } from './health.js';
import { renderTimer, isRunning as timerRunning } from './timer.js';
import { renderOutside } from './outside.js';
import { renderBriefing } from './briefing.js';
import { renderSuivis } from './suivis.js';
import { renderAgent } from './agent.js';
import { renderDash } from './dash.js';
import { APP } from './brand.js';
import { isTool } from './nav.js';
import { openContactPicker, contactsSupported } from './people.js';
import { h } from './ui.js';
import { icon } from './icons.js';
import { ctx } from './ctx.js';
import {
  state, query, counts, taskStats, foldersList, allTasks, toggleTaskLine, appendTaskToToday,
  restoreNote, deleteForever, emptyTrash, createFolder, renameFolder, deleteFolder, dailyFor, setSetting, getNote,
} from './store.js';
import { openMenu, confirmDialog, promptDialog, toast, longPress } from './ui.js';
import {
  relTime, ymd, parseYmd, addDays, startOfDay, dueLabel, dueState, dueDate, weekdayAbbr, normalizeDates,
} from './md.js';

// ——— Barre latérale ———

function sbItem(ic, label, { active, count, accent, onClick, onMenu }) {
  const el = h('button', { class: 'sb-item' + (active ? ' active' : ''), type: 'button', 'aria-current': active ? 'page' : null, onclick: onClick },
    h('span', { class: 'sb-ic', html: icon(ic, 18) }),
    h('span', { class: 'sb-label' }, label),
    count ? h('span', { class: 'sb-count' + (accent ? ' accent' : '') }, String(count)) : null);
  if (onMenu) longPress(el, () => onMenu(el));
  return el;
}


// Groupes repliables : l'état est mémorisé ; le groupe de la page affichée reste ouvert.
const SB_KEY = 'plume.sidebar';
const sbState = () => { try { return JSON.parse(localStorage.getItem(SB_KEY) || '{}'); } catch { return {}; } };
function sbGroup(id, label, routes, r, { badge, count, add, defaultOpen = false } = {}, items) {
  const saved = sbState();
  const active = routes.includes(r.c);
  let open = active || (saved[id] ?? defaultOpen);
  const body = h('div', { class: 'sb-gbody' }, items);
  const chev = h('span', { class: 'sb-chev', html: icon('chevron', 14) });
  const toggle = h('button', { class: 'sb-gtoggle', type: 'button', 'aria-expanded': String(open), 'aria-controls': 'sbg-' + id }, chev, h('span', { class: 'sb-glabel' }, label),
    h('span', { class: 'sb-gbadge' }));
  const head = h('div', { class: 'sb-ghead' }, toggle, add || null);
  body.id = 'sbg-' + id;
  const badgeEl = toggle.querySelector('.sb-gbadge');
  const paint = () => {
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    head.classList.toggle('open', open);
    const v = open ? '' : (badge || count || '');
    badgeEl.textContent = v ? String(v) : '';
  };
  toggle.addEventListener('click', () => {
    open = !open;
    try { const s = sbState(); s[id] = open; localStorage.setItem(SB_KEY, JSON.stringify(s)); } catch {}
    paint();
  });
  paint();
  return h('div', { class: 'sb-group' + (active ? ' has-active' : '') }, head, body);
}

export function renderSidebar(el) {
  const c = counts();
  const ts = taskStats();
  const r = ctx.route;
  const folders = foldersList();
  const tags = [...c.byTag.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40);
  const nav = (fn) => () => { ctx.closeDrawer(); fn(); };

  el.replaceChildren(
    h('div', { class: 'sb-head' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark', html: icon('nib', 22) }), h('span', { class: 'brand-name' }, APP)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Nouvelle note', title: 'Nouvelle note (Alt+N)', onclick: nav(() => ctx.newNote()), html: icon('plus', 20) })),
    h('button', { class: 'sb-search', type: 'button', onclick: nav(() => ctx.openPalette()) },
      h('span', { html: icon('search', 17) }), h('span', { class: 'sb-search-label' }, 'Rechercher'), h('kbd', {}, 'Ctrl K')),
    h('nav', { class: 'sb-nav', 'aria-label': 'Navigation' },
      sbItem('sun', 'Aujourd’hui', { active: r.c === 'briefing', onClick: nav(() => ctx.openCollection({ c: 'briefing' })) }),
      sbItem('speech', 'Agent', { active: r.c === 'agent', onClick: nav(() => ctx.openCollection({ c: 'agent' })) }),
      sbItem('file', 'Notes', { active: r.c === 'all', count: c.all, onClick: nav(() => ctx.openCollection({ c: 'all' })) }),
      sbItem('file', 'Journal du jour', { active: r.c === 'journal', onClick: nav(() => ctx.openToday()) }),
      sbItem('tasks', 'Tâches', {
        active: r.c === 'tasks', count: ts.overdue || ts.open, accent: ts.overdue > 0,
        onClick: nav(() => ctx.openCollection({ c: 'tasks' })),
      }),
      sbItem('inbox', 'Boîte de réception', { active: r.c === 'inbox', count: c.inbox, accent: c.inbox > 0, onClick: nav(() => ctx.openCollection({ c: 'inbox' })) }),
      sbGroup('suivi', 'Suivis', ['suivis', 'dash', 'habits', 'time', 'health', 'timer', 'shopping', 'budget', 'outside'], r, { badge: pendingToday().length || (timerRunning() ? '▶' : '') || shoppingOpen() || '' }, [
        sbItem('review', 'Vue d’ensemble', { active: r.c === 'suivis', onClick: nav(() => ctx.openCollection({ c: 'suivis' })) }),
        sbItem('chart', 'Tendances', { active: r.c === 'dash', onClick: nav(() => ctx.openCollection({ c: 'dash' })) }),
        sbItem('habit', 'Habitudes', { active: r.c === 'habits', count: pendingToday().length, onClick: nav(() => ctx.openCollection({ c: 'habits' })) }),
        sbItem('heart', 'Santé et sport', { active: r.c === 'health', onClick: nav(() => ctx.openCollection({ c: 'health' })) }),
        sbItem('wallet', 'Budget', { active: r.c === 'budget', onClick: nav(() => ctx.openCollection({ c: 'budget' })) }),
        sbItem('clock', 'Temps passé', { active: r.c === 'time', onClick: nav(() => ctx.openCollection({ c: 'time' })) }),
        sbItem('timer', 'Minuteur', { active: r.c === 'timer', count: timerRunning() ? '▶' : '', accent: timerRunning(), onClick: nav(() => ctx.openCollection({ c: 'timer' })) }),
        sbItem('cart', 'Courses', { active: r.c === 'shopping', count: shoppingOpen(), onClick: nav(() => ctx.openCollection({ c: 'shopping' })) }),
        sbItem('cloud', 'Météo et trains', { active: r.c === 'outside', onClick: nav(() => ctx.openCollection({ c: 'outside' })) }),
      ]),
      sbGroup('savoir', 'Personnes et modèles', ['people'], r, {}, [
        sbItem('people', 'Personnes', { active: r.c === 'people', count: c.people, onClick: nav(() => ctx.openCollection({ c: 'people' })) }),
        sbItem('file', 'Modèles', { onClick: nav(() => ctx.openTemplates()) }),
        sbItem('review', 'Revue de la semaine', { onClick: nav(() => ctx.openReview()) }),
      ]),
      sbGroup('dossiers', 'Dossiers', ['folder'], r, { count: folders.length, defaultOpen: true, add: h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Nouveau dossier', onclick: async () => {
        const name = await promptDialog({ title: 'Nouveau dossier', label: 'Nom du dossier', confirm: 'Créer' });
        if (name) { const f = createFolder(name); ctx.closeDrawer(); ctx.openCollection({ c: 'folder', arg: f.id }); }
      }, html: icon('plus', 16) }) },
      folders.length ? folders.map((f) => sbItem('folder', f.name, {
        active: r.c === 'folder' && r.arg === f.id, count: c.byFolder.get(f.id) || 0,
        onClick: nav(() => ctx.openCollection({ c: 'folder', arg: f.id })),
        onMenu: (anchor) => folderMenu(anchor, f),
      })) : [h('p', { class: 'sb-hint' }, 'Aucun dossier. Les étiquettes #mot suffisent souvent.')]),
      tags.length ? sbGroup('etiquettes', 'Étiquettes', ['tag'], r, { count: tags.length },
        tags.map(([t, n]) => sbItem('hash', t, { active: r.c === 'tag' && r.arg === t, count: n, onClick: nav(() => ctx.openCollection({ c: 'tag', arg: t })) }))) : null),
    h('div', { class: 'sb-foot' },
      sbItem('trash', 'Corbeille', { active: r.c === 'trash', count: c.trash, onClick: nav(() => ctx.openCollection({ c: 'trash' })) }),
      sbItem('settings', 'Réglages', { onClick: nav(() => ctx.openSettings()) })));
}

export function folderMenu(anchor, f) {
  openMenu(anchor, [
    { header: f.name },
    { label: 'Renommer', icon: 'settings', onClick: async () => { const n = await promptDialog({ title: 'Renommer le dossier', label: 'Nom', value: f.name }); if (n) renameFolder(f.id, n); } },
    { label: 'Supprimer le dossier', icon: 'trash', danger: true, onClick: async () => {
      if (await confirmDialog({ title: 'Supprimer ce dossier ?', message: 'Les notes ne sont pas supprimées : elles retournent dans « Notes ».', confirm: 'Supprimer', danger: true })) {
        const wasHere = ctx.route.c === 'folder' && ctx.route.arg === f.id;
        deleteFolder(f.id);
        if (wasHere) ctx.openCollection({ c: 'all' }, { replace: true });
      }
    } },
  ]);
}

// ——— Barre d'espaces (téléphone et tablette) ———

const SPACES = [
  { id: 'today', label: 'Aujourd’hui', ic: 'sun', routes: ['briefing'], open: () => ctx.openCollection({ c: 'briefing' }) },
  { id: 'agent', label: 'Agent', ic: 'speech', routes: ['agent'], open: () => ctx.openCollection({ c: 'agent' }) },
  { id: 'notes', label: 'Notes', ic: 'file', routes: ['all', 'journal', 'tasks', 'inbox', 'people', 'folder', 'tag', 'trash'], open: () => ctx.openCollection({ c: 'all' }) },
  { id: 'suivis', label: 'Suivis', ic: 'habit', routes: ['suivis', 'dash', 'habits', 'time', 'health', 'timer', 'shopping', 'budget', 'outside'], open: () => ctx.openCollection({ c: 'suivis' }) },
];
export function renderSpaces(el) {
  const c = ctx.route.c;
  const left = pendingToday().length;
  el.replaceChildren(...SPACES.map((sp) => h('button', {
    class: 'space-tab' + (sp.routes.includes(c) ? ' active' : ''), type: 'button', 'aria-current': sp.routes.includes(c) ? 'page' : null,
    onclick: () => sp.open(),
  }, h('span', { html: icon(sp.ic, 22) }), h('span', {}, sp.label),
  sp.id === 'suivis' && left ? h('i', { class: 'space-dot', 'aria-label': `${left} habitudes à faire` }) : null)));
}

// ——— Liste ———

export function collectionTitle(r = ctx.route) {
  switch (r.c) {
    case 'all': return 'Notes';
    case 'journal': return 'Journal';
    case 'tasks': return 'Tâches';
    case 'trash': return 'Corbeille';
    case 'inbox': return 'Boîte de réception';
    case 'people': return 'Personnes';
    case 'habits': return 'Habitudes';
    case 'briefing': return 'Aujourd’hui';
    case 'suivis': return 'Suivis';
    case 'agent': return 'Agent';
    case 'dash': return 'Tendances';
    case 'time': return 'Temps passé';
    case 'shopping': return 'Courses';
    case 'budget': return 'Budget';
    case 'health': return 'Santé';
    case 'timer': return 'Minuteur';
    case 'outside': return 'Météo et trains';
    case 'folder': return state.folders.get(r.arg)?.name || 'Dossier';
    case 'tag': return `#${r.arg}`;
    default: return 'Notes';
  }
}

function bucket(ts, now) {
  const d = Math.round((startOfDay(now) - startOfDay(new Date(ts))) / 86400000);
  if (d <= 0) return "Aujourd'hui";
  if (d === 1) return 'Hier';
  if (d < 7) return 'Cette semaine';
  if (d < 31) return 'Ce mois-ci';
  return 'Plus ancien';
}

/** Propriétés « clé:: valeur » affichées en pastilles : statut, note (★), puis une autre. */
function propChips(n) {
  const p = n.props || {};
  const out = [];
  if (p.statut) out.push(h('span', { class: 'row-prop st' }, p.statut));
  if (p.note && /^\d+(?:[.,]\d+)?$/.test(p.note)) out.push(h('span', { class: 'row-prop' }, '★ ' + p.note));
  const other = Object.keys(p).find((k) => k !== 'statut' && k !== 'note' && p[k]);
  if (other) out.push(h('span', { class: 'row-prop' }, p[other]));
  return out;
}

function noteRow(n, active) {
  const folder = n.folderId ? state.folders.get(n.folderId) : null;
  const showFolder = folder && ctx.route.c !== 'folder';
  const meta = [];
  if (showFolder) meta.push(h('span', { class: 'row-chip' }, h('span', { html: icon('folder', 12) }), folder.name));
  propChips(n).forEach((c) => meta.push(c));
  n.tags.slice(0, 3).forEach((t) => meta.push(h('span', { class: 'row-tag' }, '#' + t)));
  const open = ctx.route.c === 'trash' ? n.deletedAt : n.updatedAt;
  const row = h('div', { class: 'row' + (active ? ' active' : '') + (n.deletedAt ? ' trashed' : '') },
    h('button', { class: 'row-main', type: 'button', onclick: () => ctx.openNote(n.id), 'aria-current': active ? 'true' : null },
      h('span', { class: 'row-line' },
        h('span', { class: 'row-title' }, n.title || 'Note vide'),
        n.pinned ? h('span', { class: 'row-pin', html: icon('pin', 13), 'aria-label': 'Épinglée' }) : null,
        h('span', { class: 'row-date' }, relTime(open))),
      n.snippet ? h('span', { class: 'row-snip' }, n.snippet) : null,
      meta.length ? h('span', { class: 'row-meta' }, meta) : null),
    n.deletedAt ? h('span', { class: 'row-actions' },
      h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Restaurer', title: 'Restaurer', onclick: () => { restoreNote(n.id); toast('Note restaurée'); }, html: icon('restore', 18) }),
      h('button', { class: 'icon-btn sm danger', type: 'button', 'aria-label': 'Supprimer définitivement', title: 'Supprimer définitivement', onclick: async () => {
        if (await confirmDialog({ title: 'Supprimer définitivement ?', message: 'Cette note et ses pièces jointes seront effacées de cet appareil.', confirm: 'Supprimer', danger: true })) deleteForever(n.id);
      }, html: icon('x', 18) })) : null);
  return row;
}

function emptyState({ title, text, action }) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-ill', html: icon('nib', 40) }),
    h('h3', {}, title),
    text ? h('p', {}, text) : null,
    action ? h('button', { class: 'btn btn-primary', type: 'button', onclick: action.onClick }, action.label) : null);
}

export function renderList(els) {
  const r = ctx.route;
  const { title, count, extra, body, search, sort, fab } = els;
  title.textContent = collectionTitle();
  const isTasks = r.c === 'tasks';
  const tool = isTool(r.c);
  if (extra.dataset.tool && extra.dataset.tool !== r.c) { extra.replaceChildren(); delete extra.dataset.tool; }
  search.parentElement.hidden = isTasks || tool;
  fab.hidden = r.c === 'trash' || r.c === 'inbox' || isTasks || tool;
  sort.hidden = isTasks || tool || r.c === 'journal' || r.c === 'trash';
  if (tool) {
    extra.dataset.tool = r.c;
    ({ briefing: renderBriefing, suivis: renderSuivis, dash: renderDash, agent: renderAgent, habits: renderHabits, time: renderTime, shopping: renderShopping, budget: renderBudget, health: renderHealth, timer: renderTimer, outside: renderOutside })[r.c](extra, body, count);
    return;
  }

  if (isTasks) { count.textContent = ''; renderTasks(extra, body, count); return; }

  const view = r.c === 'folder' ? 'folder' : r.c === 'tag' ? 'tag' : r.c;
  let list = query({ view, folderId: r.arg, tag: r.arg, text: ctx.query });
  const statuts = r.c === 'tag' ? [...new Set(list.map((n) => n.props?.statut).filter(Boolean))] : [];
  if (statuts.length >= 2 && ctx.statut && statuts.includes(ctx.statut)) list = list.filter((n) => n.props?.statut === ctx.statut);
  count.textContent = list.length ? `${list.length}` : '';

  // Bandeau d'en-tête spécifique
  extra.replaceChildren();
  if (r.c === 'journal') extra.appendChild(weekStrip());
  if (statuts.length >= 2) {
    extra.appendChild(h('div', { class: 'status-bar', role: 'group', 'aria-label': 'Filtrer par statut' },
      ...['', ...statuts].map((v) => h('button', { class: 'chip-btn' + ((ctx.statut || '') === v ? ' on' : ''), type: 'button', onclick: () => { ctx.statut = v; ctx.refreshList(); } }, v || 'Tous'))));
  }
  if (r.c === 'inbox' && list.length) {
    extra.appendChild(h('div', { class: 'trash-bar inbox-bar' },
      h('span', {}, `${list.length} à trier`),
      h('button', { class: 'btn btn-primary sm', type: 'button', onclick: () => openTriage() }, 'Trier')));
  }
  if (r.c === 'people' && contactsSupported()) {
    extra.appendChild(h('div', { class: 'trash-bar inbox-bar' },
      h('span', {}, 'Vos contacts du téléphone'),
      h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: () => openContactPicker() }, 'Importer…')));
  }
  if (r.c === 'trash' && list.length) {
    extra.appendChild(h('div', { class: 'trash-bar' },
      h('span', {}, 'Effacées automatiquement après 30 jours.'),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
        if (await confirmDialog({ title: 'Vider la corbeille ?', message: `${list.length} note(s) seront effacées définitivement.`, confirm: 'Vider', danger: true })) emptyTrash();
      } }, 'Vider')));
  }

  body.replaceChildren();
  if (!list.length) {
    if (ctx.query) body.appendChild(emptyState({ title: 'Aucun résultat', text: `Rien ne correspond à « ${ctx.query} ».` }));
    else if (r.c === 'inbox') body.appendChild(emptyState({ title: 'Boîte de réception vide', text: `Partagez un lien, un texte ou une capture vers ${APP} depuis une autre application : tout arrive ici, prêt à trier.` }));
    else if (r.c === 'people') body.appendChild(emptyState({ title: 'Aucune fiche de personne', text: 'Une fiche par personne : coordonnées, notes, et tout ce qui la mentionne avec [[son nom]].', action: { label: 'Nouvelle fiche', onClick: () => ctx.newPerson() } }));
    else if (r.c === 'trash') body.appendChild(emptyState({ title: 'La corbeille est vide', text: 'Les notes supprimées restent ici 30 jours.' }));
    else if (r.c === 'journal') body.appendChild(emptyState({ title: 'Pas encore de journal', text: 'Une note par jour, créée au moment où vous l\'ouvrez.', action: { label: "Ouvrir aujourd'hui", onClick: () => ctx.openToday() } }));
    else if (r.c === 'tag') body.appendChild(emptyState({ title: `Aucune note avec #${r.arg}`, text: 'Tapez #' + r.arg + ' dans une note pour la retrouver ici.' }));
    else if (r.c === 'folder') body.appendChild(emptyState({ title: 'Dossier vide', text: 'Les nouvelles notes créées ici y seront classées.', action: { label: 'Écrire une note', onClick: () => ctx.newNote() } }));
    else body.appendChild(emptyState({ title: 'Aucune note pour l\'instant', text: 'Écrivez la première. Elle reste sur cet appareil.', action: { label: 'Écrire une note', onClick: () => ctx.newNote() } }));
    return;
  }

  const grouped = state.settings.sort === 'updated' && !ctx.query && (r.c === 'all' || r.c === 'folder' || r.c === 'tag');
  const shown = list.slice(0, ctx.limit);
  const now = new Date();
  let last = null;
  shown.forEach((n) => {
    if (grouped) {
      const g = n.pinned ? 'Épinglées' : bucket(n.updatedAt, now);
      if (g !== last) { body.appendChild(h('div', { class: 'group' }, g)); last = g; }
    }
    body.appendChild(noteRow(n, n.id === r.note));
  });
  if (list.length > shown.length) {
    body.appendChild(h('button', { class: 'btn btn-quiet more', type: 'button', onclick: () => { ctx.limit += 200; ctx.refreshList(); } }, `Afficher plus (${list.length - shown.length})`));
  }
}

function weekStrip() {
  const today = startOfDay(new Date());
  const mondayOffset = (today.getDay() + 6) % 7;
  const monday = addDays(today, -mondayOffset);
  const strip = h('div', { class: 'week', role: 'group', 'aria-label': 'Semaine en cours' });
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const key = ymd(d);
    const existing = dailyFor(key, { create: false });
    const isToday = key === ymd(today);
    strip.appendChild(h('button', {
      class: 'day' + (isToday ? ' today' : '') + (existing ? ' has' : ''), type: 'button',
      'aria-label': `${weekdayAbbr(d)} ${d.getDate()}`,
      onclick: () => ctx.openDay(key),
    }, h('span', { class: 'day-n' }, weekdayAbbr(d).slice(0, 3)), h('span', { class: 'day-d' }, String(d.getDate())), h('span', { class: 'day-dot' })));
  }
  return strip;
}

// ——— Tâches ———

function taskRow(t) {
  const st = dueState(t.due, t.done);
  return h('div', { class: 'task' + (t.done ? ' done' : '') },
    h('button', { class: 'check' + (t.done ? ' on' : ''), type: 'button', role: 'checkbox', 'aria-checked': String(t.done), 'aria-label': t.done ? 'Rouvrir la tâche' : 'Terminer la tâche',
      onclick: () => { const r = toggleTaskLine(t.noteId, t.line); if (r) toast(`Prochaine fois : ${dueLabel({ date: r.next, time: r.time })}`); }, html: t.done ? icon('check', 15) : '' }),
    h('button', { class: 'task-main', type: 'button', onclick: () => ctx.openNote(t.noteId, { line: t.line }) },
      h('span', { class: 'task-text' }, t.text || 'Tâche sans titre'),
      h('span', { class: 'task-sub' }, t.noteTitle || 'Note sans titre')),
    t.due ? h('span', { class: 'chip chip-' + (st || 'plain') }, (t.rec ? '↻ ' : '') + dueLabel(t.due)) : null);
}

function renderTasks(extra, body, countEl) {
  // saisie rapide (conservée entre les rendus)
  if (!extra.querySelector('.quick-add')) {
    const input = h('input', { class: 'quick-input', type: 'text', placeholder: 'Nouvelle tâche, ex. @demain', 'aria-label': 'Nouvelle tâche', enterKeyHint: 'done', autocomplete: 'off' });
    const submit = () => {
      const v = input.value.trim();
      if (!v) return;
      const text = normalizeDates('- [ ] ' + v).replace(/^- \[ \] /, '');
      appendTaskToToday(text);
      input.value = '';
      toast('Ajoutée au journal du jour');
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    const micBtn = dictSupported() ? h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Dicter une tâche', title: 'Dicter une tâche',
      onclick: async () => { const t = await dictateSheet({ title: 'Dicter une tâche' }); if (t) { input.value = t.replace(/\s*\n\s*/g, ' '); submit(); } }, html: icon('speech', 18) }) : null;
    extra.replaceChildren(h('div', { class: 'quick-add' }, h('span', { html: icon('plus', 18) }), input, micBtn,
      h('button', { class: 'btn btn-primary sm', type: 'button', onclick: submit }, 'Ajouter')));
  }

  const now = new Date();
  const today = ymd(now);
  const tasks = allTasks();
  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const stamp = (t) => (t.due ? dueDate(t.due, '09:00').getTime() : Infinity);
  const late = [], todayL = [], soon = [], none = [];
  for (const t of open) {
    if (!t.due) none.push(t);
    else if (t.due.date === today) (dueState(t.due, false) === 'late' ? late : todayL).push(t);
    else if (t.due.date < today) late.push(t);
    else soon.push(t);
  }
  const byDue = (a, b) => stamp(a) - stamp(b);
  [late, todayL, soon].forEach((l) => l.sort(byDue));
  const upd = (t) => getNote(t.noteId)?.updatedAt || 0;
  none.sort((a, b) => upd(b) - upd(a));
  done.sort((a, b) => upd(b) - upd(a));

  countEl.textContent = open.length ? `${open.length} à faire` : '';
  body.replaceChildren();
  const section = (label, items, cls = '') => {
    if (!items.length) return;
    body.appendChild(h('div', { class: 'group ' + cls }, label, h('span', { class: 'group-n' }, String(items.length))));
    items.forEach((t) => body.appendChild(taskRow(t)));
  };
  section('En retard', late, 'late');
  section("Aujourd'hui", todayL);
  section('À venir', soon);
  section('Sans échéance', none);
  if (!open.length) {
    body.appendChild(emptyState({
      title: tasks.length ? 'Tout est fait' : 'Aucune tâche',
      text: tasks.length ? 'Aucune tâche ouverte dans vos notes.' : 'Une ligne qui commence par - [ ] devient une tâche. Elle apparaît ici, quelle que soit la note.',
    }));
  }
  if (done.length) {
    body.appendChild(h('button', { class: 'group toggle', type: 'button', 'aria-expanded': String(ctx.showDone), onclick: () => { ctx.showDone = !ctx.showDone; ctx.refreshList(); } },
      h('span', { html: icon(ctx.showDone ? 'down' : 'chevron', 14) }), `Terminées`, h('span', { class: 'group-n' }, String(done.length))));
    if (ctx.showDone) done.slice(0, 40).forEach((t) => body.appendChild(taskRow(t)));
  }
}

export function sortMenu(anchor) {
  const cur = state.settings.sort;
  const opt = (v, label) => ({ label, active: cur === v, onClick: () => setSetting('sort', v) });
  openMenu(anchor, [{ header: 'Trier par' }, opt('updated', 'Dernière modification'), opt('created', 'Date de création'), opt('title', 'Titre')]);
}
