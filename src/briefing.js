// Briefing : tout ce qui compte pour la journée sur un seul écran.
// Les données locales (tâches, habitudes) s'affichent tout de suite ; météo, trains et actualités arrivent ensuite.
import { APP } from './brand.js';
import { h, toast } from './ui.js';
import { icon } from './icons.js';
import { ctx } from './ctx.js';
import { allTasks, getNote, applyTaskAction } from './store.js';
import { ymd } from './md.js';
import * as cal from './calendar.js';
import { pendingToday, toggleHabitDay } from './habits.js';
import { weatherCard, routeCard, routes } from './outside.js';
import { loadNews, peekNews, topNews, openFeedManager, resetNews } from './news.js';
import { available, cachedSummary, summarizeBriefing } from './assistant.js';

const hhmm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, a, b) => `${n} ${n > 1 ? b : a}`;
const ago = (ts) => {
  if (!ts) return '';
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`;
};
const greeting = () => { const hr = new Date().getHours(); return hr < 5 ? 'Bonne nuit' : hr < 12 ? 'Bonjour' : hr < 18 ? 'Bon après-midi' : 'Bonsoir'; };

/** Tâches du jour : en retard ou prévues aujourd'hui, plus celles sans date écrites dans le journal d'aujourd'hui. */
export function todayTasks(now = new Date()) {
  const today = ymd(now);
  return allTasks().filter((t) => {
    if (t.done) return false;
    if (t.due) return t.due.date <= today;
    const n = getNote(t.noteId);
    return n && n.kind === 'daily' && n.date === today;
  }).sort((a, b) => {
    const la = a.due && a.due.date < today ? 0 : 1, lb = b.due && b.due.date < today ? 0 : 1;
    return la - lb || ((a.due?.time || '99') < (b.due?.time || '99') ? -1 : 1);
  });
}

const mdLite = (text) => {
  const box = h('div', { class: 'bf-ai-text' });
  let ul = null;
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line) { ul = null; continue; }
    const b = /^[-•*]\s+(.*)$/.exec(line);
    if (b) { if (!ul) { ul = h('ul'); box.appendChild(ul); } ul.appendChild(h('li', {}, b[1].replace(/\*\*/g, ''))); }
    else { ul = null; box.appendChild(h('p', {}, line.replace(/\*\*/g, '').replace(/^#+\s*/, ''))); }
  }
  return box;
};

export function renderBriefing(extra, body, countEl) {
  countEl.textContent = '';
  extra.replaceChildren();
  const now = new Date();
  const today = ymd(now);
  const tasks = todayTasks(now);
  const habitsLeft = pendingToday(now);
  const late = tasks.filter((t) => t.due && t.due.date < today).length;
  const g = { events: null, weather: '', train: '' }; // résumé « en un coup d'œil », complété au fil des réponses

  const alerts = h('div', { class: 'bf-alerts' });
  const glance = h('p', { class: 'bf-glance' });
  const addAlert = (key, text, kind = 'warn') => {
    alerts.querySelector(`[data-k="${key}"]`)?.remove();
    alerts.appendChild(h('div', { class: 'bf-alert ' + kind, 'data-k': key, role: 'status' }, text));
  };
  const drawGlance = () => {
    const parts = [];
    parts.push(tasks.length ? plural(tasks.length, 'tâche', 'tâches') + (late ? ` (dont ${late} en retard)` : '') : 'aucune tâche');
    if (g.events !== null) parts.push(g.events ? plural(g.events, 'rendez-vous', 'rendez-vous') : 'pas de rendez-vous');
    if (habitsLeft.length) parts.push(plural(habitsLeft.length, 'habitude à faire', 'habitudes à faire'));
    if (g.weather) parts.push(g.weather);
    if (g.train) parts.push(g.train);
    glance.textContent = cap(parts.join(' · ')) + '.';
  };

  // — Agenda
  const agendaBox = h('div', { class: 'bf-list' });
  const agendaSec = h('section', { class: 'bf-sec', hidden: true }, h('div', { class: 'group' }, 'Rendez-vous'), agendaBox);
  let eventTitles = [];
  (async () => {
    try {
      if ((await cal.permission()) !== 'granted') return;
      const evs = (await cal.eventsByDay(today, 1))[today] || [];
      g.events = evs.length;
      eventTitles = evs.map((e) => `${e.allDay ? 'journée' : hhmm(e.start)} ${e.title}`);
      agendaBox.replaceChildren(...evs.map((e) => h('div', { class: 'bf-row' },
        h('span', { class: 'bf-time' }, e.allDay ? 'Journée' : hhmm(e.start)), h('span', { class: 'bf-txt' }, e.title))));
      agendaSec.hidden = !evs.length;
      drawGlance();
    } catch {}
  })();

  // — Tâches
  const taskSec = h('section', { class: 'bf-sec' }, h('div', { class: 'group' }, 'Tâches'),
    h('div', { class: 'bf-list' }, ...(tasks.length ? tasks.slice(0, 10).map((t) => {
      const isLate = t.due && t.due.date < today;
      return h('div', { class: 'bf-row' },
        h('button', { class: 'bf-check', type: 'button', 'aria-label': `Terminer : ${t.text}`, onclick: () => {
          const r = applyTaskAction(t.noteId, { text: t.text, line: t.line }, 'done');
          toast(r ? `Terminée : ${r.text}` : 'Tâche introuvable');
          ctx.refreshList();
        } }),
        t.due?.time ? h('span', { class: 'bf-time' }, t.due.time) : null,
        h('button', { class: 'bf-txt bf-link', type: 'button', onclick: () => ctx.openNote(t.noteId, { line: t.line }) }, t.text),
        isLate ? h('span', { class: 'bf-late' }, 'en retard') : null);
    }) : [h('p', { class: 'bf-none' }, 'Rien de prévu. Dictez une tâche depuis le widget pour la voir ici.')]),
    tasks.length > 10 ? h('p', { class: 'bf-more' }, `+ ${tasks.length - 10} autres dans Tâches`) : null));

  // — Habitudes
  const habitSec = habitsLeft.length ? h('section', { class: 'bf-sec' }, h('div', { class: 'group' }, 'Habitudes du jour'),
    h('div', { class: 'status-bar bf-habits' }, ...habitsLeft.map((hb) => h('button', { class: 'chip-btn', type: 'button', onclick: () => {
      toggleHabitDay(hb.id, today);
      toast(`${hb.name} : fait`);
      ctx.refreshList();
    } }, hb.name)))) : null;

  // — Météo
  const weather = weatherCard({ onData: (d) => {
    const dl = d.daily;
    const p = dl.precipitation_probability_max?.[0];
    g.weather = `${Math.round(dl.temperature_2m_max[0])}° max` + (p >= 50 ? `, pluie probable (${p} %)` : '');
    if (p >= 60) addAlert('rain', `Pluie probable aujourd’hui (${p} %) : pensez au parapluie.`, 'info');
    drawGlance();
  } });

  // — Trains : les retards importants remontent en alerte
  const trainCards = routes().slice(0, 3).map((r, i) => routeCard(r, i, { onData: (cs) => {
    const bad = cs.filter((c) => (c.from.delay || 0) >= 5);
    if (i === 0 && bad.length) addAlert('train' + i, `Retard ${r.from} → ${r.to} : ` + bad.map((c) => `${hhmm(Date.parse(c.from.departure))} (+${c.from.delay} min)`).join(', '), 'warn');
    if (i === 0 && cs[0]) {
      g.train = `prochain train ${hhmm(Date.parse(cs[0].from.departure))}` + (cs[0].from.delay > 0 ? ` (+${cs[0].from.delay})` : '');
      drawGlance();
    }
  } }));

  // — Actualités
  const newsBox = h('div', { class: 'bf-news' });
  const aiBox = h('div', { class: 'bf-ai' });
  const drawNews = (res) => {
    const items = topNews(res.items, 3).slice(0, 12);
    const bad = Object.values(res.status || {}).filter(Boolean).length;
    newsBox.replaceChildren(
      ...(items.length ? items.map((a) => h('a', { class: 'bf-article', href: a.link, target: '_blank', rel: 'noopener', onclick: (e) => { e.preventDefault(); window.open(a.link, '_blank', 'noopener'); } },
        h('b', {}, a.title), h('small', {}, `${a.source}${a.date ? ' · ' + ago(a.date) : ''}`)))
        : [h('p', { class: 'bf-none' }, 'Aucune actualité pour l’instant. Vérifiez la connexion ou les sources.')]),
      ...(res.old ? [h('p', { class: 'bf-none' }, 'Hors connexion : derniers articles enregistrés.')] : []),
      ...(bad ? [h('p', { class: 'bf-none' }, `${plural(bad, 'source ne répond', 'sources ne répondent')} pas.`)] : []));
    drawAI(items);
  };
  const aiContext = () => {
    const lines = [];
    if (tasks.length) lines.push('Tâches du jour : ' + tasks.slice(0, 10).map((t) => t.text).join(' ; '));
    if (eventTitles.length) lines.push('Rendez-vous : ' + eventTitles.join(' ; '));
    return lines.join('\n');
  };
  const drawAI = (items) => {
    if (!items.length) { aiBox.replaceChildren(); return; }
    const withCtx = localStorage.getItem('plume.aiCtx') === '1';
    const cached = cachedSummary(items, withCtx ? aiContext() : '');
    if (cached) { aiBox.replaceChildren(h('div', { class: 'bf-ai-head' }, h('span', { class: 'bf-ai-ic', html: icon('speech', 16) }), h('b', {}, 'Résumé')), mdLite(cached)); return; }
    if (!available()) { aiBox.replaceChildren(h('p', { class: 'bf-hint' }, `Le résumé rédigé demande la synchronisation (compte ${APP}) et la fonction serveur du guide.`)); return; }
    const chk = h('input', { type: 'checkbox', id: 'bf-ctx', checked: withCtx });
    chk.addEventListener('change', () => { try { localStorage.setItem('plume.aiCtx', chk.checked ? '1' : '0'); } catch {} drawAI(items); });
    const btn = h('button', { class: 'btn btn-quiet', type: 'button' }, 'Résumer avec l’IA');
    btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = 'Rédaction…';
      try {
        const text = await summarizeBriefing(items, chk.checked ? aiContext() : '');
        aiBox.replaceChildren(h('div', { class: 'bf-ai-head' }, h('span', { class: 'bf-ai-ic', html: icon('speech', 16) }), h('b', {}, 'Résumé')), mdLite(text));
      } catch (e) {
        btn.disabled = false; btn.textContent = 'Résumer avec l’IA';
        toast(e.status === 404 ? 'La fonction « plume-assistant » n’est pas installée (voir le guide).' : (e.message || 'Résumé impossible'), { duration: 6000 });
      }
    });
    aiBox.replaceChildren(h('div', { class: 'bf-ai-row' }, btn, h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => ctx.openCollection({ c: 'agent' }) }, 'Demander à l’agent'),
      h('label', { class: 'bf-ctx', for: 'bf-ctx' }, chk, ' avec mes tâches et rendez-vous du jour')),
      h('p', { class: 'bf-hint' }, 'Envoie uniquement les titres d’actualités' + (chk.checked ? ', vos tâches et vos rendez-vous du jour' : '') + ' à votre fonction Supabase, qui interroge Claude. Rien d’autre ne quitte l’appli.'));
  };
  const pending = peekNews();
  if (pending) drawNews(pending); else {
    newsBox.appendChild(h('p', { class: 'bf-none' }, 'Chargement des actualités…'));
    loadNews().then(drawNews, () => newsBox.replaceChildren(h('p', { class: 'bf-none' }, 'Actualités indisponibles.')));
  }

  drawGlance();
  body.replaceChildren(...[
    h('div', { class: 'bf-head' }, h('h2', {}, greeting()), h('span', {}, cap(now.toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' })))),
    glance, alerts, agendaSec, taskSec, habitSec,
    h('section', { class: 'bf-sec' }, h('div', { class: 'group' }, 'Météo'), weather),
    h('section', { class: 'bf-sec' }, h('div', { class: 'group' }, 'Trains', h('span', { class: 'bf-sub' }, 'le 1er trajet déclenche les alertes')), ...trainCards),
    h('section', { class: 'bf-sec' }, h('div', { class: 'group' }, 'Actualités',
      h('button', { class: 'btn btn-quiet sm bf-src', type: 'button', onclick: () => openFeedManager(() => ctx.refreshList()) }, 'Sources')),
      aiBox, newsBox),
    h('div', { class: 'sh-foot' }, h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: () => { resetNews(); ctx.refreshList(); } }, 'Actualiser')),
  ].filter(Boolean));
}
