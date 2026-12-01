import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {buildPublicLibrary, openPublicLibrary} from '../server/public-library.mjs';
import {createInboxLibrary, resolveSourceCitation} from '../server/approval-inbox-library.mjs';
import {buildApprovalInbox} from '../server/approval-inbox.mjs';

// Mismo formato de fila que tests/public-library.test.mjs; texto FICTICIO con fracciones.
const hash = s => createHash('sha256').update(s).digest('hex');
const lawId = 'MX-FED-SYNTHETIC', pdfSha256 = 'b'.repeat(64), versionId = `${lawId}@2026-10-30+${pdfSha256.slice(0,16)}`;
const text = 'Artículo 3.- Las partes sintéticas deberán, sin incorporar documentos privados ni clientes:\nI. Señalar domicilio ficticio;\nII. Contestar en el plazo ficticio.';
const row = {id:`${versionId}:art:3`, lawId, lawTitle:'Ley sintética', versionId, articleId:'3', text, textSha256:hash(text), pdfSha256, sourceUrl:'https://www.diputados.gob.mx/LeyesBiblio/pdf/Synthetic.pdf', sourcePages:[1], jurisdiction:'MX-FED', publisher:'Cámara de Diputados', retrievedAt:'2026-10-30T00:00:00Z', quality:{status:'structurally-verified', currentness:'unverified'}, effectiveAt:null, split:'train', splitGroup:lawId};

test('con la biblioteca pública real: id de búsqueda → cita exacta → verificada en la bandeja', async t => {
 const dir = await mkdtemp(path.join(tmpdir(), 'rejon-inbox-reallib-'));
 t.after(() => rm(dir, {recursive:true, force:true}));
 const corpus = JSON.stringify(row) + '\n';
 await writeFile(path.join(dir, 'corpus.jsonl'), corpus);
 await writeFile(path.join(dir, 'sha256.json'), JSON.stringify({'corpus.jsonl':hash(corpus)}));
 await writeFile(path.join(dir, 'independent-extraction-audit.json'), JSON.stringify({corpusSha256:hash(corpus), checked:1, passed:1}));
 const outputFile = path.join(dir, 'public.sqlite');
 await buildPublicLibrary({inputDir:dir, outputFile});
 const lib = await openPublicLibrary(outputFile);
 t.after(() => lib.close());
 // El agente obtiene el id desde la búsqueda, como en research.search.
 const found = lib.search({query:'domicilio'}).sources[0];
 assert.ok(found?.id?.startsWith('PUB-'));
 const citation = resolveSourceCitation(lib, {sourceId:found.id, fraction:'II'});
 assert.deepEqual({lawId:citation.lawId, articleId:citation.articleId, versionId:citation.versionId, versionDate:citation.versionDate, fraction:citation.fraction},
  {lawId, articleId:'3', versionId, versionDate:'2026-10-30', fraction:'II'});
 const inbox = buildApprovalInbox({scope:{workspaceId:'w', matterId:'m'}, now:'2026-11-01T00:00:00.000Z', ...createInboxLibrary({publicLibrary:lib}),
  reminders:[{id:'r1', workspaceId:'w', matterId:'m', kind:'deadline', title:'Plazo ficticio', dueAt:'2026-11-20', status:'proposed', citations:[citation]}]});
 assert.equal(inbox.items[0].sources[0].status, 'verified');
 assert.equal(inbox.items[0].canApprove, true);
 assert.throws(() => resolveSourceCitation(lib, {sourceId:found.id, fraction:'III'}), /fracción citada no consta/);
});
