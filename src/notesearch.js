// Recherche dans les notes, sur l'appareil : découpe en extraits, classement BM25 léger (français).
// Sert à l'agent : seuls les meilleurs extraits (jamais les notes entières) partent au serveur.
import { liveNotes, DATA_KIND } from './store.js';
import { titleOf } from './md.js';

const STOP = new Set(('les des une est que qui dans pour par sur avec pas plus mais nous vous ils elles leur leurs son ses aux ces cet cette ceci cela quoi donc ont sont ete etre avoir fait fais faire peux peut dois doit comme tout tous toute toutes aussi alors ainsi entre sans sous chez vers dont quel quelle quels quelles mon ma mes ton ta tes the and').split(' '));

const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
// « migrations », « migration » → même racine ; assez doux pour rester prévisible.
const stem = (w) => (w.length > 4 ? w.replace(/(ements?|ement|ations?|ation|euses?|eux|ees?|es|s|x)$/, '') : w);

export function tokens(text) {
  return fold(String(text || '')).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);
}

/** Découpe le corps d'une note en extraits d'environ `max` caractères, en suivant paragraphes et titres. */
export function chunksOf(body, max = 700) {
  const out = [];
  let cur = '';
  const flush = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  for (const para of String(body || '').split(/\n{2,}/)) {
    const p = para.trim();
    if (!p) continue;
    if (p.length > max) { flush(); for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max)); continue; }
    if (cur && (cur.length + p.length > max || /^#{1,3}\s/.test(p))) flush();
    cur += (cur ? '\n\n' : '') + p;
  }
  flush();
  return out;
}

/**
 * Classe les extraits des notes pour une question.
 * Rend [{ id, title, text, score }] : au plus `perNote` extraits par note, `limit` au total, `chars` caractères en tout.
 */
export function searchNotes(query, { limit = 6, perNote = 2, chars = 4500, notes = null } = {}) {
  const q = [...new Set(tokens(query))];
  if (!q.length) return [];
  const docs = [];
  for (const n of notes || liveNotes()) {
    if (DATA_KIND?.has(n.kind) || n.kind === 'template') continue;
    const title = n.title || titleOf(n.body) || 'Sans titre';
    const tt = new Set(tokens(title));
    chunksOf(n.body).forEach((text) => {
      const t = tokens(text);
      if (t.length) docs.push({ id: n.id, title, text, t, tt, updatedAt: n.updatedAt || 0, kind: n.kind });
    });
  }
  if (!docs.length) return [];
  const N = docs.length, avg = docs.reduce((s, d) => s + d.t.length, 0) / N;
  const df = new Map();
  for (const w of q) df.set(w, docs.reduce((c, d) => c + (d.t.includes(w) ? 1 : 0), 0));
  const newest = Math.max(...docs.map((d) => d.updatedAt), 1);
  const scored = docs.map((d) => {
    let s = 0, hits = 0;
    for (const w of q) {
      const f = d.t.filter((x) => x === w).length;
      if (f) hits++;
      const idf = Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.t.length / avg))));
      if (d.tt.has(w)) s += idf * 0.8;
    }
    if (!hits) return null;
    s *= 0.85 + 0.15 * (hits / q.length);        // préfère les extraits qui couvrent plusieurs mots de la question
    s *= 0.97 + 0.03 * (d.updatedAt / newest);   // à score égal, le plus récent
    return { id: d.id, title: d.title, text: d.text, score: s };
  }).filter(Boolean).sort((a, b) => b.score - a.score);
  const per = new Map(), out = [];
  let used = 0;
  for (const c of scored) {
    if (out.length >= limit) break;
    if ((per.get(c.id) || 0) >= perNote) continue;
    if (used + c.text.length > chars) continue;
    per.set(c.id, (per.get(c.id) || 0) + 1);
    used += c.text.length;
    out.push(c);
  }
  return out;
}
