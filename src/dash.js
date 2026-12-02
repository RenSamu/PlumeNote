// Tendances : habitudes, temps, poids, sport et budget sur 7, 30 ou 90 jours, plus un bilan rédigé par l'agent.
import { h, toast } from './ui.js';
import { icon } from './icons.js';
import { ctx } from './ctx.js';
import { habits, parseHabit, streak } from './habits.js';
import { timeEntries } from './time.js';
import { healthNote, parseHealth } from './health.js';
import { monthNote, parseEntries } from './budget.js';
import { fmtNum } from './datanote.js';
import { ymd, parseYmd, addDays, startOfDay, fmtMinutes } from './md.js';
import { createNoteTitled, setBody } from './store.js';
import { chat, available } from './assistant.js';
import { canAsk, noteUse } from './agent.js';
import { dayKeys, habitStats, timeStats, weightStats, sessionStats, byWeek, budgetStats, bilanContext } from './stats.js';

const PERIODS = [[7, '7 jours'], [30, '30 jours'], [90, '90 jours']];
const KEY_P = 'plume.dashPeriod', KEY_B = 'plume.dashBilan';
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const NS = 'http://www.w3.org/2000/svg';
const svg = (w, hh, inner, label) => h('div', { class: 'ds-chart', role: 'img', 'aria-label': label, html: `<svg viewBox="0 0 ${w} ${hh}" width="100%" preserveAspectRatio="none" xmlns="${NS}">${inner}</svg>` });
const W = 320, H = 70;

/** Barres : une par valeur ; `keys` sert aux repères de dates. */
function bars(values, { max = Math.max(1, ...values), cls = 'ds-bar' } = {}) {
  const n = values.length, gap = n > 40 ? 0.5 : 2, bw = (W - gap * (n - 1)) / n;
  const inner = values.map((v, i) => {
    const bh = v > 0 ? Math.max(2, (v / max) * (H - 4)) : 0;
    return `<rect class="${cls}" x="${(i * (bw + gap)).toFixed(2)}" y="${(H - bh).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="1.5"/>`;
  }).join('') + `<line class="ds-base" x1="0" x2="${W}" y1="${H}" y2="${H}"/>`;
  return inner;
}

function line(points, n) {
  if (!points.length) return '';
  const ys = points.map((p) => p.kg), lo = Math.min(...ys), hi = Math.max(...ys), span = Math.max(0.6, hi - lo);
  const pad = 8, x = (i) => (n <= 1 ? W / 2 : (i / (n - 1)) * (W - 2 * pad) + pad), y = (kg) => pad + (1 - (kg - lo) / span) * (H - 2 * pad);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.i).toFixed(1)} ${y(p.kg).toFixed(1)}`).join('');
  return `<path class="ds-line" d="${path}" fill="none"/>` + points.map((p) => `<circle class="ds-dot" cx="${x(p.i).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="2.6"/>`).join('');
}

const label = (k) => { const d = parseYmd(k); return d ? d.toLocaleDateString('fr-CH', { day: 'numeric', month: 'short' }) : k; };
const axis = (keys) => h('div', { class: 'ds-axis' }, h('span', {}, label(keys[0])), h('span', {}, 'aujourd’hui'));

function card(title, big, sub, ...rest) {
  return h('section', { class: 'ds-card' },
    h('div', { class: 'ds-hd' }, h('b', {}, title), h('span', { class: 'ds-big' }, big)),
    sub ? h('div', { class: 'ds-sub' }, sub) : null, ...rest);
}
const emptyCard = (title, msg, c) => h('section', { class: 'ds-card ds-empty' }, h('b', {}, title), h('p', {}, msg), c ? h('button', { class: 'ds-link', type: 'button', onclick: () => ctx.openCollection({ c }) }, 'Ouvrir') : null);

/** Toutes les statistiques de la période, calculées depuis les notes. */
export function collect(n, now = new Date()) {
  const keys = dayKeys(n, now);
  const hs = habits();
  const habitS = habitStats(hs, keys);
  const [a, b] = [parseYmd(keys[0]), addDays(parseYmd(keys[n - 1]), 1)];
  const time = timeStats(timeEntries(a, b), keys);
  const hn = healthNote();
  const hl = hn ? parseHealth(hn.body) : { weights: [], sessions: [] };
  const weight = weightStats(hl.weights, keys), sessions = sessionStats(hl.sessions, keys);
  const entries = {};
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1), m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const note = monthNote(m); entries[m] = note ? parseEntries(note.body) : [];
  }
  return { keys, hs, habits: habitS, time, weight, sessions, budget: budgetStats(entries, now, 6) };
}

// ——— Bilan rédigé par l'agent ———
const isoWeek = (now) => { const d = startOfDay(now); const m = addDays(d, -((d.getDay() + 6) % 7)); return ymd(m); };
const BILAN_ASK = 'Rédige mon bilan de la semaine à partir de ces chiffres : 3 à 5 phrases, en français, ton posé. Dis ce qui va bien, ce qui glisse, et propose une seule chose à essayer la semaine prochaine. N’invente aucun chiffre et ne propose aucune action à créer.';

async function writeBilan(box, now) {
  if (!available()) { toast('Connectez-vous pour demander un bilan.'); return; }
  if (!canAsk()) { toast('Limite quotidienne de l’agent atteinte.'); return; }
  const week = collect(7, now);
  const context = bilanContext(week);
  box.replaceChildren(h('p', { class: 'ds-wait' }, 'L’agent rédige votre bilan…'));
  try {
    const r = await chat([{ role: 'user', content: BILAN_ASK }], context);
    noteUse(r.usage);
    const text = r.text || 'Pas de réponse de l’agent.';
    lsSet(KEY_B, { week: isoWeek(now), text, at: Date.now() });
  } catch (e) { toast('Bilan impossible : ' + (e.message || 'erreur')); }
  fillBilan(box, now);
}

function fillBilan(box, now) {
  const saved = lsGet(KEY_B, null);
  const fresh = saved && saved.week === isoWeek(now);
  const btn = (txt, fn, cls = '') => h('button', { class: 'ds-btn ' + cls, type: 'button', onclick: fn }, txt);
  if (!fresh) {
    box.replaceChildren(
      h('p', { class: 'ds-note' }, 'L’agent lit uniquement les chiffres de la semaine, jamais le texte de vos notes.'),
      btn('Rédiger mon bilan', () => writeBilan(box, now), 'primary'));
    return;
  }
  box.replaceChildren(
    h('p', { class: 'ds-text' }, saved.text),
    h('div', { class: 'ds-actions' },
      btn('Enregistrer en note', () => {
        const d = createNoteTitled(`Bilan de la semaine du ${label(saved.week)}`, { extra: '#bilan' });
        setBody(d.id, `# Bilan de la semaine du ${label(saved.week)}\n#bilan\n\n${saved.text}\n`);
        toast('Bilan enregistré en note.'); ctx.openNote(d.id);
      }),
      btn('Refaire', () => writeBilan(box, now))));
}

export function renderDash(extra, body, countEl) {
  countEl.textContent = '';
  extra.replaceChildren();
  const now = new Date();
  const n = PERIODS.some(([v]) => v === lsGet(KEY_P, 30)) ? lsGet(KEY_P, 30) : 30;
  const s = collect(n, now);

  const seg = h('div', { class: 'ds-seg', role: 'group', 'aria-label': 'Période' }, ...PERIODS.map(([v, t]) =>
    h('button', { type: 'button', class: v === n ? 'on' : '', 'aria-pressed': String(v === n), onclick: () => { lsSet(KEY_P, v); renderDash(extra, body, countEl); } }, t)));

  const bilanBox = h('div', { class: 'ds-bilan-body' });
  fillBilan(bilanBox, now);
  const cards = [];

  // Habitudes
  if (!s.hs.length) cards.push(emptyCard('Habitudes', 'Aucune habitude suivie pour l’instant.', 'habits'));
  else {
    const pct = Math.round((s.habits.rate || 0) * 100);
    cards.push(card('Habitudes', `${pct} %`, `de l’objectif tenu sur ${n} jours`,
      svg(W, H, bars(s.habits.perDay, { max: s.hs.length }), `Habitudes validées par jour, ${pct} % de l’objectif`), axis(s.keys),
      h('ul', { class: 'ds-rows' }, ...s.habits.rows.map((r) => h('li', {},
        h('span', { class: 'ds-name' }, r.name),
        h('span', { class: 'ds-meter', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.round(r.rate * 100)}%` })),
        h('span', { class: 'ds-val' }, `${r.done}/${r.expected}`),
        h('span', { class: 'ds-streak' }, (() => { const hb = s.hs.find((x) => x.id === r.id); const k = hb ? streak(hb, now) : null; return k && k.n > 1 ? `${k.n} ${k.unit === 'j' ? 'j' : 'sem.'} de suite` : ''; })()))))));
  }
  // Temps
  if (!s.time.total) cards.push(emptyCard('Temps passé', 'Rien de saisi sur cette période. Ajoutez une durée dans une note, par exemple « temps: 1h30 ».', 'time'));
  else {
    const vals = n > 30 ? byWeek(s.time.perDay) : s.time.perDay;
    cards.push(card('Temps passé', fmtMinutes(s.time.total), `${s.time.activeDays} ${s.time.activeDays > 1 ? "jours avec" : "jour avec"} du temps saisi` + (n > 30 ? ', par semaine' : ''),
      svg(W, H, bars(vals), 'Temps passé'), axis(s.keys),
      s.time.top.length ? h('div', { class: 'ds-chips' }, ...s.time.top.map(([c, m]) => h('span', { class: 'ds-chip' }, `${c} · ${fmtMinutes(m)}`))) : null));
  }
  // Poids
  if (!s.weight.pts.length) cards.push(emptyCard('Poids', 'Aucune pesée sur cette période.', 'health'));
  else {
    const d = s.weight.delta;
    cards.push(card('Poids', `${fmtNum(s.weight.last, 1)} kg`, d == null ? 'Une seule pesée sur la période' : `${d > 0 ? '+' : ''}${fmtNum(d, 1)} kg depuis le ${label(s.weight.pts[0].date)}`,
      svg(W, H, line(s.weight.pts, n), `Courbe de poids, ${fmtNum(s.weight.last, 1)} kg`), axis(s.keys)));
  }
  // Sport
  cards.push(s.sessions.count
    ? card('Séances de sport', String(s.sessions.count), `${s.sessions.perWeek} par semaine` + (s.sessions.minutes ? `, ${fmtMinutes(s.sessions.minutes)} au total` : ''),
      svg(W, H, bars(n > 30 ? byWeek(s.sessions.perDay) : s.sessions.perDay), 'Séances de sport'), axis(s.keys))
    : emptyCard('Séances de sport', 'Aucune séance sur cette période.', 'health'));
  // Budget
  const bud = s.budget;
  if (!bud.rows.some((r) => r.dep || r.rev)) cards.push(emptyCard('Budget', 'Aucun mouvement saisi sur les derniers mois.', 'budget'));
  else {
    const cur = bud.current;
    cards.push(card('Budget', fmtNum(cur.dep), `dépensés ce mois, ${fmtNum(cur.rev)} reçus`,
      svg(W, H, bars(bud.rows.map((r) => r.dep)), 'Dépenses par mois'),
      h('div', { class: 'ds-axis' }, h('span', {}, bud.rows[0].month), h('span', {}, bud.rows[bud.rows.length - 1].month)),
      cur.cats.length ? h('div', { class: 'ds-chips' }, ...cur.cats.slice(0, 3).map(([c, v]) => h('span', { class: 'ds-chip' }, `${c} · ${fmtNum(v)}`))) : null));
  }

  body.replaceChildren(
    h('div', { class: 'sv-head' }, h('span', {}, 'Comment ça évolue')),
    h('div', { class: 'ds-top' }, seg),
    h('section', { class: 'ds-bilan' }, h('div', { class: 'ds-hd' }, h('b', {}, 'Bilan de la semaine'), h('span', { class: 'ds-ic', html: icon('speech', 16) })), bilanBox),
    h('div', { class: 'ds-grid' }, ...cards));
}
