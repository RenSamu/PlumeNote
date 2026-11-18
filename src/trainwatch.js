// Alertes de retard de train en arrière-plan (Android) : la liste des trajets surveillés est confiée à une
// tâche native qui interroge transport.opendata.ch toutes les ~15 min, uniquement autour de l'heure choisie.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { state } from './store.js';

const Native = registerPlugin('PlumeNative');
const bridge = () => globalThis.__PLUME_NATIVE__ || (Capacitor.isNativePlatform() ? Native : null);

export const available = () => !!bridge();
export const WEEKDAYS = [1, 2, 3, 4, 5];

/** Trajets surveillés, au format attendu par la tâche native. */
export function watchList(routes = state.settings.routes || []) {
  return routes.filter((r) => r.watch && /^\d{1,2}:\d{2}$/.test(r.watch.at || ''))
    .map((r) => ({ from: r.from, to: r.to, at: r.watch.at, days: r.watch.days || WEEKDAYS, min: r.watch.min || 5 }));
}

export async function syncTrainWatch() {
  const b = bridge();
  if (!b) return;
  try { await b.setTrainWatch({ json: JSON.stringify(watchList()) }); }
  catch (e) { console.warn('Alertes de train indisponibles', e); }
}

/** Test : notification immédiate avec le prochain départ de chaque trajet surveillé. */
export async function testTrainWatch() {
  const b = bridge();
  if (!b) throw new Error('Disponible seulement dans l’appli Android.');
  await b.setTrainWatch({ json: JSON.stringify(watchList()) });
  return (await b.checkTrainsNow()).message;
}
