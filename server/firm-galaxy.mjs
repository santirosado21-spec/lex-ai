// Galaxia del despacho — SÓLO LECTURA, local.
//
// Un mapa tipo «vista de grafo» de Obsidian de todo el despacho: asuntos, sus documentos, las leyes y
// artículos que se citaron en ellos (respuestas fundadas y propuestas del agente), sus contrapartes y
// sus plazos. Sirve para ver de un vistazo qué se conecta con qué: el artículo que aparece en cinco
// asuntos, la contraparte que se repite entre asuntos (señal para revisar conflictos) o el asunto
// que se quedó sin documentos.
//
// Nada sale del equipo ni se escribe nada. Los nombres de contrapartes y documentos se muestran
// sólo en esta pantalla local y nunca se mezclan entre despachos. Una contraparte repetida es una
// SEÑAL para revisar, no un dictamen de conflicto de interés.
import {normalizePartyName} from './conflicts.mjs';

export const FIRM_GALAXY_VERSION = 'firm-galaxy-v1';
const MAX_NODES = 800;
const MAX_LABEL = 120;
const label = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
// Misma regla que la página de Conflictos (normalizePartyName): una sola definición de «el mismo nombre».
// Es comparación léxica, no resolución de entidades; sólo sirve para SEÑALAR repeticiones.
const partyKey = value => typeof value === 'string' ? normalizePartyName(value.slice(0, 200)) : '';
const ACTIVE_PROPOSAL = new Set(['pending', 'approved']);
const ACTIVE_REMINDER = new Set(['proposed', 'approved']);

/**
 * buildFirmGalaxy({workspaceId, matters, documents, answers, proposals, reminders, lawTitles, focusMatterId?})
 * lawTitles: Map|objeto lawId → título oficial (de la biblioteca). focusMatterId: «grafo local» de un asunto.
 */
export function buildFirmGalaxy({workspaceId, matters, documents = [], answers = [], proposals = [], reminders = [], lawTitles = {}, focusMatterId}) {
 if (typeof workspaceId !== 'string' || !workspaceId) throw new Error('Galaxia: despacho inválido.');
 if (![matters, documents, answers, proposals, reminders].every(Array.isArray)) throw new Error('Galaxia: datos inválidos.');
 const titleOf = lawId => (lawTitles instanceof Map ? lawTitles.get(lawId) : lawTitles[lawId]) ?? lawId;
 const own = matters.filter(m => m && m.workspaceId === workspaceId && typeof m.id === 'string');
 const matterIds = new Set(own.map(m => m.id));
 if (focusMatterId !== undefined && !matterIds.has(focusMatterId)) throw new Error('Galaxia: asunto no encontrado en este despacho.');
 const nodes = new Map(), edges = new Map();
 const node = (id, type, text, extra = {}) => { let n = nodes.get(id); if (!n) { n = {id, type, label:label(text), weight:0, matters:new Set(), ...extra}; nodes.set(id, n); } return n; };
 const link = (a, b, kind, matterId) => {
  const key = `${a}|${b}|${kind}`;
  const fresh = !edges.has(key);
  if (fresh) edges.set(key, {source:a, target:b, kind});
  for (const id of [a, b]) { const n = nodes.get(id); if (fresh) n.weight++; if (matterId) n.matters.add(matterId); }
 };
 for (const m of own) node(`matter:${m.id}`, 'matter', m.title, {matterId:m.id, jurisdiction:typeof m.jurisdiction === 'string' ? m.jurisdiction : null});
 const cite = (matterId, lawId, articleId) => {
  if (typeof lawId !== 'string' || !/^MX-[A-Z]{3}-[A-Z0-9_-]{1,90}$/.test(lawId) || typeof articleId !== 'string' || !articleId || articleId.length > 80) return;
  node(`law:${lawId}`, 'law', titleOf(lawId), {lawId});
  const art = node(`article:${lawId}:${articleId}`, 'article', `Art. ${articleId}`, {lawId, articleId});
  art.lawTitle = label(titleOf(lawId));
  link(`law:${lawId}`, art.id, 'contains');
  link(`matter:${matterId}`, art.id, 'cites', matterId);
 };
 for (const d of documents) {
  if (!d || !matterIds.has(d.matterId) || typeof d.id !== 'string') continue;
  node(`document:${d.id}`, 'document', d.name ?? d.title ?? 'Documento', {matterId:d.matterId});
  link(`matter:${d.matterId}`, `document:${d.id}`, 'has', d.matterId);
 }
 for (const a of answers) {
  if (!a || !matterIds.has(a.matterId) || (a.workspaceId !== undefined && a.workspaceId !== workspaceId) || !Array.isArray(a.citations)) continue;
  for (const c of a.citations.slice(0, 20)) if (c && c.category !== 'internal-firm-document') cite(a.matterId, c.lawId, typeof c.article === 'string' ? c.article : c.articleId);
 }
 for (const p of proposals) {
  if (!p || p.workspaceId !== workspaceId || !matterIds.has(p.matterId) || !ACTIVE_PROPOSAL.has(p.status) || !Array.isArray(p.citations)) continue;
  for (const c of p.citations.slice(0, 20)) if (c) cite(p.matterId, c.lawId, c.articleId);
 }
 for (const r of reminders) {
  if (!r || r.workspaceId !== workspaceId || !matterIds.has(r.matterId) || r.kind !== 'deadline' || !ACTIVE_REMINDER.has(r.status) || typeof r.id !== 'string') continue;
  node(`deadline:${r.id}`, 'deadline', r.title, {matterId:r.matterId, dueAt:typeof r.dueAt === 'string' ? r.dueAt.slice(0, 25) : null, status:r.status});
  link(`matter:${r.matterId}`, `deadline:${r.id}`, 'deadline', r.matterId);
 }
 for (const m of own) for (const party of Array.isArray(m.counterparties) ? m.counterparties.slice(0, 10) : []) {
  const name = typeof party === 'string' ? party : party?.name;
  const key = partyKey(name);
  if (!key) continue;
  node(`party:${key.replace(/ /g, '-')}`, 'counterparty', name);
  link(`matter:${m.id}`, `party:${key.replace(/ /g, '-')}`, 'party', m.id);
 }
 // Los hallazgos se calculan sobre TODO el despacho, también en el grafo local: un asunto no «pierde» sus documentos
 // porque no estén a la vista.
 const all = [...nodes.values()].map(n => ({...n, matters:n.matters.size}));
 const allEdges = [...edges.values()];
 const insights = {
  sharedCounterparties:all.filter(n => n.type === 'counterparty' && n.matters > 1).sort((a, b) => b.matters - a.matters || a.label.localeCompare(b.label, 'es')).slice(0, 20).map(n => ({id:n.id, label:n.label, matters:n.matters})),
  topArticles:all.filter(n => n.type === 'article' && n.matters > 0).sort((a, b) => b.matters - a.matters || a.id.localeCompare(b.id)).slice(0, 10).map(n => ({id:n.id, label:`${n.lawTitle ?? n.lawId}, ${n.label.toLowerCase()}`, matters:n.matters})),
  mattersWithoutDocuments:all.filter(n => n.type === 'matter' && !allEdges.some(e => e.source === n.id && nodes.get(e.target)?.type === 'document')).sort((a, b) => a.label.localeCompare(b.label, 'es')).map(n => ({id:n.id, label:n.label})).slice(0, 20),
 };
 let list = [...nodes.values()];
 let edgeList = [...edges.values()];
 // Grafo local (como en Obsidian): el asunto, lo que toca, y los otros asuntos que comparten algo con él.
 if (focusMatterId !== undefined) {
  const center = `matter:${focusMatterId}`;
  const first = new Set([center]);
  for (const e of edgeList) { if (e.source === center) first.add(e.target); if (e.target === center) first.add(e.source); }
  const keep = new Set(first);
  // Segundo anillo, sólo por lo compartido: los otros asuntos que citan el mismo artículo o tienen la misma
  // contraparte, y la ley de cada artículo. Los documentos y plazos de otros asuntos no entran.
  for (const e of edgeList) for (const [from, to] of [[e.source, e.target], [e.target, e.source]]) {
   const a = nodes.get(from), b = nodes.get(to);
   if (!first.has(from) || from === center) continue;
   if ((a.type === 'article' || a.type === 'counterparty') && b.type === 'matter') keep.add(to);
   if (a.type === 'article' && b.type === 'law') keep.add(to);
  }
  list = list.filter(n => keep.has(n.id));
  edgeList = edgeList.filter(e => keep.has(e.source) && keep.has(e.target));
 }
 let truncated = 0;
 if (list.length > MAX_NODES) {
  // Primero se sueltan documentos y artículos con una sola cita; los asuntos van al final de la fila (sólo se
  // pierden si hay más de 800 asuntos, y entonces `truncated` lo dice).
  const rank = n => ({matter:0, counterparty:1, law:2, deadline:3, article:4, document:5})[n.type] * 1000 - Math.min(n.weight, 999);
  const sorted = [...list].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
  const kept = new Set(sorted.slice(0, MAX_NODES).map(n => n.id));
  truncated = list.length - kept.size;
  list = list.filter(n => kept.has(n.id));
  edgeList = edgeList.filter(e => kept.has(e.source) && kept.has(e.target));
 }
 const out = list.map(n => ({...n, matters:n.matters.size})).sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
 const counts = {};
 for (const n of out) counts[n.type] = (counts[n.type] ?? 0) + 1;
 return {version:FIRM_GALAXY_VERSION, focusMatterId:focusMatterId ?? null, nodes:out, edges:edgeList.sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target) || a.kind.localeCompare(b.kind)),
  counts, truncated, insights,
  note:'Mapa local de este despacho. Una contraparte repetida es una señal para revisar conflictos, no un dictamen; una cita no afirma vigencia.'};
}
