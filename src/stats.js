// Calculs des tendances (sans affichage) : prennent des données en argument, donc faciles à tester.
import { ymd, addDays, startOfDay } from './md.js';

/** Les `n` derniers jours, du plus ancien au plus récent, sous forme de clés AAAA-MM-JJ. */
export const dayKeys = (n, now = new Date()) => Array.from({ length: n }, (_, i) => ymd(addDays(startOfDay(now), i - n + 1)));

/** Habitudes : par habitude, les jours validés sur la période et l'objectif attendu (N par semaine). */
export function habitStats(habits, keys) {
  const rows = habits.map((hb) => {
    const marks = keys.map((k) => hb.days.has(k));
    const done = marks.filter(Boolean).length;
    const expected = Math.max(1, Math.round((hb.perWeek * keys.length) / 7));
    return { id: hb.id, name: hb.name, perWeek: hb.perWeek, marks, done, expected, rate: Math.min(1, done / expected) };
  });
  const perDay = keys.map((_, i) => rows.filter((r) => r.marks[i]).length);
  const rate = rows.length ? rows.reduce((s, r) => s + r.rate, 0) / rows.length : null;
  return { rows, perDay, rate };
}

/** Temps passé : minutes par jour, total, et les trois clients ou sujets les plus présents. */
export function timeStats(entries, keys) {
  const idx = new Map(keys.map((k, i) => [k, i]));
  const perDay = keys.map(() => 0);
  const by = new Map();
  for (const e of entries) {
    if (!idx.has(e.date)) continue;
    perDay[idx.get(e.date)] += e.minutes;
    by.set(e.client, (by.get(e.client) || 0) + e.minutes);
  }
  const total = perDay.reduce((s, v) => s + v, 0);
  return { perDay, total, top: [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3), activeDays: perDay.filter((v) => v > 0).length };
}

/** Poids : points dans la période (un par jour, la dernière pesée du jour), premier, dernier, écart. */
export function weightStats(weights, keys) {
  const first = keys[0], last = keys[keys.length - 1];
  const perDay = new Map();
  for (const w of weights) if (w.date >= first && w.date <= last) perDay.set(w.date, w.kg);
  const pts = [...perDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, kg]) => ({ date, kg, i: keys.indexOf(date) }));
  if (!pts.length) return { pts, first: null, last: null, delta: null };
  const f = pts[0].kg, l = pts[pts.length - 1].kg;
  return { pts, first: f, last: l, delta: pts.length > 1 ? Math.round((l - f) * 10) / 10 : null };
}

/** Séances de sport : nombre, minutes, et répartition par jour. */
export function sessionStats(sessions, keys) {
  const idx = new Map(keys.map((k, i) => [k, i]));
  const perDay = keys.map(() => 0);
  let count = 0, minutes = 0;
  for (const s of sessions) {
    if (!idx.has(s.date)) continue;
    perDay[idx.get(s.date)] += 1; count++; minutes += s.min || 0;
  }
  return { count, minutes, perDay, perWeek: Math.round((count / keys.length) * 7 * 10) / 10 };
}

/** Regroupe une série journalière en tranches de 7 jours (la dernière tranche se termine aujourd'hui). */
export function byWeek(perDay) {
  const out = [];
  for (let end = perDay.length; end > 0; end -= 7) out.unshift(perDay.slice(Math.max(0, end - 7), end).reduce((s, v) => s + v, 0));
  return out;
}

/** Budget : dépenses et revenus par mois, pour les `n` derniers mois (du plus ancien au plus récent). */
export function budgetStats(entriesByMonth, now = new Date(), n = 6) {
  const months = Array.from({ length: n }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const rows = months.map((m) => {
    let dep = 0, rev = 0;
    const cats = new Map();
    for (const e of entriesByMonth[m] || []) {
      if (e.amount < 0) { dep += -e.amount; cats.set(e.cat, (cats.get(e.cat) || 0) + -e.amount); } else rev += e.amount;
    }
    return { month: m, dep, rev, cats: [...cats.entries()].sort((a, b) => b[1] - a[1]) };
  });
  return { rows, current: rows[rows.length - 1] };
}

const num = (v, d = 0) => String(Math.round(v * 10 ** d) / 10 ** d).replace('.', ',');
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`);

/** Résumé en chiffres pour le bilan de l'agent : aucun texte de note, uniquement des valeurs. */
export function bilanContext({ keys, habits, time, weight, sessions, budget }) {
  const lines = [`Période : du ${keys[0]} au ${keys[keys.length - 1]} (${keys.length} jours).`];
  if (habits.rows.length) {
    lines.push(`Habitudes (${Math.round((habits.rate || 0) * 100)} % de l’objectif en moyenne) : ` + habits.rows.map((r) => `${r.name} ${r.done}/${r.expected}`).join(' ; '));
  } else lines.push('Habitudes : aucune suivie.');
  lines.push(time.total ? `Temps passé : ${hm(time.total)} sur ${time.activeDays} jours` + (time.top.length ? ` (surtout : ${time.top.map(([c, m]) => `${c} ${hm(m)}`).join(', ')})` : '') : 'Temps passé : rien de saisi.');
  lines.push(weight.pts.length ? `Poids : ${num(weight.first, 1)} kg → ${num(weight.last, 1)} kg` + (weight.delta != null ? ` (${weight.delta > 0 ? '+' : ''}${num(weight.delta, 1)} kg)` : '') + `, ${weight.pts.length} pesée(s).` : 'Poids : aucune pesée.');
  lines.push(`Séances de sport : ${sessions.count}` + (sessions.minutes ? ` (${hm(sessions.minutes)} au total)` : '') + '.');
  if (budget?.current && (budget.current.dep || budget.current.rev)) {
    const c = budget.current;
    lines.push(`Budget du mois en cours : ${num(c.dep)} dépensés, ${num(c.rev)} reçus` + (c.cats.length ? ` (principales dépenses : ${c.cats.slice(0, 3).map(([k, v]) => `${k} ${num(v)}`).join(', ')})` : '') + '.');
  }
  return lines.join('\n');
}
