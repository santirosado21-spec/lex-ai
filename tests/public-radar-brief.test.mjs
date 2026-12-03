import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildPublicLegalBrief} from '../server/public-radar-brief.mjs';

const now=Date.parse('2026-12-03T18:00:00Z');
const obs=(more={})=>({source:'dof',sourceUrl:'https://dof.gob.mx/publicaciones/1234',
 title:'Acuerdo ficticio de comercio exterior',publishedDate:'2026-12-03',
 observedAt:'2026-12-03T17:00:00Z',revision:'v1',digest:'a'.repeat(64),...more});
const run=p=>buildPublicLegalBrief({...p,now});
test('Hoy jurídico solo sugiere leer fuentes sin tareas ni afirmación de vigencia',()=>{
 const r=run({observations:[obs()],selectedLaneIds:['comercio-exterior']});
 assert.equal(r.displayState,'needs-manual-review');
 assert.equal(r.highlights[0].action,'none');
 assert.equal(r.highlights[0].legalStatus,'unverified');
 assert.equal(r.highlights[0].nextStep,'read-official-source');
 assert.equal(r.mode,'report-only');
});
test('selección de materias filtra sin inventar resultados',()=>{
 const r=run({observations:[obs()],selectedLaneIds:['ambiental']});
 assert.equal(r.counts.selectedCandidates,0);
 assert.equal(r.highlights.length,0);
 assert.equal(r.displayState,'source-coverage-unknown');
});
test('sin observaciones pero dos señales ok-empty se muestra cero candidatos, no certeza jurídica',()=>{
 const signals=['dof','sjf'].map(source=>({source,state:'ok-empty',observedAt:'2026-12-03T17:00:00Z'}));
 const r=run({signals});
 assert.equal(r.displayState,'no-new-candidates-reported');
 assert.equal(r.counts.sourceFailures,0);
});
test('fallo de fuente nunca se presenta como sin novedades',()=>{
 const r=run({signals:[{source:'dof',state:'failed',observedAt:'2026-12-03T17:00:00Z'}]});
 assert.equal(r.displayState,'source-coverage-unknown');
 assert.equal(r.counts.sourceFailures,1);
 assert.match(r.warnings.join(' '),/falló/);
});
test('version observada se prioriza sobre una primera observación',()=>{
 const prior=obs();
 const newer=obs({revision:'v2',digest:'b'.repeat(64),observedAt:'2026-12-03T17:05:00Z'});
 const another=obs({sourceUrl:'https://dof.gob.mx/publicaciones/5678',observedAt:'2026-12-03T17:08:00Z'});
 const r=run({previous:[prior],observations:[another,newer]});
 assert.equal(r.highlights[0].transition,'new-revision-observed');
});
test('etiquetas arbitrarias/privadas y duplicados son rechazados',()=>{
 for(const selectedLaneIds of [['asunto-mi-cliente'],['fiscal','fiscal'],Array(13).fill('fiscal'), 'fiscal'])
  assert.throws(()=>run({selectedLaneIds}),{code:'INVALID_LANE_SELECTION'});
});
test('el digest no contiene red, ejecución ni acceso a ficheros',()=>{
 const c=readFileSync(new URL('../server/public-radar-brief.mjs',import.meta.url),'utf8');
 assert(!/\b(?:fetch|spawn|execFile|execSync|eval|Function)\s*\(/.test(c));
 assert(!/from\s*['"](?:node:fs|node:https|node:http|node:child_process|axios)/.test(c));
});
