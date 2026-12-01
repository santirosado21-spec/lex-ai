import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {createService} from '../server/service.mjs';
import {buildApprovalInbox, passageSha256} from '../server/approval-inbox.mjs';
import {createInboxLibrary, fractionsOf} from '../server/approval-inbox-library.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const law = 'Texto sintético: el contrato obliga a las partes a cumplir lo pactado.';

async function fixture(t) {
 const dir = mkdtempSync(join(tmpdir(), 'rejon-inbox-'));
 const corpusPath = join(dir, 'corpus.json');
 writeFileSync(corpusPath, JSON.stringify([{id:'MX-INBOX', title:'Ley sintética', authority:'Fixture', jurisdiction:'MX-FED', practiceAreas:['civil'], category:'legislation', publishedAt:null, effectiveAt:null, amendedAt:null, version:'test', article:'1', url:'https://www.diputados.gob.mx/test', retrievedAt:'2026-01-01', status:'unknown-currentness', text:law, sha256:sha(law), accessNote:'synthetic'}]));
 let fetched = 0; const realFetch = globalThis.fetch; globalThis.fetch = async () => { fetched++; throw new Error('red prohibida'); };
 const service = await createService({dataDir:join(dir,'firm'), corpusPath, clock:() => new Date('2026-01-01T12:00:00Z'), inference:{async *generate(){ yield ''; }}});
 t.after(() => { globalThis.fetch = realFetch; service.close(); rmSync(dir, {recursive:true, force:true}); });
 await service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const a = await service.dispatch('matter.create', {title:'A', client:'Cliente ficticio A', jurisdiction:'MX-FED'});
 const b = await service.dispatch('matter.create', {title:'B', client:'Cliente ficticio B', jurisdiction:'MX-FED'});
 return {service, a, b, fetched:() => fetched};
}
const propose = (service, matterId, args) => service.dispatch('agent.propose', {matterId, action:'reminder.create', args, origin:'agent'});

test('approval.inbox lista lo pendiente del asunto, bloquea plazos sin fuente y no muta nada', async t => {
 const {service, a, b, fetched} = await fixture(t);
 const plazo = await propose(service, a.id, {kind:'deadline', title:'Contestar demanda ficticia', dueAt:'2026-01-20'});
 const seguimiento = await propose(service, a.id, {kind:'followup', title:'Llamar al cliente ficticio'});
 await propose(service, b.id, {kind:'followup', title:'Asunto ajeno'});
 await service.dispatch('reminder.create', {matterId:a.id, kind:'followup', title:'Ya aprobado por el usuario'});
 const inbox = await service.dispatch('approval.inbox', {matterId:a.id});
 assert.deepEqual(inbox.items.map(i => i.id).sort(), [plazo.id, seguimiento.id].sort());
 const byId = Object.fromEntries(inbox.items.map(i => [i.id, i]));
 assert.equal(byId[plazo.id].canApprove, false);
 assert.match(byId[plazo.id].blockers.join(' '), /sin fuente verificable/);
 assert.equal(byId[seguimiento.id].canApprove, true);
 assert.deepEqual(inbox.counts, {total:2, shown:2, ready:1, blocked:1});
 // Sólo lectura: las propuestas siguen pendientes e intactas.
 const pending = await service.dispatch('agent.pending', {matterId:a.id});
 assert.equal(pending.length, 2);
 assert.ok(pending.every(p => p.status === 'pending'));
 const reminders = await service.dispatch('reminder.list', {matterId:a.id});
 assert.equal(reminders.length, 1);
 assert.equal(reminders[0].status, 'approved');
 assert.deepEqual(await service.dispatch('approval.inbox', {matterId:a.id}), inbox); // determinista y sin efectos
 assert.equal(fetched(), 0);
});

test('approval.inbox exige un asunto válido del despacho y rechaza campos extra', async t => {
 const {service, a} = await fixture(t);
 await assert.rejects(service.dispatch('approval.inbox', {matterId:'no-existe'}), /Asunto/);
 await assert.rejects(service.dispatch('approval.inbox', {matterId:a.id, extra:true}), /no admitido/);
});

// Biblioteca pública FICTICIA con la misma identidad de artículo que public-library.mjs.
function fakeLibrary() {
 const lawId = 'MX-FED-FICTICIA', version = 'MX-FED-FICTICIA@2025-03-15+0123456789abcdef';
 const text = 'Artículo 7. Las partes ficticias deberán:\nI. Señalar domicilio;\nII.- Exhibir identificación ficticia, y\nIII) Firmar el escrito.\nCC. Juez ficticio.';
 const id = 'PUB-' + sha(`${version}:art:7`);
 const library = {getSource(requested) { if (requested === id) return {id, lawId, version, article:'7', title:'Ley Ficticia', text}; return null; }};
 return {library, lawId, version, text};
}

test('el adaptador sólo reconoce la edición cargada exacta y verifica fracciones', () => {
 const {library, lawId, version, text} = fakeLibrary();
 assert.deepEqual(fractionsOf(text), ['I','II']); // «III)» es inciso/forma no aceptada: no cuenta
 // Siglas y letras sueltas no son fracciones; sólo la secuencia I, II, III… desde I.
 for (const noise of ['LIC. Juan Ficticio', 'CC. Jueces', 'LI. x', 'XL. x', 'CIVIL\nCV. x', 'C.- x', '  V - x', 'C) inciso'])
  assert.deepEqual(fractionsOf(noise), [], noise);
 assert.deepEqual(fractionsOf('I. uno\nCC. salto\nII. dos\nIV. salto\nIII.- tres'), ['I','II','III']);
 const {lookup} = createInboxLibrary({publicLibrary:library});
 const cite = over => ({lawId, articleId:'7', fraction:'II', versionId:version, versionDate:'2025-03-15', passageSha256:passageSha256(text), ...over});
 const scope = {workspaceId:'ws-f', matterId:'asunto-f'};
 const reminder = citations => ({id:'r1', workspaceId:'ws-f', matterId:'asunto-f', kind:'deadline', title:'Plazo ficticio', dueAt:'2026-02-01T10:00-06:00', status:'proposed', citations});
 const run = citation => buildApprovalInbox({scope, now:'2026-01-01T12:00:00.000Z', lookup, reminders:[reminder([citation])]}).items[0];
 assert.equal(run(cite()).sources[0].status, 'verified');
 assert.equal(run(cite()).canApprove, true);
 assert.equal(run(cite({fraction:'IV'})).sources[0].status, 'fraction_unverified');
 assert.equal(run(cite({fraction:'III'})).sources[0].status, 'fraction_unverified');
 assert.equal(run(cite({fraction:'CC'})).sources[0].status, 'fraction_unverified');
 assert.equal(run(cite({versionId:`${lawId}@2024-01-01+ffffffffffffffff`})).sources[0].status, 'missing');
 assert.equal(run(cite({articleId:'8'})).sources[0].status, 'missing');
 assert.equal(run(cite({lawId:'MX-FED-OTRA', versionId:version})).sources[0].status, 'missing');
 assert.equal(run(cite({passageSha256:passageSha256(text + ' cambio')})).sources[0].status, 'changed');
 // Sin biblioteca o con una que falla: la fuente queda «missing», nunca verificada.
 assert.equal(createInboxLibrary({}).lookup(cite()), null);
 assert.equal(createInboxLibrary({publicLibrary:{getSource(){ throw new Error('io'); }}}).lookup(cite()), null);
});

test('la bandeja acepta la misma gramática de fecha que reminderDueAt', () => {
 const scope = {workspaceId:'ws-f', matterId:'asunto-f'};
 const r = dueAt => ({id:'r-'+dueAt.length, workspaceId:'ws-f', matterId:'asunto-f', kind:'followup', title:'x', dueAt, status:'proposed'});
 const inbox = buildApprovalInbox({scope, now:'2026-01-01T12:00:00.000Z', lookup:() => null,
  reminders:[r('2026-02-01'), r('2026-02-01T10:00Z'), r('2026-02-01T10:00:30-06:00')]});
 assert.equal(inbox.counts.total, 3);
});

test('approval.decide reconstruye la vista: huella vieja, plazo sin fuente y entradas inválidas se rechazan', async t => {
 const {service, a, b} = await fixture(t);
 const plazo = await propose(service, a.id, {kind:'deadline', title:'Plazo ficticio', dueAt:'2026-01-20'});
 const seg = await propose(service, a.id, {kind:'followup', title:'Seguimiento ficticio'});
 const inbox = await service.dispatch('approval.inbox', {matterId:a.id});
 const fp = id => inbox.items.find(i => i.id === id).fingerprint;
 const decideIt = over => service.dispatch('approval.decide', {matterId:a.id, kind:'agent', itemId:seg.id, action:'approve', fingerprint:fp(seg.id), ...over});
 await assert.rejects(decideIt({itemId:plazo.id, fingerprint:fp(plazo.id)}), /fuente verificable/);
 await assert.rejects(decideIt({fingerprint:'0'.repeat(64)}), /cambió desde que lo viste/);
 await assert.rejects(decideIt({action:'execute'}), /inválida/);
 await assert.rejects(decideIt({kind:'reminder'}), /ya no está en la bandeja/);
 await assert.rejects(decideIt({matterId:b.id}), /ya no está en la bandeja/); // otro asunto: no se encuentra
 await assert.rejects(decideIt({extra:1}), /no admitido/);
 // Nada de lo anterior cambió estado.
 assert.equal((await service.dispatch('agent.pending', {matterId:a.id})).length, 2);
 const ok = await decideIt({});
 assert.equal(ok.decision, 'approved');
 assert.equal(ok.result.status, 'approved');
 const created = await service.dispatch('reminder.list', {matterId:a.id});
 assert.ok(created.some(r => r.title === 'Seguimiento ficticio'));
 // Una vez decidido ya no aparece; repetir la decisión falla cerrado.
 assert.deepEqual((await service.dispatch('approval.inbox', {matterId:a.id})).items.map(i => i.id), [plazo.id]);
 await assert.rejects(decideIt({}), /ya no está en la bandeja/);
 // Rechazar un plazo bloqueado sí se permite (no requiere fuente).
 const r = await service.dispatch('approval.decide', {matterId:a.id, kind:'agent', itemId:plazo.id, action:'reject', fingerprint:fp(plazo.id)});
 assert.equal(r.decision, 'rejected');
 assert.equal((await service.dispatch('approval.inbox', {matterId:a.id})).items.length, 0);
});

test('approval.decide sobre recordatorios propuestos por el planificador', async t => {
 const {service, a} = await fixture(t);
 await service.dispatch('reminder.create', {matterId:a.id, kind:'deadline', title:'Contestación ficticia', dueAt:'2026-01-03'});
 await service.dispatch('planner.propose', {matterId:a.id});
 const inbox = await service.dispatch('approval.inbox', {matterId:a.id});
 const reminders = inbox.items.filter(i => i.kind === 'reminder');
 assert.ok(reminders.length > 0, 'el planificador debe proponer al menos un recordatorio');
 assert.ok(reminders.every(i => i.canApprove), 'los seguimientos del planificador no afirman fundamento');
 for (const item of reminders) {
  const action = reminders.indexOf(item) % 2 ? 'reject' : 'approve';
  const res = await service.dispatch('approval.decide', {matterId:a.id, kind:'reminder', itemId:item.id, action, fingerprint:item.fingerprint});
  assert.equal(res.result.status, action === 'approve' ? 'approved' : 'dismissed');
 }
 assert.equal((await service.dispatch('approval.inbox', {matterId:a.id})).items.filter(i => i.kind === 'reminder').length, 0);
});

test('approval.decide informa lo que realmente quedó si otra decisión gana la carrera', async t => {
 const {service, a} = await fixture(t);
 const seg = await propose(service, a.id, {kind:'followup', title:'Carrera ficticia'});
 const item = (await service.dispatch('approval.inbox', {matterId:a.id})).items[0];
 // Simula que otra decisión llegó primero por la vía directa existente.
 await service.dispatch('agent.reject', {proposalId:seg.id});
 await assert.rejects(service.dispatch('approval.decide', {matterId:a.id, kind:'agent', itemId:seg.id, action:'approve', fingerprint:item.fingerprint}), /ya no está en la bandeja/);
});
