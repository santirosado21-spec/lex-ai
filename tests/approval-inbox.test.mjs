import test from 'node:test';
import assert from 'node:assert/strict';
import {buildApprovalInbox, decide, passageSha256, APPROVAL_INBOX_VERSION} from '../server/approval-inbox.mjs';
import {agentArgsHash} from '../server/agent-actions.mjs';

// Biblioteca local FICTICIA: dos versiones de una ley sintética. Ningún dato real.
const LIB = {
 'MX-FIC-LEY|v2026-01-01|art-10': {title:'Ley Ficticia de Plazos', text:'Artículo 10. El plazo para contestar la demanda ficticia es de quince días hábiles.'},
 'MX-FIC-LEY|v2026-06-01|art-10': {title:'Ley Ficticia de Plazos', text:'Artículo 10. El plazo para contestar la demanda ficticia es de diez días hábiles.'},
 'MX-FIC-COD|v2025-03-15|art-7': {title:'Código Ficticio', text:'Artículo 7. Fracción II. Las partes ficticias deben señalar domicilio.', fractions:['I','II']},
};
const LATEST = {'MX-FIC-LEY': {versionId:'v2026-06-01', versionDate:'2026-06-01'}, 'MX-FIC-COD': {versionId:'v2025-03-15', versionDate:'2025-03-15'}};
let lookups = 0;
const lookup = ({lawId, versionId, articleId}) => { lookups++; return LIB[`${lawId}|${versionId}|${articleId}`] ?? null; };
const latestVersion = lawId => LATEST[lawId] ?? null;
const scope = {workspaceId:'ws-ficticio', matterId:'asunto-a'};
const now = '2026-07-01T12:00:00.000Z';
const cite = (lawId, versionId, versionDate, articleId, fraction=null, text=LIB[`${lawId}|${versionId}|${articleId}`]?.text ?? 'x') =>
 ({lawId, articleId, fraction, versionId, versionDate, passageSha256:passageSha256(text)});
const codCite = () => cite('MX-FIC-COD','v2025-03-15','2025-03-15','art-7','II');
const ARGS = {matterId:'asunto-a', kind:'followup', title:'Llamar al cliente ficticio', dueAt:null, note:''};
const proposal = (over={}) => { const args = over.args ?? ARGS; return {id:'prop-1', workspaceId:'ws-ficticio', matterId:'asunto-a', action:'reminder.create', status:'pending',
 expiresAt:'2026-07-02T00:00:00.000Z', args, argsHash:agentArgsHash(args), origin:'agent', citations:[codCite()], ...over}; };
const reminder = (over={}) => ({id:'rem-1', workspaceId:'ws-ficticio', matterId:'asunto-a', kind:'deadline', title:'Contestar demanda ficticia',
 dueAt:'2026-07-20', status:'proposed', citations:[cite('MX-FIC-LEY','v2026-06-01','2026-06-01','art-10')], ...over});
const build = (input={}) => buildApprovalInbox({scope, now, lookup, latestVersion, proposals:[proposal()], reminders:[reminder()], ...input});

test('unifica propuestas pendientes y recordatorios propuestos con fuentes verificadas', () => {
 const inbox = build({proposals:[proposal(), proposal({id:'prop-done', status:'approved'})], reminders:[reminder(), reminder({id:'rem-ok', status:'approved'})]});
 assert.equal(inbox.version, APPROVAL_INBOX_VERSION);
 assert.deepEqual(inbox.items.map(i => i.id).sort(), ['prop-1','rem-1']);
 assert.deepEqual(inbox.counts, {total:2, shown:2, ready:2, blocked:0});
 assert.equal(inbox.truncated, 0);
 for (const item of inbox.items) {
  assert.equal(item.canApprove, true);
  assert.equal(item.sources[0].status, 'verified');
  assert.ok(item.sources[0].title);
  assert.match(item.fingerprint, /^[a-f0-9]{64}$/);
 }
 assert.equal(inbox.items.find(i => i.id === 'prop-1').sources[0].fraction, 'II');
});

test('un plazo sin fuente no se puede aprobar; un recordatorio sin afirmación jurídica sí', () => {
 const inbox = build({proposals:[], reminders:[reminder({citations:[]}), reminder({id:'rem-seg', kind:'followup', citations:[]})]});
 const plazo = inbox.items.find(i => i.id === 'rem-1'), seguimiento = inbox.items.find(i => i.id === 'rem-seg');
 assert.equal(plazo.canApprove, false);
 assert.match(plazo.blockers.join(' '), /sin fuente verificable/);
 assert.equal(seguimiento.canApprove, true);
 assert.equal(decide(plazo, {action:'approve', fingerprint:plazo.fingerprint}).error, 'blocked');
});

test('texto de fuente cambiado, fuente ausente o versión posterior bloquean la aprobación', () => {
 const changed = cite('MX-FIC-COD','v2025-03-15','2025-03-15','art-7','II','Artículo 7. texto distinto al de la biblioteca');
 const missing = cite('MX-FIC-COD','v1999-01-01','1999-01-01','art-7');
 const old = cite('MX-FIC-LEY','v2026-01-01','2026-01-01','art-10');
 const inbox = build({proposals:[proposal({id:'p-changed', citations:[changed]}), proposal({id:'p-missing', citations:[missing]})], reminders:[reminder({citations:[old]})]});
 const by = Object.fromEntries(inbox.items.map(i => [i.id, i]));
 assert.equal(by['p-changed'].sources[0].status, 'changed');
 assert.equal(by['p-missing'].sources[0].status, 'missing');
 assert.equal(by['rem-1'].sources[0].status, 'superseded');
 assert.equal(by['rem-1'].sources[0].latestVersionId, 'v2026-06-01');
 assert.match(by['rem-1'].blockers.join(' '), /confirma vigencia/);
 assert.deepEqual(inbox.counts, {total:3, shown:3, ready:0, blocked:3});
});

test('una propuesta vencida no se aprueba ni se decide', () => {
 const inbox = build({proposals:[proposal({expiresAt:'2026-06-30T00:00:00.000Z'})], reminders:[]});
 const item = inbox.items[0];
 assert.equal(item.expired, true);
 assert.equal(item.canApprove, false);
 assert.equal(decide(item, {action:'reject', fingerprint:item.fingerprint}).error, 'expired');
});

test('aislamiento: un ítem de otro asunto o despacho es error, no se filtra en silencio', () => {
 assert.throws(() => build({proposals:[proposal({matterId:'asunto-b'})]}), e => e.code === 'foreign_scope');
 assert.throws(() => build({reminders:[reminder({workspaceId:'otro-despacho'})]}), e => e.code === 'foreign_scope');
});

test('editar el ítem o su fuente cambia la huella; una decisión con huella vieja es stale', () => {
 const before = build().items.find(i => i.id === 'prop-1');
 const edited = build({proposals:[proposal({args:{...ARGS, title:'Otro título ficticio'}})]}).items.find(i => i.id === 'prop-1');
 const reCited = build({proposals:[proposal({citations:[{...codCite(), fraction:'III'}]})]}).items.find(i => i.id === 'prop-1');
 assert.notEqual(before.fingerprint, edited.fingerprint);
 assert.notEqual(before.fingerprint, reCited.fingerprint);
 assert.equal(decide(edited, {action:'approve', fingerprint:before.fingerprint}).error, 'stale');
 assert.deepEqual(decide(edited, {action:'approve', fingerprint:edited.fingerprint}), {ok:true, status:'approved'});
});

test('la huella es determinista para la misma entrada', () => {
 assert.equal(build().items[0].fingerprint, build().items[0].fingerprint);
});

test('decisiones: acciones cerradas, terminales irreversibles, decide no muta', () => {
 const item = build().items[0];
 const copy = structuredClone(item);
 assert.equal(decide(item, {action:'execute', fingerprint:item.fingerprint}).error, 'invalid_action');
 assert.equal(decide(item, {action:'__proto__', fingerprint:item.fingerprint}).error, 'invalid_action');
 assert.deepEqual(decide(item, {action:'request_more_research', fingerprint:item.fingerprint}), {ok:true, status:'more_research'});
 assert.deepEqual(decide(item, {action:'defer', fingerprint:item.fingerprint}), {ok:true, status:'deferred'});
 for (const status of ['approved','rejected','expired'])
  assert.equal(decide({...item, status}, {action:'approve', fingerprint:item.fingerprint}).error, 'terminal');
 assert.deepEqual(item, copy);
 assert.equal(decide(null, {action:'approve'}).error, 'invalid_item');
});

test('entradas inválidas fallan cerradas', () => {
 assert.throws(() => buildApprovalInbox({scope:{workspaceId:'w'}, now, lookup}), e => e.code === 'invalid_scope');
 assert.throws(() => buildApprovalInbox({scope, now}), e => e.code === 'invalid_library');
 assert.throws(() => buildApprovalInbox({scope, now:'ayer', lookup}), e => e.code === 'invalid_now');
 assert.throws(() => build({proposals:[proposal({citations:[{...codCite(), url:'https://example.test'}]})]}), e => e.code === 'invalid_source');
 assert.throws(() => build({proposals:[proposal({citations:[{...codCite(), passageSha256:'xyz'}]})]}), e => e.code === 'invalid_source');
 assert.throws(() => build({proposals:[proposal({citations:[codCite(), codCite()]})]}), e => e.code === 'duplicate_source');
 assert.throws(() => build({proposals:[proposal({argsHash:'corto'})]}), e => e.code === 'invalid_item');
 assert.throws(() => build({proposals:[proposal({argsHash:'b'.repeat(64)})]}), e => e.code === 'args_mismatch');
 assert.throws(() => buildApprovalInbox(null), e => e.code === 'invalid_request');
 assert.throws(() => buildApprovalInbox({scope, now:Symbol('x'), lookup}), e => e.code === 'invalid_now');
 assert.throws(() => buildApprovalInbox({scope, now:'July 5 2026', lookup}), e => e.code === 'invalid_now');
 assert.throws(() => build({reminders:[reminder({dueAt:'garbage'})]}), e => e.code === 'invalid_item');
 assert.throws(() => build({reminders:[reminder({kind:undefined})]}), e => e.code === 'invalid_item');
 assert.throws(() => build({proposals:[proposal({expiresAt:null})]}), e => e.code === 'invalid_item');
 assert.throws(() => build({lookup:() => { throw new Error('io'); }}), e => e.code === 'library_error');
 assert.equal(decide(build().items[0], null).error, 'invalid_action');
 // Más de 200 pendientes: no tumba la bandeja; muestra 200 y avisa cuántos quedan fuera.
 const many = build({proposals:Array.from({length:201}, (_, i) => proposal({id:`p${i}`}))});
 assert.equal(many.items.length, 200);
 assert.equal(many.truncated, 2);
 assert.equal(many.counts.total, 202);
 // La historia (decididos) no cuenta contra ningún tope.
 assert.equal(build({proposals:Array.from({length:2500}, (_, i) => proposal({id:`p${i}`, status:'approved'}))}).counts.total, 1);
 assert.throws(() => build({proposals:Array.from({length:2001}, (_, i) => proposal({id:`p${i}`}))}), e => e.code === 'capacity');
 assert.throws(() => build({reminders:[reminder({dueAt:'2026-02-30'})]}), e => e.code === 'invalid_item');
 assert.throws(() => build({reminders:[reminder({dueAt:'2026-02-30T10:00Z'})]}), e => e.code === 'invalid_item');
});

test('orden: primero lo aprobable, luego lo que vence antes', () => {
 const inbox = build({proposals:[proposal({id:'p-late', expiresAt:'2026-07-09T00:00:00.000Z'}), proposal({id:'p-soon', expiresAt:'2026-07-01T13:00:00.000Z'})],
  reminders:[reminder({citations:[]})]});
 assert.deepEqual(inbox.items.map(i => i.id), ['p-soon','p-late','rem-1']);
});

test('el núcleo sólo consulta la biblioteca inyectada: sin red ni disco', async () => {
 const realFetch = globalThis.fetch; let fetched = 0;
 globalThis.fetch = async () => { fetched++; throw new Error('red prohibida'); };
 try { lookups = 0; build(); assert.equal(fetched, 0); assert.equal(lookups, 2); }
 finally { globalThis.fetch = realFetch; }
});

test('P2-1: una propuesta de agente que crea un plazo exige fuente', () => {
 const args = {...ARGS, kind:'deadline', dueAt:'2026-07-20', title:'Plazo ficticio'};
 const item = build({proposals:[proposal({args, citations:[]})], reminders:[]}).items[0];
 assert.equal(item.legalClaim, true);
 assert.equal(item.canApprove, false);
 assert.match(item.blockers.join(' '), /sin fuente verificable/);
});

test('P2-2: la huella cubre nota, regla, origen, argumentos y título completo', () => {
 const fp = over => build({reminders:[reminder(over)]}).items.find(i => i.id === 'rem-1').fingerprint;
 const base = fp({note:'', plannerRule:null, source:'planner'});
 assert.notEqual(base, fp({note:'aviso legal distinto', plannerRule:null, source:'planner'}));
 assert.notEqual(base, fp({note:'', plannerRule:'regla-x', source:'planner'}));
 assert.notEqual(base, fp({note:'', plannerRule:null, source:'user'}));
 const long = 'x'.repeat(800);
 assert.notEqual(fp({title:long + 'a'}), fp({title:long + 'b'}));
 const pfp = over => build({proposals:[proposal(over)]}).items.find(i => i.id === 'prop-1').fingerprint;
 assert.notEqual(pfp({origin:'agent'}), pfp({origin:'user'}));
});

test('fracción citada que no consta en el artículo bloquea; versión posterior sin fecha bloquea', () => {
 const noFraction = {...codCite(), fraction:'XCIX'};
 const a = build({proposals:[proposal({citations:[noFraction]})], reminders:[]}).items[0];
 assert.equal(a.sources[0].status, 'fraction_unverified');
 assert.equal(a.canApprove, false);
 const undated = build({proposals:[], latestVersion:() => ({versionId:'v-nueva', versionDate:null})}).items[0];
 assert.equal(undated.sources[0].status, 'superseded');
 assert.equal(undated.sources[0].latestVersionDate, null);
 assert.equal(undated.canApprove, false);
});


test('fecha de edición contradictoria bloquea aunque texto, hash y fracción coincidan', () => {
 const forged = {...codCite(), versionDate:'1999-12-31'};
 const item = build({proposals:[proposal({citations:[forged]})], reminders:[]}).items[0];
 assert.equal(item.sources[0].status, 'edition_date_mismatch');
 assert.equal(item.canApprove, false);
 assert.match(item.blockers.join(' '), /fecha declarada.*edición/);
 assert.equal(decide(item,{action:'approve',fingerprint:item.fingerprint}).error,'blocked');
 const expected = build({proposals:[proposal({citations:[codCite()]})], reminders:[]}).items[0];
 assert.equal(expected.sources[0].status,'verified');
 assert.equal(expected.canApprove,true);
});

test('fecha de un versionId de biblioteca pública se coteja con la edición identificada', () => {
 const lawId='MX-FED-SYNTH',versionId='MX-FED-SYNTH@2025-03-15+0123456789abcdef';
 const text='Artículo 7. Texto ficticio.\\nI. Fundamento de prueba.';
 const citation={lawId,articleId:'7',fraction:null,versionId,versionDate:'1999-12-31',passageSha256:passageSha256(text)};
 const libs={lookup:()=>({text, title:'Norma ficticia',fractions:['I']})};
 const item=build({proposals:[],reminders:[reminder({citations:[citation]})],...libs}).items[0];
 assert.equal(item.sources[0].status,'edition_date_mismatch');
 assert.equal(item.canApprove,false);
 const corrected=build({proposals:[],reminders:[reminder({citations:[{...citation,versionDate:'2025-03-15'}]})],...libs}).items[0];
 assert.equal(corrected.sources[0].status,'verified');
});
