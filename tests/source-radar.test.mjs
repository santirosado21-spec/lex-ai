import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {buildSourceRadar, createCurrentLookup} from '../server/source-radar.mjs';
import {passageSha256} from '../server/approval-inbox.mjs';
import {resolveSourceCitation} from '../server/approval-inbox-library.mjs';
import {buildPublicLibrary, openPublicLibrary} from '../server/public-library.mjs';
import {createService} from '../server/service.mjs';

// Todo es FICTICIO: leyes, ediciones, despachos y asuntos.
const hash = s => createHash('sha256').update(s).digest('hex');
const LAW = 'MX-FED-FICTICIA';
const V1 = `${LAW}@2025-03-15+0123456789abcdef`, V2 = `${LAW}@2026-06-01+fedcba9876543210`, V0 = `${LAW}@2024-01-10+00000000000000aa`;
const OLD = 'Artículo 7. Texto ficticio original.', NEW = 'Artículo 7. Texto ficticio reformado.';
const cite = (over = {}) => ({lawId:LAW, articleId:'7', fraction:null, versionId:V1, versionDate:'2025-03-15', passageSha256:passageSha256(OLD), ...over});
const matters = [{id:'m1', workspaceId:'w', title:'Asunto ficticio B'}, {id:'m2', workspaceId:'w', title:'Asunto ficticio A'}];
const proposal = (over = {}) => ({id:'p1', workspaceId:'w', matterId:'m1', status:'approved', action:'reminder.create', args:{title:'Plazo ficticio'}, citations:[cite()], ...over});
const radar = (proposals, current) => buildSourceRadar({workspaceId:'w', matters, proposals, lookupCurrent:() => current});

test('clasifica cada cita contra la edición cargada hoy, de más a menos grave', () => {
 assert.equal(radar([proposal()], {versionId:V1, versionDate:'2025-03-15', text:OLD}).alerts.length, 0);
 assert.equal(radar([proposal()], {versionId:V1, versionDate:'2025-03-15', text:OLD}).counts.current, 1);
 const cases = [
  [{versionId:V2, versionDate:'2026-06-01', text:NEW}, 'text_changed'],
  [{versionId:V2, versionDate:'2026-06-01', text:OLD}, 'new_edition_same_text'],
  [{versionId:V2, versionDate:null, text:NEW}, 'text_changed'],        // sin fecha: no se presume anterior
  [{versionId:V0, versionDate:'2024-01-10', text:NEW}, 'library_older'],
  [{versionId:V1, versionDate:'2025-03-15', text:NEW}, 'integrity'],
  [null, 'article_missing'],
 ];
 for (const [current, status] of cases) {
  const out = radar([proposal()], current);
  assert.equal(out.alerts[0].status, status, status);
  assert.equal(out.alerts[0].uses[0].matterTitle, 'Asunto ficticio B');
 }
 // Una búsqueda que lanza error se trata como artículo ausente, no tumba el radar.
 assert.equal(buildSourceRadar({workspaceId:'w', matters, proposals:[proposal()], lookupCurrent:() => { throw new Error('x'); }}).alerts[0].status, 'article_missing');
});

test('agrupa usos de la misma cita, ignora otros despachos y propuestas cerradas, y ordena por gravedad', () => {
 const lookups = [];
 const lookupCurrent = ({lawId, articleId}) => { lookups.push(`${lawId}|${articleId}`);
  return articleId === '7' ? {versionId:V2, versionDate:'2026-06-01', text:OLD} : {versionId:V2, versionDate:'2026-06-01', text:'otro'}; };
 const out = buildSourceRadar({workspaceId:'w', matters, lookupCurrent, proposals:[
  proposal({id:'p1', citations:[cite({fraction:'I'})]}),
  proposal({id:'p2', matterId:'m2', status:'pending', citations:[cite({fraction:'II'}), cite({articleId:'9', passageSha256:passageSha256('nueve')})]}),
  proposal({id:'p3', status:'rejected'}), proposal({id:'p4', status:'expired'}),
  proposal({id:'p5', workspaceId:'otro'}), proposal({id:'p6', matterId:'ajeno'}),
  proposal({id:'p7', citations:[{lawId:LAW}]}), proposal({id:'p8', citations:[]}),
 ]});
 assert.equal(out.watchedProposals, 2);
 assert.equal(out.skippedProposals, 1);
 assert.deepEqual(out.alerts.map(a => [a.articleId, a.status]), [['9', 'text_changed'], ['7', 'new_edition_same_text']]);
 assert.deepEqual(out.alerts[1].fractions, ['I', 'II']);
 assert.deepEqual(out.alerts[1].uses.map(u => [u.matterTitle, u.proposalId, u.proposalStatus]), [['Asunto ficticio A', 'p2', 'pending'], ['Asunto ficticio B', 'p1', 'approved']]);
 assert.deepEqual(lookups.sort(), [`${LAW}|7`, `${LAW}|9`]); // una búsqueda por (ley, artículo)
 assert.match(out.note, /No afirma vigencia/);
 assert.throws(() => buildSourceRadar({workspaceId:'', matters, proposals:[], lookupCurrent}), /despacho/);
});

// Biblioteca pública REAL (SQLite construida con el mismo pipeline), con dos ediciones ficticias sucesivas.
const realRow = (version, pdf, text) => ({id:`${version}:art:3`, lawId:'MX-FED-SYNTHETIC', lawTitle:'Ley sintética', versionId:version, articleId:'3', text, textSha256:hash(text), pdfSha256:pdf,
 sourceUrl:'https://www.diputados.gob.mx/LeyesBiblio/pdf/Synthetic.pdf', sourcePages:[1], jurisdiction:'MX-FED', publisher:'Cámara de Diputados', retrievedAt:'2026-10-30T00:00:00Z',
 quality:{status:'structurally-verified', currentness:'unverified'}, effectiveAt:null, split:'train', splitGroup:'MX-FED-SYNTHETIC'});
async function realLibrary(t, row) {
 const dir = await mkdtemp(path.join(tmpdir(), 'rejon-radar-reallib-'));
 t.after(() => rm(dir, {recursive:true, force:true}));
 const corpus = JSON.stringify(row) + '\n';
 await writeFile(path.join(dir, 'corpus.jsonl'), corpus);
 await writeFile(path.join(dir, 'sha256.json'), JSON.stringify({'corpus.jsonl':hash(corpus)}));
 await writeFile(path.join(dir, 'independent-extraction-audit.json'), JSON.stringify({corpusSha256:hash(corpus), checked:1, passed:1}));
 await buildPublicLibrary({inputDir:dir, outputFile:path.join(dir, 'public.sqlite')});
 const lib = await openPublicLibrary(path.join(dir, 'public.sqlite'));
 t.after(() => lib.close());
 return lib;
}

test('con la biblioteca pública real: una edición nueva con texto distinto aparece en el radar', async t => {
 const a = 'a'.repeat(64), b = 'b'.repeat(64);
 const e1 = `MX-FED-SYNTHETIC@2026-01-10+${a.slice(0,16)}`, e2 = `MX-FED-SYNTHETIC@2026-10-30+${b.slice(0,16)}`;
 const first = await realLibrary(t, realRow(e1, a, 'Artículo 3.- Texto sintético anterior, sin datos de clientes ni documentos privados:\nI. Uno;\nII. Dos.'));
 const citation = resolveSourceCitation(first, {sourceId:first.search({query:'anterior'}).sources[0].id, fraction:'II'});
 const p = proposal({citations:[citation]});
 assert.equal(buildSourceRadar({workspaceId:'w', matters, proposals:[p], lookupCurrent:createCurrentLookup(first)}).counts.current, 1);
 const second = await realLibrary(t, realRow(e2, b, 'Artículo 3.- Texto sintético reformado, sin datos de clientes ni documentos privados:\nI. Uno;\nII. Tres.'));
 const out = buildSourceRadar({workspaceId:'w', matters, proposals:[p], lookupCurrent:createCurrentLookup(second)});
 assert.equal(out.alerts.length, 1);
 assert.equal(out.alerts[0].status, 'text_changed');
 assert.deepEqual(out.alerts[0].current, {versionId:e2, versionDate:'2026-10-30', title:out.alerts[0].current.title});
 assert.equal(out.alerts[0].citedVersionDate, '2026-01-10');
 assert.deepEqual(out.alerts[0].fractions, ['II']);
});

test('radar.sources: sólo lectura, por despacho, y avisa cuando la biblioteca cambia de edición', async t => {
 const dir = mkdtempSync(path.join(tmpdir(), 'rejon-radar-service-'));
 const corpusPath = path.join(dir, 'corpus.json');
 const law = 'Texto sintético.';
 writeFileSync(corpusPath, JSON.stringify([{id:'MX-CIT', title:'Ley sintética', authority:'Fixture', jurisdiction:'MX-FED', practiceAreas:['civil'], category:'legislation', publishedAt:null, effectiveAt:null, amendedAt:null, version:'test', article:'1', url:'https://www.diputados.gob.mx/test', retrievedAt:'2026-01-01', status:'unknown-currentness', text:law, sha256:hash(law), accessNote:'synthetic'}]));
 const state = {version:V1, text:OLD};
 const publicLibrary = {
  getSource(id) { return id === 'PUB-' + hash(`${state.version}:art:7`) ? {id, lawId:LAW, version:state.version, article:'7', title:'Ley Ficticia', text:state.text} : null; },
  lookupArticle({lawId, articleId}) { return lawId === LAW && articleId === '7' ? {lawId:LAW, version:state.version, article:'7', title:'Ley Ficticia', text:state.text} : null; },
 };
 const service = await createService({dataDir:path.join(dir, 'firm'), corpusPath, publicLibrary, clock:() => new Date('2026-01-01T12:00:00Z'), inference:{async *generate(){ yield ''; }}});
 t.after(() => { try { service.close(); } catch {} rmSync(dir, {recursive:true, force:true}); });
 await assert.rejects(service.dispatch('radar.sources', {}), /despacho|Despacho|workspace/i);
 await service.dispatch('workspace.create', {name:'Despacho ficticio', practiceAreas:['civil']});
 const m = await service.dispatch('matter.create', {title:'Asunto ficticio', client:'Cliente ficticio', jurisdiction:'MX-FED'});
 const p = await service.dispatch('agent.propose', {matterId:m.id, action:'reminder.create', args:{kind:'followup', title:'Seguimiento ficticio'}, origin:'agent', citations:[cite()]});
 const before = await service.dispatch('radar.sources', {});
 assert.equal(before.counts.current, 1);
 assert.equal(before.alerts.length, 0);
 assert.deepEqual(await service.dispatch('radar.sources', {}), before); // determinista
 await assert.rejects(service.dispatch('radar.sources', {extra:true}), /no admitido/);
 // La biblioteca local se actualiza a una edición nueva con texto reformado.
 state.version = V2; state.text = NEW;
 const after = await service.dispatch('radar.sources', {});
 assert.equal(after.alerts[0].status, 'text_changed');
 assert.equal(after.alerts[0].uses[0].proposalId, p.id);
 assert.equal(after.alerts[0].uses[0].matterTitle, 'Asunto ficticio');
 // El radar no decide nada: la propuesta sigue pendiente.
 assert.equal((await service.dispatch('agent.pending', {matterId:m.id}))[0].status, 'pending');
});

test('P2 de la revisión: identidad exacta del artículo y tope sólo sobre propuestas vigiladas', () => {
 // La biblioteca devuelve otro artículo (p. ej. por plegado de diacríticos): no se compara contra él.
 const folded = createCurrentLookup({lookupArticle:() => ({lawId:LAW, article:'5-Ñ', version:V2, text:NEW, title:'Ley Ficticia'})});
 assert.equal(folded({lawId:LAW, articleId:'5-N'}), null);
 assert.equal(createCurrentLookup({lookupArticle:() => ({lawId:LAW, article:'7', version:V2, text:NEW})})({lawId:LAW, articleId:'7'}).versionDate, '2026-06-01');
 // Miles de propuestas cerradas no tumban el radar.
 const closed = Array.from({length:6000}, (_, i) => proposal({id:`r${i}`, status:'rejected'}));
 assert.equal(radar([...closed, proposal()], {versionId:V1, versionDate:'2025-03-15', text:OLD}).counts.current, 1);
 assert.throws(() => radar(Array.from({length:5001}, (_, i) => proposal({id:`a${i}`})), null), /demasiadas/);
});
