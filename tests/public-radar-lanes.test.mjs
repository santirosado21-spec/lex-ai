import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PUBLIC_RADAR_LANES,buildPublicRadarLanes} from '../server/public-radar-lanes.mjs';

const now=Date.parse('2026-12-03T18:00:00Z');
const sample=(more={})=>({source:'dof',sourceUrl:'https://dof.gob.mx/publicaciones/222',
 title:'Acuerdo ficticio de comercio exterior y aduanas',publishedDate:'2026-12-02',
 observedAt:'2026-12-03T17:00:00Z',revision:'v1',digest:'a'.repeat(64),...more});
const run=more=>buildPublicRadarLanes({...more,now});

test('12 carriles, títulos solo como descubrimiento, sin ejecución jurídica',()=>{
 assert.equal(PUBLIC_RADAR_LANES.length,12);
 const r=run({observations:[sample()]});
 assert.deepEqual(r.counts,{observed:1,reviewCandidates:1,repeated:0,firstObservations:1,newRevisions:0});
 assert.equal(r.mode,'report-only');assert.equal(r.action,'none');
 assert.equal(r.candidates[0].verification,'unverified');
 assert.equal(r.candidates[0].requiresHumanReview,true);
 assert.equal(r.lanes.find(l=>l.id==='comercio-exterior').count,1);
 assert.equal(r.lanes.find(l=>l.id==='diario-oficial').count,1);
 assert.equal(r.lanes.find(l=>l.id==='criterios-judiciales').count,0);
});
test('palabras completas y acentos: trabajar no es trabajo',()=>{
 const one=run({observations:[sample({title:'Acuerdo ficticio para trabajar con noticias oficiales'})]});
 assert.equal(one.lanes.find(l=>l.id==='laboral').count,0);
 const two=run({observations:[sample({title:'Acuerdo ficticio de protección del trabajo laboral'})]});
 assert.equal(two.lanes.find(l=>l.id==='laboral').count,1);
});
test('revision observada no significa reforma legal acreditada',()=>{
 const changed=sample({revision:'v2',digest:'b'.repeat(64),observedAt:'2026-12-03T17:10:00Z'});
 const r=run({previous:[sample()],observations:[changed]});
 assert.equal(r.counts.newRevisions,1);
 assert.equal(r.candidates[0].transition,'new-revision-observed');
 assert.match(r.candidates[0].previousEventId,/^[a-f0-9]{64}$/);
 assert.equal(r.candidates[0].legalAccuracy,'not-evaluated');
});
test('mismo digest y revision = repetición aunque el título cambie',()=>{
 const r=run({previous:[sample()],observations:[sample({title:'Título ficticio ampliado de una publicación pública'})]});
 assert.equal(r.counts.repeated,1);assert.equal(r.candidates.length,0);
});
test('duplicado interno se deduplica, dos fuentes quedan separadas',()=>{
 const r=run({observations:[sample(),sample(),sample({source:'sjf',sourceUrl:'https://sjf2.scjn.gob.mx/tesis/777',title:'Tesis de prueba sobre amparo constitucional'})]});
 assert.equal(r.candidates.length,2);assert.equal(r.repeats.length,1);
 assert.equal(r.lanes.find(l=>l.id==='criterios-judiciales').count,1);
 assert.equal(r.lanes.find(l=>l.id==='constitucional').count,1);
});
test('fallo, vacío, silencio y antigüedad de fuente no se confunden',()=>{
 const r=run({signals:[
 {source:'dof',state:'failed',observedAt:'2026-12-02T10:00:00Z'},
 {source:'sjf',state:'ok-empty',observedAt:'2026-12-03T17:30:00Z'}]});
 assert.equal(r.sourceHealth.dof.state,'failed');
 assert.equal(r.sourceHealth.dof.freshness,'stale');
 assert.equal(r.sourceHealth.sjf.state,'ok-empty');
 assert.equal(r.sourceHealth.sjf.freshness,'reported');
 assert.equal(run({}).sourceHealth.dof.state,'unknown');
});
test('sin asuntos, campos extra ni lotes ilimitados',()=>{
 for(const x of [{...sample(),matterId:'privado'},{...sample(),source:'interno'}, {...sample(),title:'Ley\nprivada'}])
  assert.throws(()=>run({observations:[x]}));
 assert.throws(()=>run({observations:Array(201).fill(sample())}),{code:'RADAR_LANES_LIMIT'});
 assert.throws(()=>run({previous:Array(501).fill(sample())}),{code:'RADAR_LANES_LIMIT'});
 assert.throws(()=>run({signals:Array(21).fill({source:'dof',state:'failed',observedAt:sample().observedAt})}),{code:'RADAR_LANES_LIMIT'});
});
test('el motor no hace llamadas de red, archivos, modelos ni comandos',()=>{
 const content=readFileSync(new URL('../server/public-radar-lanes.mjs',import.meta.url),'utf8');
 assert(!/\b(?:fetch|spawn|execFile|execSync|eval|Function)\s*\(/.test(content));
 assert(!/from\s*['"](?:node:fs|node:https|node:http|node:child_process|axios)/.test(content));
});
