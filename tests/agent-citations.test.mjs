import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createService} from '../server/service.mjs';
import {passageSha256} from '../server/approval-inbox.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const law = 'Texto sintético: el contrato obliga a las partes a cumplir lo pactado.';
const LAW = 'MX-FED-FICTICIA', VERSION = 'MX-FED-FICTICIA@2025-03-15+0123456789abcdef';

// Biblioteca pública FICTICIA, con texto mutable para simular una edición que cambió.
function library() {
 const state = {text:'Artículo 7. Las partes ficticias deberán:\nI. Señalar domicilio;\nII. Contestar en quince días hábiles ficticios.'};
 const id = 'PUB-' + sha(`${VERSION}:art:7`);
 return {state, getSource(requested) { return requested === id ? {id, lawId:LAW, version:VERSION, article:'7', title:'Ley Ficticia', text:state.text} : null; }};
}
async function fixture(t, {dataDir} = {}) {
 const dir = mkdtempSync(join(tmpdir(), 'rejon-citations-'));
 const corpusPath = join(dir, 'corpus.json');
 writeFileSync(corpusPath, JSON.stringify([{id:'MX-CIT', title:'Ley sintética', authority:'Fixture', jurisdiction:'MX-FED', practiceAreas:['civil'], category:'legislation', publishedAt:null, effectiveAt:null, amendedAt:null, version:'test', article:'1', url:'https://www.diputados.gob.mx/test', retrievedAt:'2026-01-01', status:'unknown-currentness', text:law, sha256:sha(law), accessNote:'synthetic'}]));
 const publicLibrary = library();
 const service = await createService({dataDir:dataDir ?? join(dir,'firm'), corpusPath, publicLibrary, clock:() => new Date('2026-01-01T12:00:00Z'), inference:{async *generate(){ yield ''; }}});
 t.after(() => { try { service.close(); } catch {} rmSync(dir, {recursive:true, force:true}); });
 return {service, publicLibrary, dir};
}
const cite = (text, over = {}) => ({lawId:LAW, articleId:'7', fraction:'II', versionId:VERSION, versionDate:'2025-03-15', passageSha256:passageSha256(text), ...over});

test('una propuesta con citas válidas se guarda, se verifica en la bandeja y se aprueba', async t => {
 const {service, publicLibrary} = await fixture(t);
 await service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const a = await service.dispatch('matter.create', {title:'A', client:'Cliente ficticio', jurisdiction:'MX-FED'});
 const p = await service.dispatch('agent.propose', {matterId:a.id, action:'reminder.create', args:{kind:'deadline', title:'Contestar demanda ficticia', dueAt:'2026-01-20'}, origin:'agent', citations:[cite(publicLibrary.state.text)]});
 assert.equal(p.citations.length, 1);
 const item = (await service.dispatch('approval.inbox', {matterId:a.id})).items[0];
 assert.equal(item.sources[0].status, 'verified');
 assert.equal(item.canApprove, true); // el plazo ya tiene fundamento verificable
 const res = await service.dispatch('approval.decide', {matterId:a.id, kind:'agent', itemId:p.id, action:'approve', fingerprint:item.fingerprint});
 assert.equal(res.result.status, 'approved');
});

test('si la fuente cambia después de proponer, agent.approve se niega dentro de la transacción', async t => {
 const {service, publicLibrary} = await fixture(t);
 await service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const a = await service.dispatch('matter.create', {title:'A', client:'Cliente ficticio', jurisdiction:'MX-FED'});
 const p = await service.dispatch('agent.propose', {matterId:a.id, action:'reminder.create', args:{kind:'followup', title:'Seguimiento ficticio'}, origin:'agent', citations:[cite(publicLibrary.state.text)]});
 publicLibrary.state.text += ' (reformado)';
 // Vía directa existente (sin bandeja): también revalida.
 await assert.rejects(service.dispatch('agent.approve', {proposalId:p.id}), /ya no se puede verificar/);
 const pending = await service.dispatch('agent.pending', {matterId:a.id});
 assert.equal(pending.length, 1);
 assert.equal(pending[0].status, 'pending');
 assert.equal((await service.dispatch('reminder.list', {matterId:a.id})).length, 0);
 const item = (await service.dispatch('approval.inbox', {matterId:a.id})).items[0];
 assert.equal(item.sources[0].status, 'changed');
 assert.equal(item.canApprove, false);
});

test('citas inválidas se rechazan al proponer', async t => {
 const {service, publicLibrary} = await fixture(t);
 await service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const a = await service.dispatch('matter.create', {title:'A', client:'Cliente ficticio', jurisdiction:'MX-FED'});
 const base = {matterId:a.id, action:'reminder.create', args:{kind:'followup', title:'x'}, origin:'agent'};
 for (const citations of [[], [{...cite(publicLibrary.state.text), url:'https://example.test'}], [cite('x', {passageSha256:'XYZ'})], [cite('a'), cite('a')], Array.from({length:13}, (_, i) => cite('a', {articleId:`a${i}`})), 'texto'])
  await assert.rejects(service.dispatch('agent.propose', {...base, citations}), /Citas de la propuesta inválidas/);
 assert.equal((await service.dispatch('agent.pending', {matterId:a.id})).length, 0);
});

test('migración: una base anterior sin la columna de citas sigue funcionando', async t => {
 const first = await fixture(t);
 await first.service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const a = await first.service.dispatch('matter.create', {title:'A', client:'Cliente ficticio', jurisdiction:'MX-FED'});
 const p = await first.service.dispatch('agent.propose', {matterId:a.id, action:'reminder.create', args:{kind:'followup', title:'Antigua'}, origin:'agent'});
 first.service.close();
 const dataDir = join(first.dir, 'firm');
 const db = new DatabaseSync(join(dataDir, 'lex.sqlite'));
 db.exec('ALTER TABLE agent_action_proposals DROP COLUMN citations_json');
 assert.equal(db.prepare('PRAGMA table_info(agent_action_proposals)').all().some(c => c.name === 'citations_json'), false);
 db.close();
 const second = await fixture(t, {dataDir});
 const pending = await second.service.dispatch('agent.pending', {matterId:a.id});
 assert.deepEqual(pending.map(x => [x.id, x.citations]), [[p.id, []]]);
 assert.equal((await second.service.dispatch('approval.inbox', {matterId:a.id})).items[0].canApprove, true);
});

test('el agente cita por id de fuente y el servidor completa la cita exacta', async t => {
 const {service, publicLibrary} = await fixture(t);
 await service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const a = await service.dispatch('matter.create', {title:'A', client:'Cliente ficticio', jurisdiction:'MX-FED'});
 const sourceId = 'PUB-' + sha(`${VERSION}:art:7`);
 const base = {matterId:a.id, action:'reminder.create', args:{kind:'deadline', title:'Plazo ficticio', dueAt:'2026-01-20'}, origin:'agent'};
 const p = await service.dispatch('agent.propose', {...base, citations:[{sourceId, fraction:'II'}]});
 assert.deepEqual(p.citations, [cite(publicLibrary.state.text)]); // ley, edición, fecha y hash completados por el servidor
 const item = (await service.dispatch('approval.inbox', {matterId:a.id})).items[0];
 assert.equal(item.sources[0].status, 'verified');
 assert.equal(item.canApprove, true);
 // Referencias que no se pueden resolver se rechazan al proponer y no se guarda nada.
 await assert.rejects(service.dispatch('agent.propose', {...base, citations:[{sourceId:'PUB-' + 'f'.repeat(64)}]}), /no está en la biblioteca local/);
 await assert.rejects(service.dispatch('agent.propose', {...base, citations:[{sourceId, fraction:'IV'}]}), /fracción citada no consta/);
 await assert.rejects(service.dispatch('agent.propose', {...base, citations:[{sourceId, extra:1}]}), /Citas de la propuesta inválidas/);
 await assert.rejects(service.dispatch('agent.propose', {...base, citations:[{sourceId:'MX-FED-X'}]}), /Citas de la propuesta inválidas/);
 await assert.rejects(service.dispatch('agent.propose', {...base, citations:[{sourceId}, {sourceId}]}), /Citas de la propuesta inválidas/); // duplicada tras resolver
 assert.equal((await service.dispatch('agent.pending', {matterId:a.id})).length, 1);
});

test('sin biblioteca pública, una cita por id de fuente falla cerrado', async t => {
 const dir = mkdtempSync(join(tmpdir(), 'rejon-citations-nolib-'));
 const corpusPath = join(dir, 'corpus.json');
 writeFileSync(corpusPath, JSON.stringify([{id:'MX-CIT', title:'Ley sintética', authority:'Fixture', jurisdiction:'MX-FED', practiceAreas:['civil'], category:'legislation', publishedAt:null, effectiveAt:null, amendedAt:null, version:'test', article:'1', url:'https://www.diputados.gob.mx/test', retrievedAt:'2026-01-01', status:'unknown-currentness', text:law, sha256:sha(law), accessNote:'synthetic'}]));
 const service = await createService({dataDir:join(dir,'firm'), corpusPath, clock:() => new Date('2026-01-01T12:00:00Z'), inference:{async *generate(){ yield ''; }}});
 t.after(() => { service.close(); rmSync(dir, {recursive:true, force:true}); });
 await service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const a = await service.dispatch('matter.create', {title:'A', client:'Cliente ficticio', jurisdiction:'MX-FED'});
 await assert.rejects(service.dispatch('agent.propose', {matterId:a.id, action:'reminder.create', args:{kind:'followup', title:'x'}, origin:'agent', citations:[{sourceId:'PUB-' + 'a'.repeat(64)}]}), /no está en la biblioteca local/);
});

test('P2: una cita exacta con fecha de edición discordante se rechaza al proponer y no se aprueba si ya estaba guardada', async t => {
 const {service, publicLibrary, dir} = await fixture(t);
 await service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const a = await service.dispatch('matter.create', {title:'A', client:'Cliente ficticio', jurisdiction:'MX-FED'});
 const base = {matterId:a.id, action:'reminder.create', args:{kind:'followup', title:'Seguimiento ficticio'}, origin:'agent'};
 await assert.rejects(service.dispatch('agent.propose', {...base, citations:[cite(publicLibrary.state.text, {versionDate:'1999-12-31'})]}), /no corresponde a la edición/);
 assert.equal((await service.dispatch('agent.pending', {matterId:a.id})).length, 0);
 // Registro heredado (guardado antes de esta regla): se simula escribiendo la fecha falsa directo en la base.
 const ok = await service.dispatch('agent.propose', {...base, citations:[cite(publicLibrary.state.text)]});
 service.close();
 const db = new DatabaseSync(join(dir, 'firm', 'lex.sqlite'));
 const forged = JSON.stringify([cite(publicLibrary.state.text, {versionDate:'1999-12-31'})]);
 db.prepare('UPDATE agent_action_proposals SET citations_json=? WHERE id=?').run(forged, ok.id);
 db.close();
 const again = await fixture(t, {dataDir:join(dir, 'firm')});
 const item = (await again.service.dispatch('approval.inbox', {matterId:a.id})).items[0];
 assert.equal(item.sources[0].status, 'version_mismatch');
 assert.equal(item.canApprove, false);
 await assert.rejects(again.service.dispatch('agent.approve', {proposalId:ok.id}), /ya no se puede verificar/);
 assert.equal((await again.service.dispatch('agent.pending', {matterId:a.id}))[0].status, 'pending');
});
