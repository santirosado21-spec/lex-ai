// Rejon.AI Hoy jurídico V1: digest local y puro. Nunca crea tareas ni alertas reales.
// Recibe sobres públicos validados por public-radar-observations; jamás lee asuntos.
import {PUBLIC_RADAR_LANES,buildPublicRadarLanes} from './public-radar-lanes.mjs';

const allow=new Set(PUBLIC_RADAR_LANES.map(l=>l.id));
const fail=code=>{const e=Error('Hoy jurídico: selección inválida.');e.code=code;throw e;};

/**
 * selectedLaneIds: catálogo cerrado; no términos libres o nombres de clientes.
 * Un cambio de revisión NO demuestra reforma legal; siempre necesita revisar la fuente.
 */
export function buildPublicLegalBrief({observations=[],previous=[],signals=[],selectedLaneIds=[],now=Date.now()}={}) {
 if(!Array.isArray(selectedLaneIds)||selectedLaneIds.length>12||
 selectedLaneIds.some(id=>typeof id!=='string'||!allow.has(id))||
 new Set(selectedLaneIds).size!==selectedLaneIds.length)fail('INVALID_LANE_SELECTION');
 const radar=buildPublicRadarLanes({observations,previous,signals,now});
 const selected=new Set(selectedLaneIds.length?selectedLaneIds:PUBLIC_RADAR_LANES.map(l=>l.id));
 const relevant=radar.candidates.filter(item=>item.laneMatches.some(m=>selected.has(m.id)));
 const sorted=[...relevant].sort((a,b)=>
  Number(b.transition==='new-revision-observed')-Number(a.transition==='new-revision-observed')||
  b.observedAt.localeCompare(a.observedAt)||a.eventId.localeCompare(b.eventId));
 const sourceStates=Object.values(radar.sourceHealth);
 const failed=sourceStates.filter(s=>s.state==='failed').length;
 const unknown=sourceStates.filter(s=>s.state==='unknown'||s.freshness==='stale').length;
 // Vacío no significa que la autoridad no haya publicado nada: sólo la captura recibida no dio candidatos.
 const displayState=sorted.length?'needs-manual-review':failed||unknown?'source-coverage-unknown':'no-new-candidates-reported';
 const highlights=sorted.slice(0,20).map(x=>({
  eventId:x.eventId,title:x.title,source:x.source,sourceUrl:x.sourceUrl,
  observedAt:x.observedAt,publishedDate:x.publishedDate,transition:x.transition,
  laneIds:x.laneMatches.filter(m=>selected.has(m.id)).map(m=>m.id),
  legalStatus:'unverified',nextStep:'read-official-source',action:'none'
 }));
 return {version:'public-legal-brief-v1',mode:'report-only',scope:'public-only',action:'none',
  selectedLaneIds:[...selected],displayState,sourceHealth:radar.sourceHealth,
  counts:{selectedCandidates:sorted.length,shown:highlights.length,unshown:Math.max(0,sorted.length-highlights.length),
   sourceFailures:failed,sourceUnknownOrStale:unknown},
  highlights,
  warnings:[
   ...radar.warnings,
   ...(failed?['Al menos una fuente falló: no asumir que no hubo publicaciones.']:[]),
   ...(unknown?['Faltan señales recientes de una o más fuentes.']:[])
  ]};
}
