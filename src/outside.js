// Dehors : météo du jour (Open-Meteo, sans clé) et prochains départs de trains (transport.opendata.ch, sans clé).
import { h, toast, promptDialog } from './ui.js';
import * as tw from './trainwatch.js';
import { icon } from './icons.js';
import { ctx } from './ctx.js';
import { state, setSetting } from './store.js';
import { getJSON, peekJSON, staleJSON, clearNetCache } from './net.js';

export { getJSON };
const stale = staleJSON;

const DEFAULT_CITY = { name: 'Sion', lat: 46.2293, lon: 7.3586 };
const DEFAULT_ROUTES = [{ from: 'Sion', to: 'Martigny' }, { from: 'Martigny', to: 'Sion' }];
export const city = () => state.settings.city || DEFAULT_CITY;
export const routes = () => state.settings.routes || DEFAULT_ROUTES;

const WMO = [
  [[0], '☀️', 'Dégagé'], [[1, 2], '🌤️', 'Peu nuageux'], [[3], '☁️', 'Couvert'], [[45, 48], '🌫️', 'Brouillard'],
  [[51, 53, 55, 56, 57], '🌦️', 'Bruine'], [[61, 63, 65, 66, 67], '🌧️', 'Pluie'], [[71, 73, 75, 77, 85, 86], '🌨️', 'Neige'],
  [[80, 81, 82], '🌦️', 'Averses'], [[95, 96, 99], '⛈️', 'Orage'],
];
export const wmo = (c) => WMO.find(([codes]) => codes.includes(c)) || [[], '🌡️', '—'];

const dayName = (iso, i) => (i === 0 ? "Aujourd'hui" : i === 1 ? 'Demain' : new Date(iso + 'T12:00').toLocaleDateString('fr-CH', { weekday: 'long' }));

function weatherUrl(c) {
  return `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m`
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=4';
}

export function weatherCard({ onData } = {}) {
  const c = city();
  const url = weatherUrl(c);
  const card = h('div', { class: 'ot-card' }, h('p', { class: 'ot-loading' }, 'Chargement de la météo…'));
  const hit = peekJSON(url);
  if (hit) draw(hit, false);
  else getJSON(url).then((d) => draw(d, false), () => { const s = stale(url); if (s) draw(s, true); else card.replaceChildren(h('p', { class: 'ot-err' }, 'Météo indisponible : pas de connexion.')); });
  function draw(d, old) {
    onData?.(d);
    const cur = d.current, dl = d.daily;
    const [, ic, label] = wmo(cur.weather_code);
    card.replaceChildren(...[
      h('div', { class: 'ot-now' },
        h('span', { class: 'ot-ic' }, ic),
        h('div', {}, h('b', { class: 'ot-temp' }, `${Math.round(cur.temperature_2m)}°`), h('span', { class: 'ot-lab' }, `${label} · ressenti ${Math.round(cur.apparent_temperature)}° · vent ${Math.round(cur.wind_speed_10m)} km/h`)),
        h('button', { class: 'chip-btn ot-city', type: 'button', onclick: changeCity }, c.name)),
      h('div', { class: 'ot-days' }, ...dl.time.map((t, i) => h('div', { class: 'ot-day' },
        h('span', { class: 'ot-dn' }, dayName(t, i)), h('span', { class: 'ot-di' }, wmo(dl.weather_code[i])[1]),
        h('span', { class: 'ot-dt' }, `${Math.round(dl.temperature_2m_max[i])}° / ${Math.round(dl.temperature_2m_min[i])}°`),
        h('span', { class: 'ot-dp' }, dl.precipitation_probability_max[i] != null ? `💧 ${dl.precipitation_probability_max[i]} %` : '')))),
      old ? h('p', { class: 'ot-err' }, 'Données enregistrées : pas de connexion.') : null].filter(Boolean));
  }
  return card;
}

async function changeCity() {
  const q = await promptDialog({ title: 'Ville pour la météo', label: 'Nom de la ville', value: city().name, confirm: 'Chercher' });
  if (!q) return;
  try {
    const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=fr`);
    const r = d.results?.[0];
    if (!r) { toast('Ville introuvable'); return; }
    setSetting('city', { name: r.name, lat: r.latitude, lon: r.longitude });
  } catch { toast('Recherche impossible hors connexion'); }
}

const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' }) : '');
const dur = (s) => { const m = /^(\d+)d(\d\d):(\d\d):/.exec(s || ''); return m ? (+m[1] * 24 + +m[2]) * 60 + +m[3] : 0; };
const fmtDur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);

export function routeCard(r, i, { onData } = {}) {
  const url = `https://transport.opendata.ch/v1/connections?from=${encodeURIComponent(r.from)}&to=${encodeURIComponent(r.to)}&limit=4`;
  const list = h('div', { class: 'ot-conns' }, h('p', { class: 'ot-loading' }, '…'));
  const render = (d, old) => {
    const cs = d.connections || [];
    onData?.(cs);
    list.replaceChildren(...(cs.length ? cs.map((c) => {
      const f = c.from, delay = f.delay || 0;
      return h('div', { class: 'ot-conn' },
        h('b', { class: 'ot-dep' }, hhmm(f.departure)),
        delay > 0 ? h('span', { class: 'ot-late' }, `+${delay}`) : null,
        h('span', { class: 'ot-mid' }, `${fmtDur(dur(c.duration))}${c.transfers ? ` · ${c.transfers} corresp.` : ' · direct'}`),
        f.platform ? h('span', { class: 'ot-pf' }, `voie ${f.platform}`) : null);
    }) : [h('p', { class: 'ot-err' }, 'Aucun départ trouvé.')]),
    ...(old ? [h('p', { class: 'ot-err' }, 'Horaires enregistrés : pas de connexion.')] : []));
  };
  const hit = peekJSON(url);
  if (hit) render(hit, false);
  else getJSON(url).then((d) => render(d, false), () => { const s = stale(url); if (s) render(s, true); else list.replaceChildren(h('p', { class: 'ot-err' }, 'Horaires indisponibles : pas de connexion.')); });
  return h('div', { class: 'ot-card' },
    h('div', { class: 'ot-rh' }, h('b', {}, `${r.from} → ${r.to}`),
      h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': `Retirer le trajet ${r.from} vers ${r.to}`, onclick: () => removeRoute(i), html: icon('x', 16) })),
    list, tw.available() ? watchRow(r, i) : null);
}

const saveRoutes = (rs) => { setSetting('routes', rs); tw.syncTrainWatch(); };
const removeRoute = (i) => saveRoutes(routes().filter((_, k) => k !== i));

// Réglage de l'alerte : heure habituelle de départ, jours de semaine, retard minimal.
function watchRow(r, i) {
  const w = r.watch;
  const set = (watch) => saveRoutes(routes().map((x, k) => (k === i ? { ...x, watch } : x)));
  if (!w) {
    return h('button', { class: 'btn btn-quiet sm ot-watch', type: 'button', onclick: async () => {
      const at = await promptDialog({ title: `Alerte ${r.from} → ${r.to}`, label: 'Heure de départ habituelle (ex. 07:40)', value: '07:40', confirm: 'Activer' });
      if (!at) return;
      const m = at.trim().replace('h', ':').match(/^(\d{1,2}):?(\d{2})?$/);
      if (!m || +m[1] > 23 || +(m[2] || 0) > 59) { toast('Heure invalide : essayez 07:40.'); return; }
      set({ at: `${m[1].padStart(2, '0')}:${m[2] || '00'}`, days: tw.WEEKDAYS, min: 5 });
      toast('Alerte activée en semaine, dès 5 min de retard.');
    }, html: `${icon('bell', 15)} <span>Prévenir en cas de retard</span>` });
  }
  return h('div', { class: 'ot-watch on' },
    h('span', {}, `Alerte lun.–ven. vers ${w.at} · dès ${w.min} min`),
    h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: async () => {
      try { toast(await tw.testTrainWatch()); } catch (e) { toast(e.message || 'Test impossible.'); }
    } }, 'Tester'),
    h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: () => set(undefined) }, 'Arrêter'));
}

async function addRoute() {
  const from = await promptDialog({ title: 'Nouveau trajet', label: 'Départ (gare ou arrêt)', confirm: 'Suivant' });
  if (!from) return;
  const to = await promptDialog({ title: 'Nouveau trajet', label: 'Arrivée', confirm: 'Ajouter' });
  if (!to) return;
  saveRoutes([...routes(), { from: from.trim(), to: to.trim() }]);
}

export function renderOutside(extra, body, countEl) {
  countEl.textContent = '';
  extra.replaceChildren();
  body.replaceChildren(
    h('div', { class: 'group' }, 'Météo'),
    weatherCard(),
    h('div', { class: 'group' }, 'Prochains trains'),
    ...routes().map(routeCard),
    h('div', { class: 'sh-foot' }, h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: addRoute }, '+ Ajouter un trajet'),
      h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: () => { clearNetCache(); ctx.refreshList(); } }, 'Actualiser')));
}
