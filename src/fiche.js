// Fiche synthétique : sortie de l'agent, nettoyée, puis écrite comme une note (#fiche).
const flat = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const SHEET_TAG = '#fiche';

export function cleanSheet(i) {
  const title = flat(i?.title, 120);
  const summary = flat(i?.summary, 600);
  const arr = (a, max, n) => (Array.isArray(a) ? a : []).slice(0, max).map((x) => flat(x, n)).filter(Boolean);
  const points = arr(i?.points, 8, 240);
  const figures = (Array.isArray(i?.figures) ? i.figures : []).slice(0, 8).map((f) => ({ label: flat(f?.label, 60), value: flat(f?.value, 80) })).filter((f) => f.label && f.value);
  const next = arr(i?.next, 5, 200);
  if (!title || (!summary && !points.length)) return null;
  return { title, summary, points, figures, next };
}

/** Texte de la note : titre, étiquette, résumé en citation, puis sections. */
export function sheetMarkdown(s, sources = []) {
  const out = [`# ${s.title}`, '', SHEET_TAG, ''];
  if (s.summary) out.push(`> ${s.summary}`, '');
  if (s.points.length) out.push('## Points clés', ...s.points.map((p) => `- ${p}`), '');
  if (s.figures.length) out.push('## À retenir', ...s.figures.map((f) => `- **${f.label}** : ${f.value}`), '');
  if (s.next.length) out.push('## Suites possibles', ...s.next.map((p) => `- ${p}`), '');
  if (sources.length) out.push('## Sources', ...sources.map((t) => `- [[${t.replace(/[\[\]|]/g, '')}]]`), '');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
