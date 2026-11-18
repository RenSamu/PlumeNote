// Actualités : flux RSS / Atom choisis par l'utilisateur. Le titre et un court extrait suffisent ; rien n'est envoyé ailleurs.
import { h, toast, openSheet } from './ui.js';
import { icon } from './icons.js';
import { state, setSetting } from './store.js';
import { getText } from './net.js';

export const DEFAULT_FEEDS = [
  { name: 'Le Temps', url: 'https://www.letemps.ch/articles.rss' },
  { name: 'RTS Info', url: 'https://www.rts.ch/info/?format=rss/news' },
  { name: 'Le Monde', url: 'https://www.lemonde.fr/rss/une.xml' },
  { name: 'Korben', url: 'https://korben.info/feed' },
  { name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
];
export const SUGGESTIONS = [
  { name: 'Numerama', url: 'https://www.numerama.com/feed/' },
  { name: 'France 24', url: 'https://www.france24.com/fr/rss' },
  { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { name: 'Hacker News', url: 'https://hnrss.org/frontpage' },
];
export const feeds = () => state.settings.feeds || DEFAULT_FEEDS;

const KEY = 'plume.news';
const TTL = 30 * 60 * 1000;
let memo = null; // { at, items, status }
function stored() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }

const plain = (html) => {
  if (!html) return '';
  const d = new DOMParser().parseFromString(String(html), 'text/html');
  return (d.body.textContent || '').replace(/\s+/g, ' ').trim();
};

/** Lit un flux RSS 2.0 ou Atom. Rend [{ title, link, date, summary }]. */
export function parseFeed(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('Flux illisible');
  const nodes = [...doc.querySelectorAll('item, entry')];
  if (!nodes.length) throw new Error('Aucun article dans ce flux');
  const first = (e, ...tags) => { for (const t of tags) { const n = e.getElementsByTagName(t)[0]; if (n && n.textContent.trim()) return n.textContent.trim(); } return ''; };
  return nodes.slice(0, 10).map((e) => {
    let link = '';
    for (const l of e.getElementsByTagName('link')) { const href = l.getAttribute('href'); if (href && (!l.getAttribute('rel') || l.getAttribute('rel') === 'alternate')) { link = href; break; } if (!href && l.textContent.trim()) { link = l.textContent.trim(); break; } }
    return {
      title: plain(first(e, 'title')),
      link,
      date: Date.parse(first(e, 'pubDate', 'published', 'updated', 'dc:date', 'date')) || 0,
      summary: plain(first(e, 'description', 'summary', 'content:encoded', 'content')).slice(0, 300),
    };
  }).filter((a) => a.title && /^https?:\/\//i.test(a.link));
}

/** Charge tous les flux en parallèle. status[url] = null (ok) ou message d'erreur. */
export async function loadNews({ force = false } = {}) {
  if (!force && memo && Date.now() - memo.at < TTL) return memo;
  const list = feeds();
  const status = {};
  const results = await Promise.all(list.map(async (f) => {
    try {
      const items = parseFeed(await getText(f.url, { ttl: force ? 0 : TTL, accept: 'application/rss+xml, application/atom+xml, text/xml' }));
      status[f.url] = null;
      return items.map((a) => ({ ...a, source: f.name }));
    } catch (e) { status[f.url] = e?.message || 'Indisponible'; return []; }
  }));
  const items = results.flat();
  if (!items.length) { // hors connexion : dernière lecture connue
    const old = stored();
    if (old?.items?.length) { memo = { at: 0, items: old.items, status, old: true }; return memo; }
  } else { try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), items: items.slice(0, 60) })); } catch {} }
  memo = { at: Date.now(), items, status };
  return memo;
}
export const peekNews = () => (memo && Date.now() - memo.at < TTL ? memo : null);
export const resetNews = () => { memo = null; };

/** Articles à afficher : les plus récents par source, puis tous triés par date. */
export function topNews(items, perSource = 3) {
  const count = {};
  return items
    .slice().sort((a, b) => b.date - a.date)
    .filter((a) => (count[a.source] = (count[a.source] || 0) + 1) <= perSource);
}

export function openFeedManager(onChange) {
  openSheet({
    title: 'Sources d’actualités',
    content: (body) => {
      const list = h('div', { class: 'nw-feeds' });
      const draw = () => {
        const st = memo?.status || {};
        list.replaceChildren(...feeds().map((f, i) => h('div', { class: 'nw-feed' },
          h('span', { class: 'nw-dot ' + (f.url in st ? (st[f.url] ? 'bad' : 'ok') : '') , title: st[f.url] || '' }),
          h('span', { class: 'nw-fn' }, h('b', {}, f.name), h('small', {}, st[f.url] ? st[f.url] : f.url)),
          h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': `Retirer ${f.name}`, html: icon('x', 16), onclick: () => { setSetting('feeds', feeds().filter((_, k) => k !== i)); resetNews(); draw(); onChange?.(); } }))));
        if (!feeds().length) list.appendChild(h('p', { class: 'nw-none' }, 'Aucune source. Ajoutez-en une ci-dessous.'));
      };
      const name = h('input', { class: 'field', type: 'text', placeholder: 'Nom (ex. Le Nouvelliste)', 'aria-label': 'Nom de la source' });
      const url = h('input', { class: 'field', type: 'url', placeholder: 'Adresse du flux RSS (https://…)', 'aria-label': 'Adresse du flux', autocapitalize: 'off' });
      const add = (f) => {
        if (!/^https:\/\/.+/i.test(f.url)) { toast('L’adresse doit commencer par https://'); return; }
        if (feeds().some((x) => x.url === f.url)) { toast('Source déjà présente'); return; }
        setSetting('feeds', [...feeds(), { name: f.name || new URL(f.url).hostname.replace(/^www\./, ''), url: f.url }]);
        resetNews(); draw(); onChange?.();
      };
      draw();
      return h('div', { class: 'nw-mgr' }, list,
        h('div', { class: 'nw-add' }, name, url, h('button', { class: 'btn btn-primary sm', type: 'button', onclick: () => { add({ name: name.value.trim(), url: url.value.trim() }); name.value = ''; url.value = ''; } }, 'Ajouter')),
        h('p', { class: 'nw-sub' }, 'Suggestions'),
        h('div', { class: 'status-bar' }, ...SUGGESTIONS.map((s) => h('button', { class: 'chip-btn', type: 'button', onclick: () => add(s) }, '+ ' + s.name))),
        h('div', { class: 'nw-reset' }, h('button', { class: 'btn btn-quiet sm', type: 'button', onclick: () => { setSetting('feeds', null); resetNews(); draw(); onChange?.(); } }, 'Rétablir la liste de départ')));
    },
  });
}
