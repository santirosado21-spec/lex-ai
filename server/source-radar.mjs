// Radar de reformas — SÓLO LECTURA.
//
// Junta todas las citas exactas que el agente usó en las propuestas del despacho (pendientes y aprobadas)
// y las compara con la edición que HOY tiene cargada la biblioteca pública local. Avisa cuando:
//  - la biblioteca trae otra edición de la ley y el texto del artículo cambió (lo más grave);
//  - la biblioteca trae otra edición, pero el texto del artículo es idéntico;
//  - la biblioteca ya no tiene ese artículo (derogado, renumerado o ley no cargada);
//  - la edición cargada es ANTERIOR a la citada (la biblioteca retrocedió);
//  - el texto cambió sin cambiar de edición (integridad de la biblioteca).
//
// No hay red, ni escritura, ni cálculo de vigencia: «al día» sólo significa «coincide con la edición
// cargada en este equipo», nunca «vigente». La revisión jurídica sigue siendo de una persona.
//
// lookupCurrent({lawId, articleId}) -> {versionId, versionDate|null, text, title?} | null
import {passageSha256, validateCitations} from './approval-inbox.mjs';

export const SOURCE_RADAR_VERSION = 'source-radar-v1';
const MAX_PROPOSALS = 5000;
const MAX_ALERTS = 500;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Edición que HOY tiene cargada la biblioteca pública local para (ley, artículo). Supuesto: la biblioteca
// guarda UNA edición por ley (ver approval-inbox-library.mjs); si algún día guarda varias, hay que elegir
// explícitamente la de fecha más reciente en lugar de confiar en el orden de `lookupArticle`. La fecha sale del
// identificador de la propia biblioteca (`LEY@AAAA-MM-DD+pdfSha16`); si no lo trae, queda sin fecha.
export function createCurrentLookup(publicLibrary) {
 return ({lawId, articleId}) => {
  if (!publicLibrary || typeof publicLibrary.lookupArticle !== 'function') return null;
  const found = publicLibrary.lookupArticle({lawId, articleId});
  // Identidad exacta del artículo: la búsqueda de la biblioteca pliega diacríticos («5-Ñ» ≈ «5-N»), el radar no.
  if (!found || found.lawId !== lawId || found.article !== articleId || typeof found.version !== 'string' || typeof found.text !== 'string') return null;
  const dated = /^(.+)@(\d{4}-\d{2}-\d{2})\+[a-f0-9]{16}$/.exec(found.version);
  return {versionId:found.version, versionDate:dated && dated[1] === lawId ? dated[2] : null, text:found.text, title:found.title};
 };
}

// De más a menos grave. `current` no es alerta.
export const RADAR_STATUSES = ['text_changed', 'article_missing', 'library_older', 'integrity', 'new_edition_same_text', 'current'];
const SEVERITY = Object.fromEntries(RADAR_STATUSES.map((status, index) => [status, index]));
const WATCHED = new Set(['pending', 'approved']);

function classify(citation, found) {
 if (!found || typeof found !== 'object' || typeof found.text !== 'string' || typeof found.versionId !== 'string') return {status:'article_missing', current:null};
 const current = {versionId:found.versionId.slice(0, 200), versionDate:typeof found.versionDate === 'string' && DATE.test(found.versionDate) ? found.versionDate : null,
  title:typeof found.title === 'string' ? found.title.slice(0, 200) : null};
 const sameText = passageSha256(found.text) === citation.passageSha256;
 if (current.versionId === citation.versionId) return {status:sameText ? 'current' : 'integrity', current};
 // Edición distinta. Si la cargada es claramente anterior, la biblioteca retrocedió: no es una reforma.
 if (current.versionDate && current.versionDate < citation.versionDate) return {status:'library_older', current};
 return {status:sameText ? 'new_edition_same_text' : 'text_changed', current};
}

/**
 * buildSourceRadar({workspaceId, matters, proposals, lookupCurrent})
 * matters: [{id, title, workspaceId}] del despacho. proposals: filas de propuestas de agente con `citations`.
 */
export function buildSourceRadar({workspaceId, matters, proposals, lookupCurrent}) {
 if (typeof workspaceId !== 'string' || !workspaceId) throw new Error('Radar: despacho inválido.');
 if (!Array.isArray(matters) || !Array.isArray(proposals) || typeof lookupCurrent !== 'function') throw new Error('Radar: datos inválidos.');
 // Sólo cuentan para el tope las propuestas vigiladas: el historial de rechazadas o vencidas no debe tumbar el radar.
 if (proposals.filter(p => p && WATCHED.has(p.status)).length > MAX_PROPOSALS) throw new Error('Radar: demasiadas propuestas para revisar en una sola pasada.');
 const matterTitle = new Map(matters.filter(m => m && m.workspaceId === workspaceId && typeof m.id === 'string').map(m => [m.id, String(m.title ?? '').slice(0, 200)]));
 const groups = new Map();
 const cache = new Map();
 let watched = 0, skipped = 0;
 for (const proposal of proposals) {
  // Nunca cruza despachos: una fila ajena se ignora, no se muestra.
  if (!proposal || proposal.workspaceId !== workspaceId || !matterTitle.has(proposal.matterId) || !WATCHED.has(proposal.status)) continue;
  if (!Array.isArray(proposal.citations) || !proposal.citations.length) { if (proposal.citations !== undefined && !Array.isArray(proposal.citations)) skipped++; continue; }
  let citations;
  try { citations = validateCitations(proposal.citations); } catch { skipped++; continue; }
  if (!citations.length) continue;
  watched++;
  for (const citation of citations) {
   const key = JSON.stringify([citation.lawId, citation.versionId, citation.articleId, citation.passageSha256]);
   let group = groups.get(key);
   if (!group) {
    const lookupKey = JSON.stringify([citation.lawId, citation.articleId]);
    if (!cache.has(lookupKey)) {
     let found = null;
     try { found = lookupCurrent({lawId:citation.lawId, articleId:citation.articleId}); } catch { found = null; }
     cache.set(lookupKey, found);
    }
    const {status, current} = classify(citation, cache.get(lookupKey));
    group = {lawId:citation.lawId, articleId:citation.articleId, citedVersionId:citation.versionId, citedVersionDate:citation.versionDate, passageSha256:citation.passageSha256,
     status, current, fractions:new Set(), uses:[]};
    groups.set(key, group);
   }
   if (citation.fraction) group.fractions.add(citation.fraction);
   if (!group.uses.some(use => use.proposalId === proposal.id))
    group.uses.push({matterId:proposal.matterId, matterTitle:matterTitle.get(proposal.matterId), proposalId:String(proposal.id), proposalStatus:proposal.status,
     title:String((proposal.args && typeof proposal.args.title === 'string' && proposal.args.title) || proposal.action || '').slice(0, 200)});
  }
 }
 const all = [...groups.values()].map(group => ({...group, fractions:[...group.fractions].sort(),
  uses:group.uses.sort((a, b) => a.matterTitle.localeCompare(b.matterTitle, 'es') || a.proposalId.localeCompare(b.proposalId))}));
 const counts = Object.fromEntries(RADAR_STATUSES.map(status => [status, 0]));
 for (const group of all) counts[group.status]++;
 const alerts = all.filter(group => group.status !== 'current')
  .sort((a, b) => SEVERITY[a.status] - SEVERITY[b.status] || a.lawId.localeCompare(b.lawId) || a.articleId.localeCompare(b.articleId, 'es', {numeric:true}) || a.citedVersionId.localeCompare(b.citedVersionId));
 return {version:SOURCE_RADAR_VERSION, watchedProposals:watched, skippedProposals:skipped, citedPassages:all.length,
  counts, alerts:alerts.slice(0, MAX_ALERTS), truncated:Math.max(0, alerts.length - MAX_ALERTS),
  note:'Compara con la edición cargada en este equipo. No afirma vigencia: confirma con la fuente oficial.'};
}
