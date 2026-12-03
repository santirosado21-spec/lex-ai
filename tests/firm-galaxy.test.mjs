import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {buildFirmGalaxy} from '../server/firm-galaxy.mjs';
import {passageSha256} from '../server/approval-inbox.mjs';
import {createService} from '../server/service.mjs';

// Todo FICTICIO: despacho, asuntos, contrapartes, documentos y citas.
const W = 'w';
const matters = [
 {id:'a', workspaceId:W, title:'Asunto ficticio A', counterparties:['Proveedora Ficticia, S.A. de C.V.']},
 {id:'b', workspaceId:W, title:'Asunto ficticio B', counterparties:['PROVEEDORA FICTICIA SA', 'Otra Parte Ficticia']},
 {id:'c', workspaceId:W, title:'Asunto ficticio C', counterparties:[]},
 {id:'x', workspaceId:'otro', title:'Asunto de otro despacho', counterparties:['Proveedora Ficticia, S.A.']},
];
const cite = articleId => ({lawId:'MX-FED-CCF', articleId, fraction:null, versionId:'MX-FED-CCF@2026-10-30+0123456789abcdef', versionDate:'2026-10-30', passageSha256:'a'.repeat(64)});
const data = {
 workspaceId:W, matters, lawTitles:{'MX-FED-CCF':'CÓDIGO Civil Federal', 'MX-FED-CPF':'CÓDIGO Penal Federal'},
 documents:[{id:'d1', matterId:'a', name:'Contrato ficticio.docx'}, {id:'d2', matterId:'b', name:'Demanda ficticia.pdf'}, {id:'dx', matterId:'x', name:'Ajeno.pdf'}],
 answers:[{id:'r1', workspaceId:W, matterId:'a', citations:[{lawId:'MX-FED-CCF', article:'1797'}, {category:'internal-firm-document', documentId:'d1'}]},
  {id:'r2', workspaceId:W, matterId:'b', citations:[{lawId:'MX-FED-CCF', article:'1797'}, {lawId:'MX-FED-CPF', article:'13'}]},
  {id:'rx', workspaceId:'otro', matterId:'x', citations:[{lawId:'MX-FED-CCF', article:'1797'}]}],
 proposals:[{id:'p1', workspaceId:W, matterId:'c', status:'approved', citations:[cite('1797')]}, {id:'p2', workspaceId:W, matterId:'c', status:'rejected', citations:[cite('2000')]}],
 reminders:[{id:'t1', workspaceId:W, matterId:'a', kind:'deadline', status:'approved', title:'Contestar ficticia', dueAt:'2026-12-20'},
  {id:'t2', workspaceId:W, matterId:'a', kind:'followup', status:'approved', title:'Llamada'}, {id:'t3', workspaceId:W, matterId:'b', kind:'deadline', status:'dismissed', title:'Descartado'}],
};

test('arma el mapa del despacho: asuntos, documentos, leyes, artículos, contrapartes y plazos, sin cruzar despachos', () => {
 const g = buildFirmGalaxy(data);
 // Misma regla que Conflictos: «S.A.» y «A.C.» no fusionan nombres distintos por espacios.
 assert.equal(buildFirmGalaxy({...data, matters:[{id:'a', workspaceId:W, title:'A', counterparties:['Ana Maria S.A.']}, {id:'b', workspaceId:W, title:'B', counterparties:['AnaMaria']}]}).insights.sharedCounterparties.length, 0);
 assert.deepEqual(g.counts, {article:2, counterparty:2, deadline:1, document:2, law:2, matter:3});
 assert.ok(!g.nodes.some(n => n.id.includes(':x') || n.label.includes('otro') || n.label === 'Ajeno.pdf'));
 const art = g.nodes.find(n => n.id === 'article:MX-FED-CCF:1797');
 assert.equal(art.matters, 3); // A y B por respuestas, C por la propuesta aprobada
 assert.ok(!g.nodes.some(n => n.id === 'article:MX-FED-CCF:2000')); // propuesta rechazada no cuenta
 assert.ok(g.edges.some(e => e.source === 'law:MX-FED-CCF' && e.target === art.id && e.kind === 'contains'));
 // La misma contraparte escrita distinto se reconoce, y se señala como repetida (no como conflicto).
 assert.deepEqual(g.insights.sharedCounterparties.map(p => [p.label, p.matters]), [['Proveedora Ficticia, S.A. de C.V.', 2]]);
 assert.deepEqual(g.insights.topArticles[0], {id:art.id, label:'CÓDIGO Civil Federal, art. 1797', matters:3});
 assert.deepEqual(g.insights.mattersWithoutDocuments.map(m => m.label), ['Asunto ficticio C']);
 assert.match(g.note, /no un dictamen/);
 assert.deepEqual(buildFirmGalaxy(data), g); // determinista
});

test('grafo local de un asunto: lo suyo y sólo lo compartido con otros asuntos', () => {
 const g = buildFirmGalaxy({...data, focusMatterId:'c'});
 assert.deepEqual(g.nodes.map(n => n.id).sort(), ['article:MX-FED-CCF:1797', 'law:MX-FED-CCF', 'matter:a', 'matter:b', 'matter:c']);
 const a = buildFirmGalaxy({...data, focusMatterId:'a'});
 const ids = new Set(a.nodes.map(n => n.id));
 assert.ok(ids.has('document:d1') && ids.has('deadline:t1') && ids.has('matter:b')); // B comparte artículo y contraparte
 assert.ok(!ids.has('document:d2') && !ids.has('party:otra-parte-ficticia') && !ids.has('article:MX-FED-CPF:13')); // lo de B que no comparte, fuera
 assert.throws(() => buildFirmGalaxy({...data, focusMatterId:'x'}), /no encontrado/);
 assert.throws(() => buildFirmGalaxy({...data, workspaceId:''}), /despacho/);
});

test('con muchos nodos conserva todos los asuntos y suelta primero documentos', () => {
 const many = Array.from({length:900}, (_, i) => ({id:`doc${i}`, matterId:'a', name:`Documento ficticio ${i}`}));
 const g = buildFirmGalaxy({...data, documents:many});
 assert.equal(g.nodes.length, 800);
 assert.equal(g.counts.matter, 3);
 assert.ok(g.truncated > 0);
 assert.ok(g.edges.every(e => g.nodes.some(n => n.id === e.source) && g.nodes.some(n => n.id === e.target)));
});

test('galaxy.firm en el servicio: sólo lectura, despacho actual, campos cerrados', async t => {
 const dir = mkdtempSync(path.join(tmpdir(), 'rejon-galaxy-'));
 const corpusPath = path.join(dir, 'corpus.json');
 const law = 'Texto sintético.';
 writeFileSync(corpusPath, JSON.stringify([{id:'MX-CIT', title:'Ley sintética', authority:'Fixture', jurisdiction:'MX-FED', practiceAreas:['civil'], category:'legislation', publishedAt:null, effectiveAt:null, amendedAt:null, version:'test', article:'1', url:'https://www.diputados.gob.mx/test', retrievedAt:'2026-01-01', status:'unknown-currentness', text:law, sha256:createHash('sha256').update(law).digest('hex'), accessNote:'synthetic'}]));
 const LAW = 'MX-FED-FICTICIA', VERSION = `${LAW}@2025-03-15+0123456789abcdef`, TEXT = 'Artículo 7. Texto ficticio.';
 const publicLibrary = {
  status:() => ({laws:[{id:LAW, title:'Ley Ficticia', jurisdiction:'MX-FED'}]}),
  getSource(id) { return id === 'PUB-' + createHash('sha256').update(`${VERSION}:art:7`).digest('hex') ? {id, lawId:LAW, version:VERSION, article:'7', title:'Ley Ficticia', text:TEXT} : null; },
 };
 const service = await createService({dataDir:path.join(dir, 'firm'), corpusPath, publicLibrary, clock:() => new Date('2026-01-01T12:00:00Z'), inference:{async *generate(){ yield ''; }}});
 t.after(() => { try { service.close(); } catch {} rmSync(dir, {recursive:true, force:true}); });
 await assert.rejects(service.dispatch('galaxy.firm', {}), /despacho|Despacho|workspace/i);
 await service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const a = await service.dispatch('matter.create', {title:'Asunto ficticio A', client:'Cliente ficticio', jurisdiction:'MX-FED', counterparties:['Parte Ficticia']});
 const b = await service.dispatch('matter.create', {title:'Asunto ficticio B', client:'Cliente ficticio', jurisdiction:'MX-FED', counterparties:['parte ficticia']});
 await service.dispatch('agent.propose', {matterId:a.id, action:'reminder.create', args:{kind:'followup', title:'Seguimiento ficticio'}, origin:'agent',
  citations:[{lawId:LAW, articleId:'7', fraction:null, versionId:VERSION, versionDate:'2025-03-15', passageSha256:passageSha256(TEXT)}]});
 const g = await service.dispatch('galaxy.firm', {});
 assert.equal(g.counts.matter, 2);
 assert.equal(g.nodes.find(n => n.id === `law:${LAW}`).label, 'Ley Ficticia');
 assert.deepEqual(g.insights.sharedCounterparties.map(p => p.matters), [2]);
 assert.deepEqual(await service.dispatch('galaxy.firm', {}), g);
 const local = await service.dispatch('galaxy.firm', {matterId:b.id});
 assert.ok(local.nodes.some(n => n.id === `matter:${a.id}`)); // comparten contraparte
 await assert.rejects(service.dispatch('galaxy.firm', {matterId:'no-existe'}), /Asunto/);
 await assert.rejects(service.dispatch('galaxy.firm', {extra:1}), /no admitido/);
 assert.equal((await service.dispatch('agent.pending', {matterId:a.id})).length, 1); // nada cambió
});
