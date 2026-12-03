import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseLawQuery, lookupLawArticle} from '../server/law-quick-lookup.mjs';
import {buildPublicLibrary, openPublicLibrary} from '../server/public-library.mjs';
import {startServer} from '../server/main.mjs';

// Títulos REALES de las 303 leyes del manifiesto público (sólo metadatos); los textos de artículo de abajo son FICTICIOS.
const manifest = JSON.parse(await readFile(new URL('../resources/public-library.sqlite.manifest.json', import.meta.url), 'utf8'));
const laws = manifest.laws;
const parse = text => { const r = parseLawQuery(text, laws); return [r.lawId, r.articleId, r.reason]; };

test('entiende cómo se pide un artículo en clase o en el despacho', () => {
 const cases = [
  ['art. 13 penal', 'MX-FED-CPF', '13'],
  ['13 penal', 'MX-FED-CPF', '13'],
  ['1916 civil', 'MX-FED-CCF', '1916'],
  ['el 14 constitucional', 'MX-FED-CPEUM', '14'],
  ['artículo 1o. de la Constitución', 'MX-FED-CPEUM', '1'],
  ['cpeum 1', 'MX-FED-CPEUM', '1'],
  ['lft 47', 'MX-FED-LFT', '47'],
  ['Art 47 de la Ley Federal del Trabajo', 'MX-FED-LFT', '47'],
  ['211 bis 1 cpf', 'MX-FED-CPF', '211-BIS-1'],
  ['artículo 17-H del Código Fiscal de la Federación', 'MX-FED-CFF', '17-H'],
  ['art 17 h cff', 'MX-FED-CFF', '17-H'],
  ['art. 75 código de comercio', 'MX-FED-CCOM', '75'],
  ['170 amparo', 'MX-FED-LAMP', '170'],
  ['artículo 1 de la Ley de Comercio Exterior', 'MX-FED-LCE', '1'],
  ['art 9 ley del impuesto sobre la renta', 'MX-FED-LISR', '9'],
  ['art. 2 procedimientos penales', 'MX-FED-CNPP', '2'],
  ['art. 5 código penal federal', 'MX-FED-CPF', '5'],
  ['art 26 quater cff', 'MX-FED-CFF', '26-QUATER'],
 ];
 for (const [query, lawId, articleId] of cases) assert.deepEqual(parse(query).slice(0, 2), [lawId, articleId], query);
});

test('no adivina: sin ley pide la ley; un código local no cargado no cae al federal; cifras del texto no son artículos', () => {
 assert.deepEqual(parse('art. 13'), [null, '13', 'need_law']);
 assert.deepEqual(parse('código penal'), [null, null, 'not_a_reference']); // sin «federal» ni número no basta
 assert.deepEqual(parse('lft'), ['MX-FED-LFT', null, 'need_article']);
 assert.equal(parse('art 13 código penal de la cdmx')[2], 'local_not_loaded');
 assert.equal(parse('13 penal local')[2], 'local_not_loaded');
 assert.equal(parse('plazo de 300 días en materia penal')[0], null);
 assert.equal(parse('')[2], 'invalid');
 assert.equal(parse('x'.repeat(201))[2], 'invalid');
 assert.equal(parseLawQuery('13 penal', null).reason, 'unavailable');
});

test('revisión independiente de #58: nunca cae a otra ley ni a otro artículo en silencio', () => {
 // P1: códigos y constituciones locales, con nombre de estado o abreviatura.
 for (const q of ['art 13 codigo penal de jalisco', 'art 13 codigo penal de puebla', 'art 1916 codigo civil de nuevo leon', 'art 13 penal tamaulipas',
  'art 13 codigo civil edomex', 'art 13 codigo penal nl', 'art 13 codigo civil estado de mexico', 'art 13 codigo civil d.f.', 'art 13 penal cd. mx',
  'art 13 civil dist federal', 'art 13 constitucion de la cdmx', 'art 13 constitucion politica del estado de jalisco', 'art 13 constitucion local',
  'art 4 constitucion politica de la ciudad de mexico', 'art 2 código civil de yucatán'])
  assert.equal(parse(q)[2], 'local_not_loaded', q);
 // P1: procesal civil no cae al civil sustantivo.
 for (const q of ['art 13 codigo de procedimientos civiles', 'art 13 procedimientos civiles', 'art 13 codigo procesal civil', 'art 13 civil procedimientos'])
  assert.equal(parse(q)[2], 'ambiguous_law', q);
 assert.deepEqual(parse('art 13 código federal de procedimientos civiles').slice(0, 2), ['MX-FED-CFPC', '13']);
 assert.deepEqual(parse('art 13 código nacional de procedimientos civiles y familiares').slice(0, 2), ['MX-FED-CNPCF', '13']);
 // P2: conjunciones, rangos, varios artículos y números largos.
 for (const q of ['art 17 a 20 cff', 'art 5 a 7 lft', 'art 14 y 16 constitucional', 'art 5 o 6 constitucional', 'art. 13 y 14 penal', 'art 13 14 penal', 'art 13 cpf y 14 cff'])
  assert.equal(parse(q)[2], 'ambiguous_article', q);
 assert.equal(parse('art 1234567 penal')[1], null);
 for (const q of ['art 17 hh cff', 'art 17 a cff', 'art 123 a constitucional', '123 a constitucional']) assert.notEqual(parse(q)[2], 'explicit', q);
 assert.equal(parse('art 13 mexico penal')[2], 'local_not_loaded');
 assert.deepEqual(parse('art 17-a cff').slice(0, 2), ['MX-FED-CFF', '17-A']);
 assert.deepEqual(parse('art 17a cff').slice(0, 2), ['MX-FED-CFF', '17-A']);
 // Títulos federales que mencionan el Distrito Federal o «Estados Unidos Mexicanos» siguen siendo federales.
 assert.deepEqual(parse('art 1 constitución política de los estados unidos mexicanos').slice(0, 2), ['MX-FED-CPEUM', '1']);
 assert.deepEqual(parse('artículo 2 del estatuto de gobierno del distrito federal').slice(0, 2), ['MX-FED-10', '2']);
});

// Biblioteca pública REAL (mismo pipeline SQLite) con textos ficticios para dos códigos.
const hash = s => createHash('sha256').update(s).digest('hex');
function row(lawId, title, articleId, body) {
 const pdf = hash(lawId).slice(0, 64), version = `${lawId}@2026-10-30+${pdf.slice(0, 16)}`;
 const text = `Artículo ${articleId}.- ${body} Texto ficticio de prueba sin datos de clientes ni documentos privados.`;
 return {id:`${version}:art:${articleId}`, lawId, lawTitle:title, versionId:version, articleId, text, textSha256:hash(text), pdfSha256:pdf,
  sourceUrl:'https://www.diputados.gob.mx/LeyesBiblio/pdf/Synthetic.pdf', sourcePages:[1], jurisdiction:'MX-FED', publisher:'Cámara de Diputados',
  retrievedAt:'2026-10-30T00:00:00Z', quality:{status:'structurally-verified', currentness:'unverified'}, effectiveAt:null, split:'train', splitGroup:lawId};
}
async function library(t) {
 const dir = await mkdtemp(path.join(tmpdir(), 'rejon-ley-a-la-mano-'));
 t.after(() => rm(dir, {recursive:true, force:true}));
 const rows = [row('MX-FED-CPF', 'CÓDIGO Penal Federal', '12', 'Tentativa ficticia.'), row('MX-FED-CPF', 'CÓDIGO Penal Federal', '13', 'Autores y partícipes ficticios.'),
  row('MX-FED-CPF', 'CÓDIGO Penal Federal', '14', 'Concurso ficticio.'), row('MX-FED-CCF', 'CÓDIGO Civil Federal', '1916', 'Daño moral ficticio.')];
 const corpus = rows.map(r => JSON.stringify(r)).join('\n') + '\n';
 await writeFile(path.join(dir, 'corpus.jsonl'), corpus);
 await writeFile(path.join(dir, 'sha256.json'), JSON.stringify({'corpus.jsonl':hash(corpus)}));
 await writeFile(path.join(dir, 'independent-extraction-audit.json'), JSON.stringify({corpusSha256:hash(corpus), checked:1, passed:1}));
 const outputFile = path.join(dir, 'public.sqlite');
 await buildPublicLibrary({inputDir:dir, outputFile});
 return {outputFile, dir};
}

test('con la biblioteca pública real: artículo exacto con procedencia, anterior y siguiente', async t => {
 const {outputFile} = await library(t);
 const lib = await openPublicLibrary(outputFile);
 t.after(() => lib.close());
 const hit = lookupLawArticle({publicLibrary:lib, query:'art. 13 penal'});
 assert.equal(hit.status, 'found');
 assert.equal(hit.law.title, 'CÓDIGO Penal Federal');
 assert.equal(hit.article.articleId, '13');
 assert.match(hit.article.text, /Autores y partícipes ficticios/);
 assert.equal(hit.article.editionDate, '2026-10-30');
 assert.deepEqual([hit.previous?.articleId, hit.next?.articleId], ['12', '14']);
 assert.match(hit.note, /No afirma vigencia/);
 // Bordes: el primero no tiene anterior; nunca salta a otra ley.
 const first = lookupLawArticle({publicLibrary:lib, lawId:'MX-FED-CPF', articleId:'12'});
 assert.deepEqual([first.previous, first.next?.articleId], [null, '13']);
 const last = lookupLawArticle({publicLibrary:lib, lawId:'MX-FED-CPF', articleId:'14'});
 assert.equal(last.next, null);
 assert.equal(lookupLawArticle({publicLibrary:lib, query:'1916 civil'}).article.articleId, '1916');
 assert.equal(lookupLawArticle({publicLibrary:lib, query:'art 99 penal'}).status, 'article_not_found');
 assert.equal(lookupLawArticle({publicLibrary:lib, query:'art. 47 ley federal del trabajo'}).status, 'law_not_loaded'); // sólo dos leyes en esta biblioteca
 assert.equal(lookupLawArticle({publicLibrary:null, query:'13 penal'}).status, 'unavailable');
 assert.throws(() => lib.articleNeighbors({lawId:'MX-FED-CPF', sourceId:'nope'}), /Invalid neighbor/);
});

test('library.article por HTTP: autenticado, campos cerrados y sólo lectura', async t => {
 const {outputFile, dir} = await library(t);
 const engine = {status:async () => ({state:'stopped'}), stop:async () => {}, initialize:async () => ({state:'stopped'})};
 const app = await startServer({dataDir:path.join(dir, 'data'), inference:engine, libraryPath:outputFile});
 t.after(() => app.close());
 const call = (payload, auth = true) => fetch(app.connection.url + '/api', {method:'POST', headers:{'Content-Type':'application/json', ...(auth ? {Authorization:'Bearer ' + app.connection.token} : {})}, body:JSON.stringify({action:'library.article', payload})});
 const ok = await call({query:'13 penal'});
 assert.equal(ok.status, 200);
 const body = await ok.json();
 assert.equal(body.status, 'found');
 assert.equal(body.next.articleId, '14');
 const nav = await (await call({lawId:'MX-FED-CPF', articleId:body.next.articleId})).json();
 assert.equal(nav.article.articleId, '14');
 assert.equal((await call({query:'13 penal'}, false)).status, 401);
 for (const bad of [{query:'13 penal', lawId:'MX-FED-CPF'}, {query:7}, {lawId:'MX-FED-CPF'}, {extra:1}, {}]) assert.equal((await call(bad)).status, 400, JSON.stringify(bad));
});
