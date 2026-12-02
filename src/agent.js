// L'agent : une conversation où l'IA répond et PROPOSE des actions (tâche, note, rendez-vous).
// Rien n'est modifié sans un tap sur « Ajouter ». Seul le périmètre coché part au serveur.
import { h, toast } from './ui.js';
import { icon } from './icons.js';
import { ctx } from './ctx.js';
import { state, allTasks, appendTaskToToday, createNoteTitled, setBody, getNote } from './store.js';
import { ymd, addDays, startOfDay } from './md.js';
import * as cal from './calendar.js';
import { pendingToday } from './habits.js';
import { todayTasks } from './briefing.js';
import { peekNews, topNews } from './news.js';
import { available, chat } from './assistant.js';
import { dictateSheet, supported as dictSupported } from './dictate-ui.js';
import { searchNotes, tokens } from './notesearch.js';
import { cleanSheet, sheetMarkdown } from './fiche.js';
import { openMap, treeFromAgent, mapNoteBody, countNodes } from './mindmap.js';

const CHAT_KEY = 'plume.agentChat';
const SCOPE_KEY = 'plume.agentScope';
const USE_KEY = 'plume.agentUsage';
const DEFAULT_DAILY = 30;
export const SCOPES = [
  { id: 'jour', label: 'Ma journée' },
  { id: 'semaine', label: 'Ma semaine' },
  { id: 'notes', label: 'Mes notes' },
  { id: 'actus', label: 'Actualités' },
];

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const hhmm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const flat = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ——— Propositions : validées ici, avant même d'être montrées ———

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;
const realDate = (s) => DATE_RE.test(s) && ymd(new Date(`${s}T12:00:00`)) === s;

/** Rend { tool, input, label, detail } ou null si la proposition est inutilisable. */
export function cleanAction(a) {
  const i = a?.input || {};
  if (a?.tool === 'create_task') {
    const text = flat(i.text, 200).replace(/@/g, '');
    if (!text) return null;
    const date = realDate(i.date) ? i.date : '';
    const time = date && TIME_RE.test(i.time || '') ? i.time.padStart(5, '0') : '';
    return { tool: a.tool, input: { text, date, time }, label: 'Tâche', detail: text + (date ? ` · ${date}${time ? ' ' + time : ''}` : '') };
  }
  if (a?.tool === 'create_note') {
    const title = flat(i.title, 120);
    const body = String(i.body ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, 5000).trim();
    if (!title) return null;
    return { tool: a.tool, input: { title, body }, label: 'Note', detail: title };
  }
  if (a?.tool === 'create_event') {
    const title = flat(i.title, 120);
    if (!title || !realDate(i.date) || !TIME_RE.test(i.time || '')) return null;
    const minutes = Math.min(1440, Math.max(5, Math.round(Number(i.minutes) || 60)));
    return { tool: a.tool, input: { title, date: i.date, time: i.time.padStart(5, '0'), minutes }, label: 'Rendez-vous', detail: `${title} · ${i.date} ${i.time}` };
  }
  if (a?.tool === 'make_sheet') {
    const sheet = cleanSheet(i);
    return sheet ? { tool: a.tool, input: { sheet }, label: 'Fiche', detail: sheet.title } : null;
  }
  if (a?.tool === 'make_mindmap') {
    const tree = treeFromAgent(i);
    return tree.children.length ? { tool: a.tool, input: { tree }, label: 'Carte mentale', detail: `${tree.label} · ${countNodes(tree)} éléments` } : null;
  }
  return null;
}

/** Ligne de tâche écrite dans le journal du jour : « texte @AAAA-MM-JJ HH:MM ». */
export const taskLine = ({ text, date, time }) => (date ? `${text} @${date}${time ? ' ' + time : ''}` : text);

/** Applique une proposition validée. Rend un court message de confirmation. */
export async function applyAction(a) {
  const i = a.input;
  if (a.tool === 'create_task') { appendTaskToToday(taskLine(i)); return 'Tâche ajoutée au journal du jour.'; }
  if (a.tool === 'create_note') {
    const n = createNoteTitled(i.title);
    if (i.body) setBody(n.id, `# ${i.title}\n\n${i.body}\n`);
    return { message: 'Note créée.', open: n.id };
  }
  if (a.tool === 'create_event') {
    if (!cal.supported()) throw new Error('Le calendrier n’est disponible que dans l’appli Android.');
    if ((await cal.permission()) !== 'granted' && (await cal.requestAccess()) !== 'granted') throw new Error('Accès au calendrier refusé.');
    await cal.addEvent({ title: i.title, date: i.date, time: i.time, minutes: i.minutes });
    return 'Rendez-vous ajouté au calendrier.';
  }
  if (a.tool === 'make_sheet') {
    const n = createNoteTitled(i.sheet.title);
    setBody(n.id, sheetMarkdown(i.sheet, a.sourceTitles || []));
    return { message: 'Fiche enregistrée comme note.', open: n.id };
  }
  if (a.tool === 'make_mindmap') {
    const n = createNoteTitled(i.tree.label);
    setBody(n.id, mapNoteBody(i.tree.label, i.tree));
    return { message: 'Carte enregistrée comme note.', open: n.id };
  }
  throw new Error('Action inconnue.');
}

// ——— Contexte : uniquement ce que l'utilisateur a coché ———

export async function buildContext(scopes, now = new Date(), question = '', sources = []) {
  const today = ymd(now);
  const out = [];
  const taskTxt = (t) => `${t.text}${t.due ? ` (${t.due.date}${t.due.time ? ' ' + t.due.time : ''})` : ''}`;
  if (scopes.includes('jour')) {
    const ts = todayTasks(now).slice(0, 15);
    out.push('Tâches du jour : ' + (ts.length ? ts.map(taskTxt).join(' ; ') : 'aucune'));
    try {
      if ((await cal.permission()) === 'granted') {
        const evs = (await cal.eventsByDay(today, 1))[today] || [];
        out.push('Rendez-vous du jour : ' + (evs.length ? evs.map((e) => `${e.allDay ? 'journée' : hhmm(e.start)} ${flat(e.title, 80)}`).join(' ; ') : 'aucun'));
      }
    } catch {}
    const hs = pendingToday(now).map((x) => flat(x.name, 40));
    if (hs.length) out.push('Habitudes à faire : ' + hs.join(', '));
  }
  if (scopes.includes('semaine')) {
    const end = ymd(addDays(startOfDay(now), 7));
    const ts = allTasks().filter((t) => !t.done && t.due && t.due.date <= end).sort((a, b) => (a.due.date + (a.due.time || '')).localeCompare(b.due.date + (b.due.time || ''))).slice(0, 30);
    out.push('Tâches des 7 prochains jours : ' + (ts.length ? ts.map(taskTxt).join(' ; ') : 'aucune'));
    try {
      if ((await cal.permission()) === 'granted') {
        const by = await cal.eventsByDay(today, 7);
        const lines = Object.keys(by).sort().flatMap((d) => by[d].map((e) => `${d} ${e.allDay ? 'journée' : hhmm(e.start)} ${flat(e.title, 80)}`));
        out.push('Rendez-vous des 7 prochains jours : ' + (lines.length ? lines.slice(0, 30).join(' ; ') : 'aucun'));
      }
    } catch {}
  }
  if (scopes.includes('actus')) {
    const news = topNews(peekNews()?.items || [], 3).slice(0, 12);
    if (news.length) out.push('Actualités du briefing : ' + news.map((n) => `${flat(n.title, 140)} (${n.source})`).join(' ; '));
  }
  if (scopes.includes('notes')) {
    const hits = searchNotes(question);
    if (!hits.length) out.push('Extraits de notes : aucun extrait de tes notes ne correspond à la question.');
    else {
      out.push('Extraits de tes notes (cite-les avec [N1], [N2]…) :');
      hits.forEach((c, i) => {
        const ref = `N${i + 1}`;
        sources.push({ ref, id: c.id, title: c.title });
        out.push(`[${ref}] ${flat(c.title, 80)}\n${c.text}`);
      });
    }
  }
  return out.join('\n');
}

// ——— Demande portant sur des notes choisies (depuis le menu d'une note) ———

let pendingAsk = null;
/** Ouvre l'agent avec une demande déjà écrite ; les notes désignées sont envoyées en entier (4 000 caractères au plus chacune). */
export function askAgent({ text, noteIds = [] }) {
  pendingAsk = { text, noteIds: noteIds.slice(0, 2) };
  ctx.openCollection({ c: 'agent' });
}
function noteBlock(ids, sources) {
  const out = ['Notes que l’utilisateur te confie pour cette demande (cite-les avec [N1], [N2]…) :'];
  ids.forEach((id, i) => {
    const n = getNote(id);
    if (!n) return;
    const ref = `N${i + 1}`;
    const title = n.title || 'Sans titre';
    sources.push({ ref, id, title });
    out.push(`[${ref}] ${flat(title, 80)}\n${String(n.body || '').slice(0, 4000)}`);
  });
  return out.join('\n');
}

// ——— Limite quotidienne et suivi de l'usage ———

const useState = () => {
  const u = read(USE_KEY, {});
  const day = ymd(new Date()), month = day.slice(0, 7);
  if (u.day !== day) { u.day = day; u.count = 0; }
  if (u.month !== month) { u.month = month; u.tin = 0; u.tout = 0; }
  return u;
};
export const dailyLimit = () => state.settings.agentDaily || DEFAULT_DAILY;
export const usage = () => useState();
export const canAsk = () => useState().count < dailyLimit();
export function noteUse(usageInfo) {
  const u = useState();
  u.count += 1; u.tin += usageInfo?.input_tokens || 0; u.tout += usageInfo?.output_tokens || 0;
  write(USE_KEY, u);
}
const kTok = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',')} k` : String(n));

// ——— Citations : [N2] dans la réponse → lien vers la note ———

const openSource = (id) => { if (getNote(id)) ctx.openNote(id); else toast('Cette note n’existe plus.'); };

/** Découpe le texte en morceaux, les références [N#] connues deviennent des boutons numérotés. */
export function citedParts(m) {
  const byRef = new Map((m.sources || []).map((s, i) => [s.ref, { ...s, n: i + 1 }]));
  const parts = String(m.text).split(/(\[N\d+\])/);
  return parts.map((part, i) => {
    const hit = /^\[(N\d+)\]$/.exec(part) && byRef.get(RegExp.$1);
    if (hit) return h('button', { class: 'ag-cite', type: 'button', title: hit.title, 'aria-label': `Source : ${hit.title}`, onclick: () => openSource(hit.id) }, String(hit.n));
    if (/^\[N\d+\]$/.test(part)) return ''; // référence inventée : on la retire
    return /^\[N\d+\]$/.test(parts[i + 1] || '') && !byRef.get(parts[i + 1].slice(1, -1)) ? part.replace(/\s+$/, '') : part;
  });
}

/** « Notes lues » : tout ce qui a été envoyé, pour que rien ne parte à l'insu de l'utilisateur. */
function sourceList(m) {
  const cited = new Set([...String(m.text).matchAll(/\[(N\d+)\]/g)].map((x) => x[1]));
  const seen = new Set();
  const uniq = m.sources.map((s, i) => ({ ...s, n: i + 1 })).filter((s) => !seen.has(s.id) && seen.add(s.id));
  return h('div', { class: 'ag-src' }, h('span', {}, 'Notes lues :'),
    ...uniq.map((s) => h('button', { class: 'chip-btn sm' + (cited.has(s.ref) ? ' on' : ''), type: 'button', onclick: () => openSource(s.id) }, `${s.n}. ${s.title}`.slice(0, 48))));
}

// ——— Écran ———

let draft = '';
const load = () => read(CHAT_KEY, []);
const save = (msgs) => write(CHAT_KEY, msgs.slice(-30));
let busy = false;

const asHistory = (msgs) => msgs.map((m) => ({
  role: m.role,
  content: m.role === 'assistant' && m.actions?.length ? `${m.text}\n[Propositions faites : ${m.actions.map((a) => a.label + ' : ' + a.detail).join(' ; ')}]`.trim() : m.text,
}));

export function renderAgent(extra, body, countEl) {
  countEl.textContent = '';
  let msgs = load();
  const scopes = read(SCOPE_KEY, ['jour']);
  const list = h('div', { class: 'ag-list', 'aria-live': 'polite' });
  const status = h('p', { class: 'ag-status' });
  const field = h('textarea', { class: 'field ag-field', rows: 1, placeholder: 'Demandez, dictez, organisez…', 'aria-label': 'Message pour l’agent', maxLength: 1500 });
  field.value = draft;
  const sendBtn = h('button', { class: 'btn btn-primary ag-send', type: 'button' }, 'Envoyer');
  const micBtn = dictSupported() ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Dicter', html: icon('mic', 20) }) : null;

  const paintStatus = () => {
    const u = usage();
    status.textContent = `${u.count}/${dailyLimit()} demandes aujourd’hui · ${kTok(u.tin + u.tout)} unités de texte ce mois-ci`;
  };

  const actionCard = (m, a) => {
    const card = h('div', { class: 'ag-act' + (a.state ? ' ' + a.state : '') });
    const rich = a.tool === 'make_sheet' || a.tool === 'make_mindmap';
    const preview = () => {
      if (a.tool === 'make_sheet') {
        const sh = a.input.sheet;
        return h('div', { class: 'ag-prev' }, sh.summary ? h('p', {}, sh.summary) : null,
          sh.points.length ? h('ul', {}, ...sh.points.slice(0, 4).map((x) => h('li', {}, x))) : null,
          sh.points.length > 4 || sh.figures.length || sh.next.length ? h('p', { class: 'ag-more' }, [sh.points.length > 4 ? `${sh.points.length - 4} autres points` : '', sh.figures.length ? `${sh.figures.length} à retenir` : '', sh.next.length ? `${sh.next.length} suite${sh.next.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ') + ' dans la note') : null);
      }
      if (a.tool === 'make_mindmap') return h('p', { class: 'ag-more' }, a.input.tree.children.map((c) => c.label).join(' · '));
      return null;
    };
    const paint = () => {
      card.className = 'ag-act' + (a.state ? ' ' + a.state : '');
      const save1 = async () => {
        try {
          if (!a.sourceTitles && m.sources?.length && a.tool === 'make_sheet') a.sourceTitles = [...new Set(m.sources.map((x) => x.title))].slice(0, 6);
          const r = await applyAction(a);
          a.state = 'done'; a.note = typeof r === 'string' ? r : r.message; a.noteId = r.open || null; save(msgs); paint();
          if (r.open) toast(r.message, { action: { label: 'Ouvrir', onClick: () => ctx.openNote(r.open) } });
        } catch (e) { toast(e.message || 'Impossible d’ajouter.', { duration: 6000 }); }
      };
      card.replaceChildren(
        h('div', { class: 'ag-act-t' }, h('b', {}, a.label), h('span', {}, a.detail)),
        rich ? preview() : null,
        a.state === 'done' ? h('div', { class: 'ag-act-b' }, h('span', { class: 'ag-act-s' }, a.note || 'Fait'),
          a.noteId ? h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: () => ctx.openNote(a.noteId) }, 'Ouvrir la note') : null)
          : a.state === 'no' ? h('span', { class: 'ag-act-s' }, 'Ignoré')
          : h('div', { class: 'ag-act-b' },
            h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: () => { a.state = 'no'; save(msgs); paint(); } }, 'Ignorer'),
            a.tool === 'make_mindmap' ? h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: () => openMap({ title: a.input.tree.label, tree: a.input.tree, onChange: () => { a.detail = `${a.input.tree.label} · ${countNodes(a.input.tree)} éléments`; save(msgs); paint(); } }) }, 'Voir la carte') : null,
            h('button', { class: 'btn btn-primary sm', type: 'button', onclick: save1 }, rich ? 'Enregistrer en note' : 'Ajouter')));
    };
    paint();
    return card;
  };

  const bubble = (m) => h('div', { class: 'ag-msg ' + m.role },
    m.text ? h('p', {}, ...citedParts(m)) : null,
    ...(m.actions || []).map((a) => actionCard(m, a)),
    m.sources?.length ? sourceList(m) : null);

  const paintList = () => {
    if (!msgs.length) {
      list.replaceChildren(h('div', { class: 'ag-empty' },
        h('b', {}, 'Que veux-tu organiser ?'),
        h('p', {}, 'Je lis seulement ce que tu coches ci-dessus. Avec « Mes notes », seuls les extraits utiles à ta question partent, et je cite mes sources. Je propose, tu valides.'),
        ...['Que dois-je faire en premier aujourd’hui ?', 'Ajoute une tâche : appeler le garage demain à 14h', 'Prépare ma semaine', 'Qu’ai-je noté sur… ? (coche « Mes notes »)'].map((q) =>
          h('button', { class: 'chip-btn', type: 'button', onclick: () => { field.value = q; field.focus(); } }, q))));
    } else list.replaceChildren(...msgs.map(bubble));
  };

  let forced = null;
  const send = async () => {
    const text = field.value.trim();
    if (!text || busy) return;
    if (!available()) { toast('L’agent demande la synchronisation et la fonction serveur du guide.', { duration: 6000 }); return; }
    if (!canAsk()) { toast(`Limite de ${dailyLimit()} demandes atteinte pour aujourd’hui. Elle se règle dans les Réglages.`, { duration: 6000 }); return; }
    busy = true; sendBtn.disabled = true; sendBtn.textContent = '…';
    field.value = ''; draft = '';
    msgs.push({ role: 'user', text });
    paintList();
    list.appendChild(h('div', { class: 'ag-msg assistant ag-wait' }, h('p', {}, 'Je réfléchis…')));
    body.scrollTop = body.scrollHeight;
    try {
      const sources = [];
      const users = msgs.filter((m) => m.role === 'user');
      const question = users.length > 1 && tokens(text).length < 2 ? `${users[users.length - 2].text} ${text}` : text;
      const pinned = forced; forced = null;
      let context = await buildContext(pinned ? [] : read(SCOPE_KEY, ['jour']), new Date(), question, sources);
      if (pinned) context = noteBlock(pinned.noteIds, sources);
      const r = await chat(asHistory(msgs), context);
      noteUse(r.usage);
      const actions = r.actions.map(cleanAction).filter(Boolean).map((a) => ({ ...a, state: '' }));
      if (pinned) actions.forEach((x) => { if (x.tool === 'make_sheet') x.sourceTitles = [...new Set(sources.map((s) => s.title))]; });
      msgs.push({ role: 'assistant', text: r.text, actions, sources });
    } catch (e) {
      msgs.pop();
      field.value = text; draft = text;
      toast(e.status === 404 ? 'La fonction « plume-assistant » n’est pas installée ou pas à jour (voir le guide).' : (e.message || 'L’agent n’a pas répondu.'), { duration: 7000 });
    }
    save(msgs);
    busy = false; sendBtn.disabled = false; sendBtn.textContent = 'Envoyer';
    paintList(); paintStatus();
    body.scrollTop = body.scrollHeight;
  };

  sendBtn.addEventListener('click', send);
  field.addEventListener('input', () => { draft = field.value; field.style.height = 'auto'; field.style.height = Math.min(field.scrollHeight, 140) + 'px'; });
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && e.ctrlKey) { e.preventDefault(); send(); } });
  micBtn?.addEventListener('click', async () => {
    const t = await dictateSheet({ title: 'Parlez à l’agent' });
    if (t) { field.value = (field.value ? field.value + ' ' : '') + t; draft = field.value; field.focus(); }
  });

  extra.replaceChildren(h('div', { class: 'ag-scope' },
    h('span', { class: 'ag-scope-l' }, 'Il voit :'),
    ...SCOPES.map((s) => h('button', { class: 'chip-btn' + (scopes.includes(s.id) ? ' on' : ''), type: 'button', 'aria-pressed': String(scopes.includes(s.id)), onclick: () => {
      const cur = read(SCOPE_KEY, ['jour']);
      write(SCOPE_KEY, cur.includes(s.id) ? cur.filter((x) => x !== s.id) : [...cur, s.id]);
      renderAgent(extra, body, countEl);
    } }, s.label)),
    h('button', { class: 'chip-btn', type: 'button', onclick: () => { msgs = []; save(msgs); paintList(); } }, 'Nouvelle conversation')));

  paintList(); paintStatus();
  body.replaceChildren(list, h('div', { class: 'ag-dock' }, status, h('div', { class: 'ag-row' }, micBtn, field, sendBtn)));
  body.scrollTop = body.scrollHeight;
  if (pendingAsk) { const p = pendingAsk; pendingAsk = null; field.value = p.text; draft = p.text; forced = p; setTimeout(send, 0); }
}
