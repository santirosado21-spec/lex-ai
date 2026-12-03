import {BookOpen, Radar, RefreshCw} from 'lucide-react';
import {useEffect, useId, useState} from 'react';
import {api} from './api';

type RadarStatus = 'text_changed'|'article_missing'|'library_older'|'integrity'|'new_edition_same_text'|'current';
interface RadarUse {matterId:string; matterTitle:string; proposalId:string; proposalStatus:string; title:string}
interface RadarAlert {lawId:string; articleId:string; citedVersionId:string; passageSha256:string; citedVersionDate:string; status:RadarStatus; current:{versionId:string; versionDate:string|null; title:string|null}|null; fractions:string[]; uses:RadarUse[]}
interface SourceRadar {watchedProposals:number; citedPassages:number; counts:Record<RadarStatus,number>; alerts:RadarAlert[]; truncated:number; note:string}

const statusText:Record<Exclude<RadarStatus,'current'>,{label:string; help:string}>={
  text_changed:{label:'El artículo cambió',help:'La biblioteca local trae otra edición y el texto del artículo ya no es el que se citó.'},
  article_missing:{label:'Artículo no localizado',help:'La edición cargada ya no contiene este artículo (derogado, renumerado o ley no cargada).'},
  library_older:{label:'Edición cargada más antigua',help:'La biblioteca local tiene una edición anterior a la citada; actualízala antes de confiar en la cita.'},
  integrity:{label:'Texto distinto en la misma edición',help:'El texto no coincide con lo citado aunque la edición sea la misma; revisa la biblioteca local.'},
  new_edition_same_text:{label:'Edición nueva, mismo texto',help:'Hay una edición más reciente, pero el artículo citado no cambió.'},
};
const proposalStatus:Record<string,string>={pending:'pendiente',approved:'aprobada'};
const when=(value?:string|null)=>{if(!value)return 'sin fecha';const date=new Date(`${value}T12:00:00`);return Number.isNaN(date.getTime())?'fecha no válida':new Intl.DateTimeFormat('es-MX',{dateStyle:'medium'}).format(date);};

export default function SourceRadarView() {
  const titleId=useId();
  const [radar,setRadar]=useState<SourceRadar|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');

  async function load() {
    setLoading(true);setError('');
    try {setRadar(await api<SourceRadar>('radar.sources',{}));}
    catch(reason) {setError(reason instanceof Error?reason.message:'No se pudo revisar el radar.');}
    finally {setLoading(false);}
  }
  useEffect(()=>{void load();},[]);

  const urgent=radar?radar.counts.text_changed+radar.counts.article_missing+radar.counts.library_older+radar.counts.integrity:0;
  return <section className="page pending-page source-radar-page" aria-labelledby={titleId}>
    <div className="page-heading pending-heading"><div><p className="eyebrow">Todo el despacho</p><h1 id={titleId}>Radar de reformas</h1>
      <p>Las leyes que el agente citó en tus asuntos, comparadas con la edición que hoy tiene la biblioteca de este equipo.</p></div>
      <div className="source-radar-actions">
        {radar?<span className="approval-inbox-counts" role="status">{urgent} por revisar · {radar.counts.new_edition_same_text} sin cambio de texto · {radar.counts.current} coinciden con la edición cargada</span>:null}
        <button className="secondary" type="button" disabled={loading} onClick={()=>void load()}><RefreshCw size={15} aria-hidden="true"/>{loading?'Revisando…':'Revisar de nuevo'}</button>
      </div></div>
    {loading&&!radar?<p className="pending-loading" role="status">Revisando citas…</p>:null}
    {error?<div className="pending-error" role="alert"><span>{error}</span><button className="text-button" type="button" onClick={()=>setError('')}>Cerrar</button></div>:null}
    {radar&&!radar.alerts.length&&!loading?<p className="pending-all-clear"><Radar size={15} aria-hidden="true"/> {radar.citedPassages===1?'La cita vigilada coincide con la edición cargada.':radar.citedPassages?`Las ${radar.citedPassages} citas vigiladas coinciden con la edición cargada.`:'Todavía no hay citas del agente que vigilar.'}</p>:null}
    {radar&&radar.truncated>0?<p className="pending-legal-note" role="status">Se muestran las {radar.alerts.length} alertas más graves; faltan {radar.truncated}.</p>:null}
    {radar?.alerts.length?<div className="pending-list">{radar.alerts.map(alert=>{const text=statusText[alert.status as Exclude<RadarStatus,'current'>];
      return <article className="pending-card source-radar-card" data-status={alert.status} key={`${alert.lawId}-${alert.citedVersionId}-${alert.articleId}-${alert.passageSha256}`}>
      <div className="pending-card-main">
        <div className="pending-card-labels"><span data-status={alert.status}>{text.label}</span><span>{alert.uses.length===1?'1 propuesta':`${alert.uses.length} propuestas`}</span></div>
        <h3><BookOpen size={14} aria-hidden="true"/> {alert.current?.title??alert.lawId}, art. {alert.articleId}{alert.fractions.length?`, fr. ${alert.fractions.join(', ')}`:''}</h3>
        <p>{text.help}</p>
        <p className="source-radar-editions">Citada: edición del {when(alert.citedVersionDate)}{alert.current?` · Cargada hoy: edición del ${when(alert.current.versionDate)}`:''}</p>
        <ul className="approval-sources" aria-label="Dónde se usa">{alert.uses.map(use=><li key={use.proposalId}><strong>{use.matterTitle}</strong> · {use.title} · propuesta {proposalStatus[use.proposalStatus]??use.proposalStatus}</li>)}</ul>
      </div>
    </article>;})}</div>:null}
    <p className="pending-legal-note"><Radar size={13} aria-hidden="true"/> {radar?.note??'Compara con la edición cargada en este equipo. No afirma vigencia: confirma con la fuente oficial.'}</p>
  </section>;
}
