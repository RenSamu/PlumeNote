// Assistant : résumé rédigé par une fonction serveur (Supabase Edge Function « plume-assistant »).
// Rien ne part sans un geste de l'utilisateur : le bouton « Résumer ». Par défaut, seuls les titres et extraits
// d'actualités sont envoyés ; les tâches et rendez-vous du jour ne le sont que si l'option est cochée.
import { callFunction, isSignedIn } from './sync.js';
import { ymd } from './md.js';

const KEY = 'plume.briefAI';
// `__PLUME_AI__` : fausse fonction serveur pour les tests automatiques.
const fake = () => globalThis.__PLUME_AI__ || null;
export const available = () => !!fake() || isSignedIn();

function cacheKey(news, context) {
  const s = news.map((n) => n.title).join('|') + '#' + (context || '');
  let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return String(h);
}
export function cachedSummary(news, context) {
  try { const c = JSON.parse(localStorage.getItem(KEY)); return c && c.day === ymd(new Date()) && c.key === cacheKey(news, context) ? c.text : null; } catch { return null; }
}

/** Demande le résumé. `context` : texte facultatif (tâches/rendez-vous du jour), déjà choisi par l'utilisateur. */
export async function summarizeBriefing(news, context = '') {
  const items = news.slice(0, 24).map((n) => ({ source: n.source, title: n.title, summary: (n.summary || '').slice(0, 200) }));
  const payload = { kind: 'briefing', news: items, context: context.slice(0, 2500) };
  const out = fake() ? await fake()(payload) : await callFunction('plume-assistant', payload);
  const text = String(out?.text || '').trim();
  if (!text) throw new Error('Réponse vide');
  try { localStorage.setItem(KEY, JSON.stringify({ day: ymd(new Date()), key: cacheKey(news, context), text })); } catch {}
  return text;
}

/** Un échange avec l'agent. Rend { text, actions, usage } ; les actions ne sont que des propositions. */
export async function chat(messages, context = '') {
  const payload = { kind: 'chat', messages: messages.slice(-12).map((m) => ({ role: m.role, content: String(m.content).slice(0, 2000) })), context: context.slice(0, 9000) };
  const out = fake() ? await fake()(payload) : await callFunction('plume-assistant', payload);
  if (out?.error) throw new Error(out.error);
  return { text: String(out?.text || '').trim(), actions: Array.isArray(out?.actions) ? out.actions : [], usage: out?.usage || null };
}
