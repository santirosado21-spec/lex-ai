import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizePublicToolRepository,buildPublicToolRadar,PUBLIC_TOOL_RADAR_TOPICS} from '../server/public-tool-radar.mjs';
const now=Date.parse('2026-12-03T18:00:00Z');
const repo=(over={})=>({fullName:'ficticio/rejon-test',url:'https://github.com/ficticio/rejon-test',
 description:'A public legal OCR evaluation framework',language:'TypeScript',stars:44,
 pushedAt:'2026-12-02T10:00:00Z',observedAt:'2026-12-03T17:00:00Z',
 archived:false,license:'MIT',...over});
const run=p=>buildPublicToolRadar({...p,now});

test('7 temas: propuestas sin instalación ni recomendación automática',()=>{
 assert.equal(PUBLIC_TOOL_RADAR_TOPICS.length,7);
 const p=run({repositories:[repo()]});
 assert.equal(p.action,'none');
 assert.equal(p.counts.proposals,1);
 assert.equal(p.proposals[0].status,'new-public-repo');
 assert.equal(p.proposals[0].securityStatus,'not-reviewed');
 assert.equal(p.proposals[0].licenseStatus,'not-reviewed');
 assert(p.proposals[0].topics.includes('juridico'));
 assert(p.proposals[0].topics.includes('documentos'));
 assert(p.proposals[0].topics.includes('evaluacion'));
});
test('nuevo push sí cambia el candidato, las estrellas no',()=>{
 const r=repo();
 assert.equal(run({previous:[r],repositories:[repo({stars:100})]}).counts.proposals,0);
 const p=run({previous:[r],repositories:[repo({pushedAt:'2026-12-03T12:00:00Z'})]});
 assert.equal(p.proposals[0].status,'new-public-push');
});
test('repos duplicados no generan dos propuestas',()=>{
 const p=run({repositories:[repo(),repo()]});
 assert.equal(p.proposals.length,1);
 assert.equal(p.duplicates.length,1);
});
test('URL GitHub exacta, nunca URL arbitraria ni parámetros',()=>{
 for(const url of [
  'https://github.com.evil.test/ficticio/rejon-test','http://github.com/ficticio/rejon-test',
  'https://github.com/ficticio/rejon-test?key=abc','https://github.com/ficticio/rejon-test#fragment',
  'https://user:pass@github.com/ficticio/rejon-test','https://github.com/ficticio/otro',
  'https://github.com/ficticio/rejon-test/'])
  assert.throws(()=>normalizePublicToolRepository(repo({url}),{now}),undefined,url);
});
test('campos privados y metadatos inválidos se rechazan',()=>{
 for(const r of [repo({client:'Empresa'}),repo({stars:-1}),repo({fullName:'../secreto'}),
  repo({license:'PRIVATE KEY'}),repo({pushedAt:'ayer'}),repo({description:'Texto\u202e oculto'})])
  assert.throws(()=>normalizePublicToolRepository(r,{now}));
});
test('falla de buscador no equivale a sin resultados y lotes tienen límite',()=>{
 assert.equal(run({repositories:[],state:'failed'}).warnings.length,1);
 assert.equal(run({repositories:[],state:'ok-empty'}).warnings.length,0);
 assert.throws(()=>run({repositories:Array(101).fill(repo())}),{code:'TOOL_RADAR_LIMIT'});
 assert.throws(()=>run({state:'ok-secret'}),{code:'TOOL_RADAR_STATE'});
});
test('el módulo no ejecuta, instala, lee disco ni hace red',()=>{
 const c=readFileSync(new URL('../server/public-tool-radar.mjs',import.meta.url),'utf8');
 assert(!/\b(?:fetch|spawn|execFile|execSync|eval|Function)\s*\(/.test(c));
 assert(!/from\s*['"](?:node:fs|node:https|node:http|node:child_process|axios)/.test(c));
});
