// Rejon.AI radar de herramientas: solo metadatos PUBLICOS de repos GitHub; no descarga ni instalación.
// Reutiliza el patrón de propuestas, no el workflow en ejecución de Córdelius.
import {createHash} from 'node:crypto';
const TIME=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const SLUG=/^[A-Za-z0-9_.-]{1,100}$/;
const KEYS=['fullName','url','description','language','stars','pushedAt','observedAt','archived','license'];
const TOPICS=Object.freeze([
 {id:'privacidad',terms:['privacy','anonymization','redaction','pseudonymization','encryption','privacidad']},
 {id:'documentos',terms:['pdf','docx','ocr','document','office','documento']},
 {id:'juridico',terms:['legal','law','regulation','legislation','juridico','derecho']},
 {id:'automatizacion',terms:['workflow','automation','agent','agents','orchestration','automatizacion']},
 {id:'busqueda',terms:['search','retrieval','rag','index','busqueda']},
 {id:'evaluacion',terms:['evaluation','benchmark','testing','evals','quality']},
 {id:'interfaz',terms:['ui','accessibility','design','frontend','react']}
]);
export const PUBLIC_TOOL_RADAR_TOPICS=Object.freeze(TOPICS.map(({id})=>id));
const fail=code=>{const e=Error('Radar de herramientas: observación inválida.');e.code=code;throw e;};
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const hash=s=>createHash('sha256').update(s).digest('hex');
function stamp(value,now){
 if(typeof value!=='string'||!TIME.test(value)||!Number.isFinite(Date.parse(value))||
 new Date(value).toISOString().replace('.000Z','Z')!==value.replace('.000Z','Z')||
 Date.parse(value)>now+300_000)fail('INVALID_PUBLIC_TIME');
 return value;
}
function title(x,max){
 if(typeof x!=='string'||x.length>max||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(x))fail('INVALID_PUBLIC_TEXT');
 return x.normalize('NFC').trim();
}
function norm(s){return s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
function topicsFor(x){
 const text=' '+norm(x.fullName+' '+x.description)+' ';
 return TOPICS.filter(t=>t.terms.some(term=>text.includes(' '+norm(term)+' '))).map(t=>t.id);
}
export function normalizePublicToolRepository(v,{now=Date.now()}={}){
 if(!Number.isFinite(now))fail('INVALID_CLOCK');
 if(!plain(v)||Object.keys(v).length!==KEYS.length||KEYS.some(k=>!Object.hasOwn(v,k)))fail('INVALID_PUBLIC_TOOL_ENVELOPE');
 if(typeof v.fullName!=='string')fail('INVALID_PUBLIC_REPOSITORY');
 const parts=v.fullName.split('/');
 if(parts.length!==2||!parts.every(p=>SLUG.test(p))||parts.some(p=>p==='.'||p==='..'))fail('INVALID_PUBLIC_REPOSITORY');
 let u;try{u=new URL(v.url);}catch{fail('INVALID_PUBLIC_TOOL_URL');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||
 u.hostname.toLowerCase()!=='github.com'||u.pathname!=='/'+v.fullName)fail('INVALID_PUBLIC_TOOL_URL');
 const description=title(v.description,250),language=v.language===null?null:title(v.language,60);
 if(!Number.isSafeInteger(v.stars)||v.stars<0||v.stars>1_000_000_000||typeof v.archived!=='boolean')fail('INVALID_PUBLIC_TOOL_METADATA');
 const license=v.license===null?null:title(v.license,50);
 if(license!==null&&!/^[A-Za-z0-9.\-+]{1,50}$/.test(license))fail('INVALID_PUBLIC_LICENSE');
 const pushedAt=stamp(v.pushedAt,now),observedAt=stamp(v.observedAt,now),repoId=hash(v.fullName.toLowerCase());
 return {repoId,fullName:v.fullName,url:u.href,description,language,stars:v.stars,pushedAt,observedAt,archived:v.archived,license,
  topics:topicsFor({fullName:v.fullName,description}),licenseStatus:'not-reviewed',securityStatus:'not-reviewed',
  suitability:'unknown',scope:'public-only',action:'none'};
}
export function buildPublicToolRadar({repositories=[],previous=[],state='ok-results',now=Date.now()}={}){
 if(!Number.isFinite(now)||!Array.isArray(repositories)||repositories.length>100||
 !Array.isArray(previous)||previous.length>500)fail('TOOL_RADAR_LIMIT');
 if(!['ok-results','ok-empty','failed','unknown'].includes(state))fail('TOOL_RADAR_STATE');
 const curr=repositories.map(r=>normalizePublicToolRepository(r,{now}));
 const prev=previous.map(r=>normalizePublicToolRepository(r,{now}));
 const older=new Map(prev.map(r=>[r.repoId,r])),unique=new Set(),proposals=[],duplicates=[];
 for(const r of curr){
  if(unique.has(r.repoId)){duplicates.push(r.repoId);continue;}
  unique.add(r.repoId);
  const p=older.get(r.repoId),status=!p?'new-public-repo':(p.pushedAt!==r.pushedAt?'new-public-push':'already-observed');
  if(status!=='already-observed')proposals.push({...r,status,requiresManualSecurityAndLicenseReview:true});
 }
 const warnings=[];
 if(state==='failed')warnings.push('Fallo de búsqueda: nunca interpretarlo como ausencia de novedades.');
 if(state==='ok-empty'&&repositories.length)warnings.push('Fuente inconsistente: declaró vacío y entregó resultados.');
 return {version:'public-tool-radar-v1',scope:'public-only',mode:'report-only',action:'none',sourceHealth:state,
  counts:{observed:curr.length,proposals:proposals.length,duplicates:duplicates.length},proposals,duplicates,
  reviewStages:['licencia','seguridad','procedencia','compatibilidad','valor','aprobacion-humana'],warnings};
}
