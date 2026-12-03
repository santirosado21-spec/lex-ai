// Rejon.AI radar multipista V1. Pure read-only projections over validated PUBLIC observations.
// Does not fetch, schedule, interpret legal validity, consult matters or execute proposals.
import {createHash} from 'node:crypto';
import {normalizePublicRadarObservation, normalizePublicRadarSignal} from './public-radar-observations.mjs';

const SOURCE_LANES = Object.freeze([
 {id:'diario-oficial',name:'Diario Oficial',source:'dof'},
 {id:'criterios-judiciales',name:'Criterios judiciales',source:'sjf'}
]);
const TOPIC_LANES = Object.freeze([
 {id:'comercio-exterior',name:'Comercio exterior',terms:['aduana','aduanal','arancel','importacion','exportacion','pedimento','comercio exterior','tratado de libre comercio','reglas generales de comercio exterior','nico']},
 {id:'fiscal',name:'Fiscal',terms:['impuesto','fiscal','tributario','contribucion','iva','isr','sat']},
 {id:'laboral',name:'Laboral',terms:['trabajo','trabajador','laboral','salario','seguridad social','imss']},
 {id:'ambiental',name:'Ambiental',terms:['medio ambiente','ambiental','ecologico','residuo','emision','impacto ambiental']},
 {id:'civil-mercantil',name:'Civil y mercantil',terms:['civil','mercantil','contrato','arrendamiento','obligaciones','sociedad mercantil']},
 {id:'administrativo',name:'Administrativo',terms:['administrativo','administracion publica','licitacion','contratacion publica','responsabilidad patrimonial']},
 {id:'constitucional',name:'Constitucional',terms:['constitucional','constitucion','derechos humanos','amparo']},
 {id:'procesal',name:'Procesal',terms:['procesal','procedimiento','juicio','recurso','emplazamiento','notificacion judicial']},
 {id:'penal',name:'Penal',terms:['penal','delito','criminal','imputado','sancion penal']},
 {id:'electoral',name:'Electoral',terms:['electoral','eleccion','votacion','partido politico','tribunal electoral']}
]);
export const PUBLIC_RADAR_LANES = Object.freeze([...SOURCE_LANES,...TOPIC_LANES].map(({id,name})=>Object.freeze({id,name})));
const fail=code=>{const e=Error('Radar público: lote no autorizado.');e.code=code;throw e;};
const sha256=s=>createHash('sha256').update(s,'utf8').digest('hex');
const simple=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const containsPhrase=(title,term)=>(' '+title+' ').includes(' '+simple(term)+' ');
const documentKey=e=>sha256(e.source+'\u001f'+e.sourceUrl);
const order=(a,b)=>a.observedAt.localeCompare(b.observedAt)||a.eventId.localeCompare(b.eventId);

/** A changed observation is NOT evidence that law changed. */
export function buildPublicRadarLanes({observations=[],previous=[],signals=[],now=Date.now()}={}) {
 if(!Number.isFinite(now)||!Array.isArray(observations)||observations.length>200||
 !Array.isArray(previous)||previous.length>500||!Array.isArray(signals)||signals.length>20)fail('RADAR_LANES_LIMIT');
 const current=observations.map(o=>normalizePublicRadarObservation(o,{now}));
 const history=previous.map(o=>normalizePublicRadarObservation(o,{now}));
 const healthSignals=signals.map(s=>normalizePublicRadarSignal(s,{now}));
 const byDoc=new Map(),seen=new Set();
 for(const prior of [...history].sort(order)){byDoc.set(documentKey(prior),prior);seen.add(prior.eventId);}
 const byLane=new Map(PUBLIC_RADAR_LANES.map(l=>[l.id,[]]));
 const candidates=[],repeats=[],transitions=[];
 for(const item of [...current].sort(order)){
  const key=documentKey(item),prev=byDoc.get(key);
  if(seen.has(item.eventId)){repeats.push(item.eventId);continue;}
  const transition=prev?'new-revision-observed':'first-observation';
  const topics=simple(item.title);
  const matches=[...SOURCE_LANES.filter(l=>l.source===item.source).map(l=>({id:l.id,reason:'official-host-metadata-only'})),
   ...TOPIC_LANES.filter(l=>l.terms.some(t=>containsPhrase(topics,t))).map(l=>({id:l.id,reason:'unverified-title-keyword'}))];
  for(const lane of matches)byLane.get(lane.id).push(item.eventId);
  const record={eventId:item.eventId,documentKey:key,source:item.source,title:item.title,sourceUrl:item.sourceUrl,
   publishedDate:item.publishedDate,observedAt:item.observedAt,revision:item.revision,transition,
   previousEventId:prev?.eventId??null,laneMatches:matches,
   verification:'unverified',legalAccuracy:'not-evaluated',requiresHumanReview:true,action:'none'};
  candidates.push(record);
  transitions.push({eventId:item.eventId,previousEventId:record.previousEventId,kind:transition});
  byDoc.set(key,item);seen.add(item.eventId);
 }
 const sourceHealth={};
 for(const src of ['dof','sjf']){
  const status=healthSignals.filter(s=>s.source===src).sort((a,b)=>a.observedAt.localeCompare(b.observedAt)).at(-1);
  sourceHealth[src]=!status?{state:'unknown',observedAt:null,freshness:'unknown'}:{state:status.state,observedAt:status.observedAt,
   freshness:now-Date.parse(status.observedAt)>26*3600_000?'stale':'reported'};
 }
 const lanes=PUBLIC_RADAR_LANES.map(l=>({...l,eventIds:byLane.get(l.id),count:byLane.get(l.id).length,meaning:'discovery-only'}));
 return {version:'public-radar-lanes-v1',scope:'public-only',mode:'report-only',action:'none',
  counts:{observed:current.length,reviewCandidates:candidates.length,repeated:repeats.length,
   firstObservations:transitions.filter(t=>t.kind==='first-observation').length,
   newRevisions:transitions.filter(t=>t.kind==='new-revision-observed').length},
  sourceHealth,lanes,candidates,repeats,transitions,
  warnings:['Los títulos y dominios NO acreditan vigencia, autenticidad ni relevancia jurídica.',
   'Los candidatos no crean tareas, avisos, plazos ni acciones de un expediente.']};
}
