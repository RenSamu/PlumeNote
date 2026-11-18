// Accès réseau pour les vues « dehors » (météo, trains, actualités).
// Sur l'APK, CapacitorHttp passe par le réseau natif (pas de limite CORS) ; dans un navigateur, fetch.
// `__PLUME_HTTP__` : faux accès réseau pour les tests automatiques (rend le texte brut).
import { Capacitor, CapacitorHttp } from '@capacitor/core';

const TTL = 20 * 60 * 1000;
const cache = new Map(); // url → { at, text }

export async function getText(url, { ttl = TTL, accept } = {}) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.text;
  let text;
  if (globalThis.__PLUME_HTTP__) text = await globalThis.__PLUME_HTTP__(url);
  else if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.get({ url, connectTimeout: 6000, readTimeout: 9000, responseType: 'text', headers: accept ? { Accept: accept } : {} });
    if (r.status >= 400) throw new Error('HTTP ' + r.status);
    text = typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
  } else {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      text = await res.text();
    } finally { clearTimeout(t); }
  }
  cache.set(url, { at: Date.now(), text });
  return text;
}

export async function getJSON(url) {
  const data = JSON.parse(await getText(url));
  try { localStorage.setItem('plume.http:' + url, JSON.stringify({ at: Date.now(), data })); } catch {}
  return data;
}

/** Donnée JSON déjà en mémoire (rendu immédiat sans clignotement), ou null. */
export function peekJSON(url) {
  const hit = cache.get(url);
  if (!hit || Date.now() - hit.at >= TTL) return null;
  try { return JSON.parse(hit.text); } catch { return null; }
}
/** Dernière donnée enregistrée, même ancienne (affichage hors connexion). */
export function staleJSON(url) { try { return JSON.parse(localStorage.getItem('plume.http:' + url))?.data || null; } catch { return null; } }
export const clearNetCache = () => cache.clear();
