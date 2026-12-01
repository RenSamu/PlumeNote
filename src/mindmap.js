// Cartes mentales : une carte est une note (titre + liste à puces) ; la liste est la source de vérité.
// Ce module lit une note en arbre, le réécrit en liste, le dispose en SVG et permet de le corriger.
import { h, openSheet, promptDialog, confirmDialog, toast } from './ui.js';
import { icon } from './icons.js';

export const MAP_TAG = '#carte';
const MAX_DEPTH = 5;
const clipLabel = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);

// ——— Texte ⇄ arbre ———

const cleanLabel = (s) => clipLabel(String(s).replace(/^\[[ xX]\]\s+/, '').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a).replace(/[*_`]+/g, ''));

/** Lit un corps de note. Rend { title, tree, editable } ; tree = { label, children: [{ label, children }] }. */
export function parseMap(body) {
  const lines = String(body || '').split('\n');
  let title = '';
  const root = { label: '', children: [] };
  const stack = [{ depth: -1, node: root }];
  let headNode = null;
  let editable = true;
  let tagSeen = false;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    const t = /^#\s+(.*)$/.exec(line);
    if (t && !title) { title = clipLabel(t[1]); continue; }
    if (line.trim().toLowerCase() === MAP_TAG) { tagSeen = true; continue; }
    const hd = /^#{2,4}\s+(.*)$/.exec(line);
    if (hd) { editable = false; headNode = { label: cleanLabel(hd[1]), children: [] }; root.children.push(headNode); stack.length = 1; stack.push({ depth: -1, node: headNode, base: true }); continue; }
    const li = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      const indent = li[1].replace(/\t/g, '  ').length;
      const depth = Math.min(MAX_DEPTH, Math.floor(indent / 2));
      while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop();
      const parent = stack[stack.length - 1].node;
      const node = { label: cleanLabel(li[2]), children: [] };
      if (node.label) { parent.children.push(node); stack.push({ depth, node }); }
      continue;
    }
    editable = false; // un paragraphe : la note n'est pas une carte « pure », on n'y réécrit rien
  }
  root.label = title || 'Carte';
  if (!tagSeen) editable = false;
  return { title: root.label, tree: root, editable };
}

const listOf = (children, depth = 0) => children.flatMap((c) => [`${'  '.repeat(depth)}- ${clipLabel(c.label)}`, ...listOf(c.children || [], depth + 1)]);

/** Corps de note d'une carte : titre, étiquette #carte, puis la liste. */
export function mapNoteBody(title, tree) {
  return `# ${clipLabel(title) || 'Carte'}\n\n${MAP_TAG}\n\n${listOf(tree.children || []).join('\n')}\n`;
}

/** Arbre sûr à partir de la sortie de l'agent (profondeur et tailles bornées). */
export function treeFromAgent(input) {
  const kids = (arr, max) => (Array.isArray(arr) ? arr : []).slice(0, max).map((c) => (typeof c === 'string' ? { label: clipLabel(c), children: [] } : { label: clipLabel(c?.label), children: kids(c?.children, 4) })).filter((c) => c.label);
  const branches = (Array.isArray(input?.branches) ? input.branches : []).slice(0, 8).map((b) => ({ label: clipLabel(b?.label), children: kids(b?.children, 6) })).filter((b) => b.label);
  return { label: clipLabel(input?.title) || 'Carte', children: branches };
}

export const countNodes = (t) => (t.children || []).reduce((n, c) => n + 1 + countNodes(c), 0);

// ——— Disposition ———

const LINE = 15, PAD_X = 12, PAD_Y = 7, GAP_Y = 10, GAP_X = 46, CHAR = 7.3, WRAP = 26;
function wrap(label) {
  const words = label.split(' '); const lines = []; let cur = '';
  for (const w of words) {
    if (cur && (cur + ' ' + w).length > WRAP) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3).map((l, i, a) => (i === a.length - 1 && lines.length > 3 ? l + '…' : l));
}

/** Rend { nodes, links, width, height }. `collapsed` : ensemble de chemins (« 0.2 ») dont les enfants sont masqués. */
export function layout(tree, collapsed = new Set()) {
  const nodes = [], links = [];
  let cursor = 0;
  const place = (n, depth, path, color, parent) => {
    const lines = wrap(n.label);
    const w = Math.max(...lines.map((l) => l.length)) * CHAR + PAD_X * 2;
    const hgt = lines.length * LINE + PAD_Y * 2;
    const open = !collapsed.has(path);
    const me = { path, label: n.label, lines, depth, w, h: hgt, color, x: 0, y: 0, kids: (n.children || []).length, open };
    const kids = open ? (n.children || []) : [];
    if (!kids.length) { me.y = cursor + hgt / 2; cursor += hgt + GAP_Y; }
    else {
      const placed = kids.map((c, i) => place(c, depth + 1, path ? `${path}.${i}` : String(i), depth === 0 ? i % 6 : color, me));
      me.y = (placed[0].y + placed[placed.length - 1].y) / 2;
    }
    nodes.push(me);
    if (parent) links.push({ from: parent, to: me });
    return me;
  };
  const root = place(tree, 0, '', -1, null);
  const maxW = []; nodes.forEach((n) => { maxW[n.depth] = Math.max(maxW[n.depth] || 0, n.w); });
  const xAt = []; let x = 8;
  maxW.forEach((w, d) => { xAt[d] = x; x += w + GAP_X; });
  nodes.forEach((n) => { n.x = xAt[n.depth]; });
  return { nodes, links, width: x - GAP_X + 8, height: Math.max(cursor, root.h) + 8, root };
}

// ——— Opérations sur l'arbre (par chemin) ———

const at = (tree, path) => path.split('.').filter(Boolean).reduce((n, i) => n.children[+i], tree);
export function renameAt(tree, path, label) { const n = at(tree, path); n.label = clipLabel(label) || n.label; }
export function addChild(tree, path, label) { const n = at(tree, path); (n.children ||= []).push({ label: clipLabel(label), children: [] }); return `${path ? path + '.' : ''}${n.children.length - 1}`; }
export function removeAt(tree, path) {
  const parts = path.split('.'); const idx = +parts.pop();
  const parent = at(tree, parts.join('.')); parent.children.splice(idx, 1);
}

// ——— Visionneuse et éditeur ———

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  kids.forEach((k) => e.append(k));
  return e;
};

/**
 * Ouvre une carte. `tree` est modifiée en place ; `onChange(tree)` est appelé après chaque correction.
 * `editable` : false pour une simple lecture.
 */
export function openMap({ title, tree, editable = true, onChange = () => {} }) {
  let scale = 1, selected = null;
  const collapsed = new Set();
  return openSheet({
    title: title || 'Carte mentale', wide: true, className: 'mm-sheet',
    content: (body) => {
      const view = h('div', { class: 'mm-view', tabindex: '0' });
      const bar = h('div', { class: 'mm-bar' });
      const hint = h('p', { class: 'mm-hint' }, editable ? 'Touchez un élément pour le corriger.' : 'Carte en lecture seule : cette note contient d’autres textes que la liste.');

      const draw = () => {
        const L = layout(tree, collapsed);
        const svg = el('svg', { class: 'mm-svg', width: L.width * scale, height: L.height * scale, viewBox: `0 0 ${L.width} ${L.height}`, role: 'img', 'aria-label': `Carte mentale : ${tree.label}` });
        L.links.forEach(({ from, to }) => {
          const x1 = from.x + from.w, y1 = from.y, x2 = to.x, y2 = to.y, mx = (x1 + x2) / 2;
          svg.append(el('path', { d: `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`, class: 'mm-link', style: `stroke:var(--mm-${to.color < 0 ? 0 : to.color + 1})` }));
        });
        L.nodes.forEach((n) => {
          const g = el('g', { class: 'mm-node' + (n.depth === 0 ? ' root' : '') + (selected === n.path ? ' sel' : ''), transform: `translate(${n.x},${n.y - n.h / 2})`, tabindex: '0', role: 'button', 'aria-label': n.label });
          g.style.setProperty('--c', `var(--mm-${n.color < 0 ? 0 : n.color + 1})`);
          g.append(el('rect', { width: n.w, height: n.h, rx: 9 }));
          n.lines.forEach((ln, i) => { const t = el('text', { x: PAD_X, y: PAD_Y + LINE * i + 11 }); t.textContent = ln; g.append(t); });
          if (n.kids && !n.open) { const b = el('circle', { cx: n.w, cy: n.h / 2, r: 8, class: 'mm-fold' }); const t = el('text', { x: n.w, y: n.h / 2 + 3.5, 'text-anchor': 'middle', class: 'mm-fold-t' }); t.textContent = String(n.kids); g.append(b, t); }
          const pick = () => { selected = n.path; draw(); };
          g.addEventListener('click', pick);
          g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
          svg.append(g);
        });
        view.replaceChildren(svg);
        paintBar(L);
      };

      const save = () => { try { onChange(tree); } catch (e) { toast(e.message || 'Enregistrement impossible.'); } };
      const paintBar = (L) => {
        const n = selected != null && L.nodes.find((x) => x.path === selected);
        if (!n) { bar.replaceChildren(hint); return; }
        const btn = (label, ic, fn, cls = '') => h('button', { class: 'btn btn-quiet sm ' + cls, type: 'button', onclick: fn }, h('span', { html: icon(ic, 16) }), label);
        bar.replaceChildren(h('p', { class: 'mm-sel' }, n.label),
          h('div', { class: 'mm-actions' },
            ...(editable ? [
              btn('Renommer', 'edit', async () => { const v = await promptDialog({ title: 'Renommer', label: 'Texte de l’élément', value: n.label }); if (v && v.trim()) { renameAt(tree, n.path, v); save(); draw(); } }),
              btn('Sous-élément', 'plus', async () => { const v = await promptDialog({ title: 'Nouveau sous-élément', label: `Sous « ${n.label} »`, confirm: 'Ajouter' }); if (v && v.trim()) { collapsed.delete(n.path); selected = addChild(tree, n.path, v); save(); draw(); } }),
              ...(n.path ? [btn('Supprimer', 'trash', async () => {
                const ok = !n.kids || await confirmDialog({ title: 'Supprimer cet élément ?', message: `« ${n.label} » et ses ${countNodes(at(tree, n.path))} sous-éléments seront supprimés.`, confirm: 'Supprimer', danger: true });
                if (ok) { removeAt(tree, n.path); selected = null; save(); draw(); }
              }, 'danger')] : []),
            ] : []),
            ...(n.kids ? [btn(n.open ? 'Replier' : 'Déplier', n.open ? 'chevronup' : 'chevrondown', () => { if (n.open) collapsed.add(n.path); else collapsed.delete(n.path); draw(); })] : [])));
      };

      const zoom = h('div', { class: 'mm-zoom' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Réduire', html: icon('minus', 18), onclick: () => { scale = Math.max(0.5, scale - 0.15); draw(); } }),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Agrandir', html: icon('plus', 18), onclick: () => { scale = Math.min(2, scale + 0.15); draw(); } }));
      draw();
      // Ajuste d'abord la carte à la largeur de l'écran (agrandir avec +).
      requestAnimationFrame(() => {
        const w = view.clientWidth, L = layout(tree, collapsed);
        if (w && L.width + 24 > w) { scale = Math.max(0.55, (w - 24) / L.width); draw(); }
      });
      return h('div', { class: 'mm-wrap' }, zoom, view, bar);
    },
  });
}

if (globalThis.__PLUME_TEST__) globalThis.__mm = { parseMap, mapNoteBody, treeFromAgent, layout, renameAt, addChild, removeAt };
