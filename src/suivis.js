// Espace « Suivis » : une page d'ensemble des suivis du quotidien, chaque carte ouvre son écran.
import { h } from './ui.js';
import { icon } from './icons.js';
import { ctx } from './ctx.js';
import { habits, pendingToday, weekCount } from './habits.js';
import { openCount as shoppingOpen } from './shopping.js';
import { isRunning as timerRunning } from './timer.js';
import { monthNote, parseEntries, summarize } from './budget.js';
import { healthNote, parseHealth, sessionsThisWeek } from './health.js';
import { timeEntries, periodRange, summarize as timeSummarize } from './time.js';
import { fmtNum } from './datanote.js';
import { ymd, fmtMinutes } from './md.js';

const plural = (n, a, b) => `${n} ${n > 1 ? b : a}`;

function stats() {
  const now = new Date();
  const hs = habits();
  const left = pendingToday(now).length;
  const out = [];
  out.push({ c: 'habits', ic: 'habit', title: 'Habitudes',
    line: hs.length ? (left ? `${plural(left, 'reste à faire', 'restent à faire')} aujourd’hui` : 'Tout est fait aujourd’hui') : 'Aucune habitude pour l’instant',
    sub: hs.length ? `${hs.reduce((s, x) => s + weekCount(x, now), 0)} validations cette semaine` : 'Ajoutez-en une pour la suivre', alert: left > 0 });
  const hn = healthNote();
  const hl = hn ? parseHealth(hn.body) : { weights: [], sessions: [] };
  const lastW = hl.weights[hl.weights.length - 1];
  out.push({ c: 'health', ic: 'heart', title: 'Santé et sport',
    line: lastW ? `${fmtNum(lastW.kg, 1)} kg` : 'Pas encore de pesée',
    sub: `${plural(sessionsThisWeek(hl.sessions, now), 'séance', 'séances')} cette semaine` });
  const mk = ymd(now).slice(0, 7);
  const bn = monthNote(mk);
  const bs = bn ? summarize(parseEntries(bn.body)) : null;
  out.push({ c: 'budget', ic: 'wallet', title: 'Budget',
    line: bs ? `Solde du mois : ${fmtNum(bs.solde)}` : 'Rien de saisi ce mois-ci',
    sub: bs ? `${fmtNum(bs.dep)} dépensés, ${fmtNum(bs.rev)} reçus` : 'Saisissez une dépense pour commencer' });
  let week = 0;
  try { const [a, b] = periodRange('week', now); week = timeSummarize(timeEntries(a, b)).total || 0; } catch {}
  out.push({ c: 'time', ic: 'clock', title: 'Temps passé', line: timerRunning() ? 'Chronomètre en cours' : `${fmtMinutes(week)} cette semaine`, sub: 'Par note, dossier ou étiquette', alert: timerRunning() });
  out.push({ c: 'timer', ic: 'timer', title: 'Minuteur', line: timerRunning() ? 'En cours' : 'Prêt', sub: 'Focus, pause, temps enregistré' });
  const sc = shoppingOpen();
  out.push({ c: 'shopping', ic: 'cart', title: 'Courses', line: sc ? plural(sc, 'article à acheter', 'articles à acheter') : 'Liste vide', sub: 'Listes partagées avec vos notes', alert: false });
  out.push({ c: 'outside', ic: 'cloud', title: 'Météo et trains', line: 'Trajets, alertes de retard', sub: 'Ouvre les horaires et la météo' });
  out.unshift({ c: 'dash', ic: 'chart', title: 'Tendances', line: 'Bilan de la semaine', sub: 'Habitudes, temps, poids, budget' });
  return out;
}

export function renderSuivis(extra, body, countEl) {
  countEl.textContent = '';
  extra.replaceChildren();
  body.replaceChildren(
    h('div', { class: 'sv-head' }, h('span', {}, 'Ce qui compte, en un coup d’œil')),
    h('div', { class: 'sv-grid' }, ...stats().map((s) =>
      h('button', { class: 'sv-card' + (s.alert ? ' alert' : ''), type: 'button', onclick: () => ctx.openCollection({ c: s.c }) },
        h('span', { class: 'sv-ic', html: icon(s.ic, 20) }),
        h('b', {}, s.title),
        h('span', { class: 'sv-line' }, s.line),
        h('span', { class: 'sv-sub' }, s.sub)))));
}
