// Bandeja «Por aprobar» v1 — núcleo PURO (sin red, sin disco, sin modelo, sin efectos).
//
// Lee propuestas de agente pendientes y recordatorios propuestos de UN asunto y produce una
// vista única para el abogado. Cada ítem con fundamento jurídico muestra sus fuentes con
// instrumento, artículo/fracción, versión y hash del pasaje, y se comprueba contra la
// biblioteca local que se inyecta (`lookup`). No sustituye ni relaja `agent.approve`: el
// servicio sigue revalidando dentro de su transacción. Este módulo sólo decide si la vista
// puede OFRECER «Aprobar» y fija una huella que invalida la aprobación si algo cambió.
//
// Reglas:
//  - Alcance exacto despacho/asunto: un ítem de otro despacho o asunto es un error, no se filtra en silencio.
//  - Un plazo (recordatorio `deadline` o propuesta `reminder.create` con kind `deadline`) o un ítem con
//    citas es una afirmación jurídica: sin fuentes verificadas no se puede aprobar.
//  - Fuente «changed» (el hash del pasaje ya no coincide), «missing» (no existe en la biblioteca local),
//    «fraction_unverified» (la fracción citada no consta en el artículo) o «superseded» (hay una versión
//    posterior, o una versión distinta sin fecha válida) bloquea la aprobación. «superseded» es un aviso
//    por versión disponible, NO una determinación jurídica de vigencia.
//  - Vencido o no pendiente: no se puede aprobar. REJECTED/EXPIRED/APPROVED son terminales.
//  - La huella cubre el registro COMPLETO del ítem (nota, regla, origen, argumentos…) y sus fuentes
//    verificadas: cualquier cambio la cambia y una decisión con huella vieja es «stale».
//  - `decide` debe recibir una vista RECONSTRUIDA por el servidor en ese momento, nunca la que
//    devolvió el cliente: no recalcula `canApprove` por sí misma.
import {createHash} from 'node:crypto';
import {canonicalJson} from './canonical-json.mjs';
import {agentArgsHash} from './agent-actions.mjs';

export const APPROVAL_INBOX_VERSION = 'approval-inbox-v1';
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
// Las ediciones de la biblioteca pública se identifican como `${lawId}@<fecha>+<pdfSha16>`.
const VERSION = /^[A-Za-z0-9][A-Za-z0-9_.:@+-]{0,199}$/;
const SHA = /^[a-f0-9]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
// Misma gramática que reminderDueAt() en service.mjs: fecha sola o ISO con Z u offset, segundos opcionales.
const DUE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const MAX_ITEMS = 200, MAX_PENDING = 2000, MAX_SOURCES = 12;
const ACTIONS = {approve:'approved', reject:'rejected', defer:'deferred', request_more_research:'more_research'};
const TERMINAL = new Set(['approved','rejected','expired']);

const fail = (code, message='Bandeja: entrada inválida.') => { throw Object.assign(new Error(message), {name:'ApprovalInboxError', code}); };
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
export const passageSha256 = text => sha256(String(text).normalize('NFC'));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const id = (value, code) => { if (typeof value !== 'string' || !ID.test(value)) fail(code); return value; };
const time = (value, code) => {
 if (typeof value !== 'string' || !ISO.test(value)) fail(code);
 const ms = Date.parse(value); if (!Number.isFinite(ms)) fail(code); return ms;
};
// Calendario real: '2026-02-30' no existe aunque Date.parse lo desborde a marzo.
const validDate = value => { if (typeof value !== 'string' || !DATE.test(value)) return false; const d = new Date(`${value}T00:00:00Z`); return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === value; };

/**
 * Vincula la fecha citada con la identidad de la edición; una fecha sintácticamente
 * válida por sí sola no prueba que sea la fecha de esta fuente.
 * La biblioteca pública usa LAW@YYYY-MM-DD+pdfSha16. Se conserva vYYYY-MM-DD
 * únicamente para los fixtures históricos del núcleo puro.
 * No determina vigencia jurídica ni fecha de entrada en vigor.
 */
export function citationDateMatchesEdition(source) {
 if (!object(source) || typeof source.lawId !== 'string' || typeof source.versionId !== 'string' || !validDate(source.versionDate)) return false;
 const prefix = `${source.lawId}@`;
 const published = source.versionId.startsWith(prefix)
  ? /^(\d{4}-\d{2}-\d{2})\+[a-f0-9]{16}$/.exec(source.versionId.slice(prefix.length))
  : /^v(\d{4}-\d{2}-\d{2})$/.exec(source.versionId);
 return Boolean(published && validDate(published[1]) && published[1] === source.versionDate);
}
const canonical = (value, code) => { try { return canonicalJson(value); } catch { return fail(code); } };
const library = (fn, args) => { try { return fn(args); } catch { return fail('library_error','Bandeja: la biblioteca local no respondió.'); } };

function citation(raw) {
 if (!object(raw)) fail('invalid_source');
 const allowed = ['lawId','articleId','fraction','versionId','versionDate','passageSha256'];
 if (Object.keys(raw).some(key => !allowed.includes(key))) fail('invalid_source');
 const out = {lawId:id(raw.lawId,'invalid_source'), articleId:id(raw.articleId,'invalid_source'),
  fraction: raw.fraction === undefined || raw.fraction === null ? null : id(raw.fraction,'invalid_source'),
  versionId:typeof raw.versionId === 'string' && VERSION.test(raw.versionId) ? raw.versionId : fail('invalid_source'), versionDate:raw.versionDate, passageSha256:raw.passageSha256};
 if (!validDate(out.versionDate) || typeof out.passageSha256 !== 'string' || !SHA.test(out.passageSha256)) fail('invalid_source');
 return out;
}

/**
 * lookup({lawId,versionId,articleId,fraction}) -> {text, title?, fractions?: string[]} | null
 * latestVersion(lawId) -> {versionId, versionDate} | null
 * El hash cubre el artículo completo; una fracción citada debe constar en `fractions`.
 */
function verify(source, {lookup, latestVersion}) {
 const found = library(lookup, {lawId:source.lawId, versionId:source.versionId, articleId:source.articleId, fraction:source.fraction});
 if (!object(found) || typeof found.text !== 'string') return {...source, title:null, status:'missing'};
 const title = typeof found.title === 'string' ? found.title.slice(0,200) : null;
 if (!citationDateMatchesEdition(source)) return {...source, title, status:'edition_date_mismatch'};
 if (passageSha256(found.text) !== source.passageSha256) return {...source, title, status:'changed'};
 if (source.fraction !== null && !(Array.isArray(found.fractions) && found.fractions.includes(source.fraction)))
  return {...source, title, status:'fraction_unverified'};
 const latest = latestVersion ? library(latestVersion, source.lawId) : null;
 if (object(latest) && latest.versionId !== source.versionId) {
  const dated = validDate(latest.versionDate);
  // Una versión distinta sin fecha válida no se puede ordenar: se trata como posible versión posterior.
  if (!dated || latest.versionDate > source.versionDate)
   return {...source, title, status:'superseded', latestVersionId:String(latest.versionId).slice(0,128), latestVersionDate:dated ? latest.versionDate : null};
 }
 return {...source, title, status:'verified'};
}

/** Valida y normaliza las citas que un agente adjunta a su propuesta (mismas reglas que la bandeja). */
export function validateCitations(list) {
 if (!Array.isArray(list) || list.length === 0 || list.length > MAX_SOURCES) fail('invalid_source');
 const out = list.map(citation);
 if (new Set(out.map(s => JSON.stringify([s.lawId, s.versionId, s.articleId, s.fraction]))).size !== out.length) fail('duplicate_source');
 return out;
}
/** Verifica citas contra la biblioteca local; devuelve el estado de cada una (verified, changed, missing…). */
export function verifyCitations(list, libs) {
 if (!libs || typeof libs.lookup !== 'function') fail('invalid_library');
 return validateCitations(list).map(source => verify(source, libs));
}

const BLOCKS = {missing:'Fuente no encontrada en la biblioteca local.', edition_date_mismatch:'La fecha declarada no corresponde a la edición identificada de la fuente.', changed:'El texto de la fuente cambió desde que se propuso.',
 fraction_unverified:'La fracción citada no consta en el artículo de la biblioteca local.',
 superseded:'Hay una versión posterior (o sin fecha) del instrumento: confirma vigencia antes de aprobar.'};

function item(raw, kind, scope, now, libs) {
 if (!object(raw)) fail('invalid_item');
 if (raw.workspaceId !== scope.workspaceId || raw.matterId !== scope.matterId) fail('foreign_scope','Bandeja: un ítem no pertenece a este despacho y asunto.');
 const citations = raw.citations === undefined ? [] : raw.citations;
 if (!Array.isArray(citations) || citations.length > MAX_SOURCES) fail('invalid_source');
 let base;
 if (kind === 'agent') {
  if (typeof raw.action !== 'string' || typeof raw.argsHash !== 'string' || !SHA.test(raw.argsHash) || !object(raw.args)) fail('invalid_item');
  // El hash guardado debe corresponder a los argumentos que se muestran: nunca se confía en él a ciegas.
  if (agentArgsHash(raw.args) !== raw.argsHash) fail('args_mismatch','Bandeja: los argumentos no coinciden con su huella.');
  // Título legible para el abogado: el título de los argumentos si existe; si no, la acción técnica.
  base = {kind, id:id(raw.id,'invalid_item'), action:raw.action.slice(0,120), title:(typeof raw.args.title === 'string' && raw.args.title.trim() ? raw.args.title : raw.action).slice(0,200), status:raw.status === 'pending' ? 'pending' : String(raw.status),
   expiresAt:raw.expiresAt, argsHash:raw.argsHash,
   legalClaim:citations.length > 0 || (raw.action === 'reminder.create' && raw.args.kind === 'deadline')};
  time(base.expiresAt,'invalid_item'); // el servicio siempre fija expiresAt
 } else {
  if (typeof raw.title !== 'string' || typeof raw.kind !== 'string') fail('invalid_item');
  if (raw.dueAt !== null && raw.dueAt !== undefined && !validDate(raw.dueAt) && !(typeof raw.dueAt === 'string' && DUE.test(raw.dueAt) && validDate(raw.dueAt.slice(0,10)) && Number.isFinite(Date.parse(raw.dueAt)))) fail('invalid_item');
  base = {kind, id:id(raw.id,'invalid_item'), title:raw.title.slice(0,800), status:raw.status === 'proposed' ? 'pending' : String(raw.status),
   expiresAt:null, dueAt:raw.dueAt ?? null, reminderKind:raw.kind,
   legalClaim:raw.kind === 'deadline' || citations.length > 0};
 }
 const sources = citations.map(citation).map(source => verify(source, libs));
 const keys = new Set(sources.map(s => JSON.stringify([s.lawId, s.versionId, s.articleId, s.fraction])));
 if (keys.size !== sources.length) fail('duplicate_source');
 // Service: vence sólo si ahora > expiresAt. Aquí se bloquea también en el instante exacto (lado seguro).
 const expired = base.expiresAt !== null && time(base.expiresAt,'invalid_item') <= now;
 const blockers = [];
 if (base.status !== 'pending') blockers.push('Ya no está pendiente.');
 if (expired) blockers.push('La propuesta venció.');
 if (base.legalClaim && sources.length === 0) blockers.push('Afirma un fundamento jurídico sin fuente verificable.');
 for (const s of sources) if (s.status !== 'verified') blockers.push(BLOCKS[s.status]);
 const view = {...base, expired, sources};
 const record = canonical(raw,'invalid_item'); // registro completo: nota, regla, origen, argumentos, título sin cortar…
 return {...view, canApprove:blockers.length === 0, blockers:[...new Set(blockers)],
  fingerprint:sha256(canonical({v:APPROVAL_INBOX_VERSION, record:sha256(record), view},'invalid_item'))};
}

/**
 * buildApprovalInbox({scope:{workspaceId,matterId}, proposals, reminders, now, lookup, latestVersion})
 * proposals: filas de propuestas de agente (sólo se listan las `pending`).
 * reminders: recordatorios (sólo se listan los `proposed`).
 */
export function buildApprovalInbox(input) {
 if (!object(input)) fail('invalid_request');
 const {scope, proposals=[], reminders=[], now, lookup, latestVersion} = input;
 if (!object(scope) || typeof scope.workspaceId !== 'string' || !ID.test(scope.workspaceId) || typeof scope.matterId !== 'string' || !ID.test(scope.matterId)) fail('invalid_scope');
 if (typeof lookup !== 'function' || (latestVersion !== undefined && typeof latestVersion !== 'function')) fail('invalid_library');
 // La historia (decididos, hechos, descartados) no cuenta: sólo los pendientes.
 if (!Array.isArray(proposals) || !Array.isArray(reminders)) fail('invalid_request');
 const at = time(now,'invalid_now'), libs = {lookup, latestVersion};
 const pending = [...proposals.filter(p => object(p) && p.status === 'pending').map(p => [p,'agent']),
  ...reminders.filter(r => object(r) && r.status === 'proposed').map(r => [r,'reminder'])];
 if (pending.length > MAX_PENDING) fail('capacity');
 const all = pending.map(([raw, kind]) => item(raw, kind, scope, at, libs));
 // Primero lo que se puede decidir; luego lo que vence antes (por instante, no por texto); desempate por id.
 const due = i => i.expiresAt ? Date.parse(i.expiresAt) : i.dueAt ? Date.parse(i.dueAt.length === 10 ? `${i.dueAt}T23:59:59Z` : i.dueAt) : Infinity;
 all.sort((a,b) => Number(b.canApprove) - Number(a.canApprove) || due(a) - due(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
 // Más de MAX_ITEMS pendientes: se muestran los primeros (aprobables y más urgentes) y se avisa cuántos quedan fuera.
 const items = all.slice(0, MAX_ITEMS);
 return {version:APPROVAL_INBOX_VERSION, scope:{workspaceId:scope.workspaceId, matterId:scope.matterId}, items, truncated:all.length - items.length,
  counts:{total:all.length, shown:items.length, ready:all.filter(i => i.canApprove).length, blocked:all.filter(i => !i.canApprove).length}};
}

/**
 * decide(view, {action, fingerprint}) -> {ok, status?, error?}. Puro: no muta la vista.
 * `view` debe ser la vista que el servidor acaba de reconstruir con buildApprovalInbox; `fingerprint`,
 * la que vio el abogado. Si el ítem cambió desde entonces, la decisión es «stale».
 */
export function decide(view, decision) {
 if (!object(view) || typeof view.fingerprint !== 'string') return {ok:false, error:'invalid_item'};
 if (!object(decision)) return {ok:false, error:'invalid_action'};
 const {action, fingerprint} = decision;
 if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) return {ok:false, error:'invalid_action'};
 if (TERMINAL.has(view.status)) return {ok:false, error:'terminal'};
 if (view.expired) return {ok:false, error:'expired'};
 if (fingerprint !== view.fingerprint) return {ok:false, error:'stale'};
 if (action === 'approve' && !view.canApprove) return {ok:false, error:'blocked'};
 return {ok:true, status:ACTIONS[action]};
}
