import {BookOpen, CalendarDays, Check, ClipboardCheck, Search, ShieldAlert, X} from 'lucide-react';
import {useEffect, useId, useMemo, useState} from 'react';
import {api, type Matter} from './api';

type SourceStatus = 'verified'|'changed'|'missing'|'fraction_unverified'|'superseded'|'edition_date_mismatch';
interface InboxSource {lawId:string; articleId:string; fraction:string|null; versionId:string; versionDate:string; title:string|null; status:SourceStatus; latestVersionDate?:string|null}
interface InboxItem {kind:'agent'|'reminder'; id:string; action?:string; title:string; status:string; expiresAt:string|null; dueAt?:string|null; legalClaim:boolean; expired:boolean; sources:InboxSource[]; canApprove:boolean; blockers:string[]; fingerprint:string}
interface Inbox {items:InboxItem[]; truncated:number; counts:{total:number; shown:number; ready:number; blocked:number}}

const statusLabel:Record<SourceStatus,string>={verified:'Verificada en la biblioteca local',changed:'El texto cambió',missing:'No encontrada en la biblioteca local',fraction_unverified:'Fracción no localizada',superseded:'Hay una versión posterior',edition_date_mismatch:'Fecha de edición inconsistente'};
const kindLabel={agent:'Propuesta del agente',reminder:'Recordatorio propuesto'};
const actionLabel:Record<string,string>={'reminder.create':'Crear recordatorio','document.import':'Importar documento','matter.create':'Crear asunto','answer.export':'Exportar respuesta','planner.propose':'Proponer seguimientos'};
type InboxFilter = 'all'|'ready'|'blocked';
const normalizeSearch=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-MX').trim();
const when=(value?:string|null)=>value?new Intl.DateTimeFormat('es-MX',{dateStyle:'medium'}).format(new Date(value.length===10?`${value}T12:00:00`:value)):null;

export default function ApprovalInboxView({matter}:{matter:Matter}) {
  const titleId=useId();
  const [inbox,setInbox]=useState<Inbox|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [filter,setFilter]=useState<InboxFilter>('all');
  const [query,setQuery]=useState('');
  const visibleItems=useMemo(()=>{
    const needle=normalizeSearch(query);
    return (inbox?.items??[]).filter(item=>{
      if(filter==='ready'&&!item.canApprove)return false;
      if(filter==='blocked'&&item.canApprove)return false;
      if(!needle)return true;
      const fields=[item.title,kindLabel[item.kind],item.action??'',...item.sources.flatMap(source=>[source.title??'',source.lawId,source.articleId,source.fraction??''])];
      return normalizeSearch(fields.join(' ')).includes(needle);
    });
  },[inbox,filter,query]);

  const reload=async()=>setInbox(await api<Inbox>('approval.inbox',{matterId:matter.id}));
  useEffect(()=>{
    let current=true;
    setLoading(true);setError('');setInbox(null);setFilter('all');setQuery('');
    void api<Inbox>('approval.inbox',{matterId:matter.id}).then(next=>{if(current)setInbox(next);})
      .catch(reason=>{if(current)setError(reason instanceof Error?reason.message:'No se pudo cargar la bandeja.');})
      .finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[matter.id]);

  async function decide(item:InboxItem,action:'approve'|'reject') {
    setBusy(`${action}-${item.id}`);setError('');
    // La huella es la de la vista que tienes enfrente; si el pendiente cambió, el servidor la rechaza.
    try {await api('approval.decide',{matterId:matter.id,kind:item.kind,itemId:item.id,action,fingerprint:item.fingerprint});}
    catch(reason) {setError(reason instanceof Error?reason.message:'No se pudo registrar la decisión.');}
    finally {try {await reload();} catch(reason) {setError(current=>current||(reason instanceof Error?`No se pudo actualizar la bandeja: ${reason.message}`:'No se pudo actualizar la bandeja.'));} setBusy('');}
  }

  return <section className="page pending-page approval-inbox-page" aria-labelledby={titleId}>
    <div className="page-heading pending-heading"><div><p className="eyebrow">Expediente activo</p><h1 id={titleId}>Por aprobar</h1>
      <p>Lo que el agente propone y los recordatorios sugeridos en {matter.title}, con sus fuentes comprobadas en este equipo.</p></div>
      {inbox?<span className="approval-inbox-counts" aria-label="Resumen">{inbox.counts.ready} listos · {inbox.counts.blocked} bloqueados</span>:null}</div>
    {loading?<p className="pending-loading" role="status">Cargando bandeja…</p>:null}
    {error?<div className="pending-error" role="alert"><span>{error}</span><button className="text-button" type="button" onClick={()=>setError('')}>Cerrar</button></div>:null}
    {inbox&&inbox.truncated>0?<p className="pending-legal-note" role="status">Se muestran {inbox.counts.shown} de {inbox.counts.total}. Decide los primeros para ver los demás.</p>:null}
    {inbox&&!inbox.items.length&&!loading?<p className="pending-all-clear">No hay nada por aprobar en este asunto.</p>:null}
    {inbox&&inbox.items.length?<div className="approval-inbox-filters" role="search" aria-label="Filtrar la bandeja de este asunto">
      <label className="approval-inbox-search"><Search size={16} aria-hidden="true"/><input type="search" value={query} onChange={event=>setQuery(event.target.value)} aria-label="Buscar pendientes por título o fuente" placeholder="Buscar por título o fuente"/></label>
      <label className="approval-inbox-status-filter">Estado <select aria-label="Filtrar pendientes por estado" value={filter} onChange={event=>setFilter(event.target.value as InboxFilter)}><option value="all">Todos</option><option value="ready">Listos para aprobar</option><option value="blocked">Bloqueados</option></select></label>
      <span role="status" aria-live="polite">{visibleItems.length} de {inbox.items.length} cargados</span>
    </div>:null}
    {inbox&&inbox.items.length&&!visibleItems.length?<p className="pending-empty" role="status">No hay resultados entre los pendientes cargados. Cambia los filtros para ver otros.</p>:null}
    {visibleItems.length?<div className="pending-list">{visibleItems.map(item=><article className="pending-card" key={`${item.kind}-${item.id}`}>
      <div className="pending-card-main">
        <div className="pending-card-labels"><span>{kindLabel[item.kind]}{item.action?` · ${actionLabel[item.action]??item.action}`:''}</span>{item.dueAt?<span><CalendarDays size={13}/>{when(item.dueAt)}</span>:null}{item.expiresAt?<span>Vence {when(item.expiresAt)}</span>:null}</div>
        <h3>{item.title}</h3>
        {item.sources.length?<ul className="approval-sources" aria-label="Fuentes">{item.sources.map(source=><li key={`${source.lawId}-${source.versionId}-${source.articleId}-${source.fraction??''}`}>
          <BookOpen size={13} aria-hidden="true"/> <strong>{source.title??source.lawId}</strong>, art. {source.articleId}{source.fraction?`, fr. ${source.fraction}`:''} · versión del {when(source.versionDate)} · <span data-status={source.status}>{statusLabel[source.status]}</span>
        </li>)}</ul>:item.legalClaim?null:<p>Sin fundamento jurídico declarado.</p>}
        {item.blockers.length?<ul className="approval-blockers" id={`blockers-${item.kind}-${item.id}`} aria-label="Motivos de bloqueo">{item.blockers.map(blocker=><li key={blocker}><ShieldAlert size={13} aria-hidden="true"/> {blocker}</li>)}</ul>:null}
      </div>
      <div className="pending-card-actions">
        <button className="secondary" type="button" disabled={Boolean(busy)||!item.canApprove} aria-label={`Aprobar: ${item.title}`} aria-describedby={item.canApprove?undefined:`blockers-${item.kind}-${item.id}`} title={item.canApprove?undefined:'Resuelve los motivos de bloqueo antes de aprobar'} onClick={()=>void decide(item,'approve')}><Check size={15}/>{busy===`approve-${item.id}`?'Aprobando…':'Aprobar'}</button>
        <button className="text-button" type="button" aria-label={`Rechazar: ${item.title}`} disabled={Boolean(busy)||item.expired} onClick={()=>void decide(item,'reject')}><X size={15}/>{busy===`reject-${item.id}`?'Rechazando…':'Rechazar'}</button>
      </div>
    </article>)}</div>:null}
    <p className="pending-legal-note"><ClipboardCheck size={13} aria-hidden="true"/> Una fuente «verificada» sólo confirma que el texto citado coincide con la edición cargada en este equipo; no confirma su vigencia ni sustituye tu revisión.</p>
  </section>;
}
