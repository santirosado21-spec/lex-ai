import {ChevronLeft, ChevronRight, Copy, ExternalLink, Gavel, X} from 'lucide-react';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {api} from './api';
import {validateOfficialSourceUrl} from './sourceUrl';

interface Neighbor {sourceId:string; articleId:string}
interface LawArticleResult {status:string; lawId?:string|null; articleId?:string|null; law?:{id:string; title:string; articles:number};
  article?:{id:string; articleId:string; title:string; text:string; url:string; pages:number[]; editionDate:string|null; amendedAt:string|null; retrievedAt:string|null};
  previous?:Neighbor|null; next?:Neighbor|null; note?:string}

const reasons:Record<string,string>={
  need_law:'Falta la ley: escribe, por ejemplo, «13 penal», «lft 47» o «artículo 1 de la Constitución».',
  need_article:'Falta el número de artículo.',
  not_a_reference:'No reconocí un artículo. Prueba con «art. 13 penal» o «1916 civil».',
  local_not_loaded:'Ese código local no está cargado en este equipo. No se sustituye por el federal.',
  ambiguous_law:'Hay varios códigos con ese nombre (federal, nacional y locales). Escribe el nombre completo, por ejemplo «Código Nacional de Procedimientos Civiles y Familiares».',
  ambiguous_article:'Pediste varios artículos, un rango o una letra suelta. Escribe uno a la vez, por ejemplo «art. 14 constitucional» o «art. 17-A cff».',
  law_not_loaded:'Esa ley no está en la biblioteca de este equipo.',
  article_not_found:'Ese artículo no está en la edición cargada de esa ley.',
  unavailable:'La biblioteca federal no está disponible en este equipo.',
  invalid:'Escribe una consulta corta (hasta 200 caracteres).',
};
const day=(value?:string|null)=>{if(!value)return null;const d=new Date(value.length===10?`${value}T12:00:00`:value);return Number.isNaN(d.getTime())?null:new Intl.DateTimeFormat('es-MX',{dateStyle:'medium'}).format(d);};

export default function LawQuickLookup() {
  const [query,setQuery]=useState('');
  const [result,setResult]=useState<LawArticleResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [copied,setCopied]=useState(false);
  const version=useRef(0);
  // Esc cierra el artículo abierto, como la pestañita de Córdelius, aunque el foco no esté dentro.
  useEffect(()=>{if(!result)return;const onKey=(event:KeyboardEvent)=>{if(event.key!=='Escape'||event.defaultPrevented||(event.target instanceof Element&&event.target.closest('[role="dialog"]')))return;close();};document.addEventListener('keydown',onKey);return ()=>document.removeEventListener('keydown',onKey);},[result]);

  async function run(payload:Record<string,string>) {
    const v=++version.current;setBusy(true);setError('');setCopied(false);
    try {const next=await api<LawArticleResult>('library.article',payload);if(v===version.current)setResult(next);}
    catch(reason) {if(v===version.current)setError(reason instanceof Error?reason.message:'No se pudo abrir el artículo.');}
    finally {if(v===version.current)setBusy(false);}
  }
  // Cerrar también descarta la respuesta en vuelo, para que no reabra el artículo.
  function close() {version.current++;setBusy(false);setResult(null);setError('');setCopied(false);}
  function submit(event:FormEvent) {event.preventDefault();if(query.trim())void run({query:query.trim()});}
  function go(neighbor:Neighbor|null|undefined) {if(neighbor&&result?.law)void run({lawId:result.law.id,articleId:neighbor.articleId});}
  async function copy() {
    if(!result?.article||!result.law)return;
    const official=validateOfficialSourceUrl(result.article.url);
    const cite=`${result.law.title}, artículo ${result.article.articleId}${result.article.editionDate?`, edición del ${day(result.article.editionDate)}`:''}${official?`. ${official}`:''}. Vigencia no verificada.`;
    try {await navigator.clipboard.writeText(`${result.article.text}\n\n— ${cite}`);setCopied(true);setError('');} catch {setError('No se pudo copiar al portapapeles.');}
  }
  const found=result?.status==='found'&&result.article&&result.law?result:null;
  const url=found?validateOfficialSourceUrl(found.article!.url):null;

  return <section className="law-quick" aria-labelledby="law-quick-title">
    <div className="section-heading"><h2 id="law-quick-title"><Gavel size={16} aria-hidden="true"/> Ley a la mano</h2><span className="muted small">Un artículo exacto, como lo dirías en clase</span></div>
    <form className="law-quick-form" onSubmit={submit}>
      <input aria-label="Artículo a consultar" type="search" maxLength={200} value={query} onChange={event=>setQuery(event.target.value)} placeholder="art. 13 penal · 1916 civil · 14 constitucional · lft 47"/>
      <button className="primary" disabled={busy||!query.trim()}>{busy?'Abriendo…':'Ir al artículo'}</button>
    </form>
    {error?<div className="banner error" role="alert">{error}</div>:null}
    {result&&!found?<p className="law-quick-miss" role="status">{reasons[result.status]??'No se encontró el artículo.'}</p>:null}
    {found?<article className="law-quick-article" aria-label={`${found.law!.title}, artículo ${found.article!.articleId}`}>
      <header><div><span className="badge">Art. {found.article!.articleId}</span> <strong>{found.law!.title}</strong></div>
        <button className="icon-button" type="button" aria-label="Cerrar artículo" onClick={close}><X size={16}/></button></header>
      <div className="law-quick-text">{found.article!.text}</div>
      <p className="muted small law-quick-provenance">Edición del {day(found.article!.editionDate)??'—'}{found.article!.amendedAt?` · última reforma declarada ${day(found.article!.amendedAt)}`:''}{found.article!.retrievedAt?` · descargada ${day(found.article!.retrievedAt)}`:''}{found.article!.pages.length?` · pág. ${found.article!.pages.join(', ')}`:''}</p>
      <footer>
        <button className="secondary" type="button" disabled={busy||!found.previous} onClick={()=>go(found.previous)}><ChevronLeft size={15}/>{found.previous?`Art. ${found.previous.articleId}`:'Anterior'}</button>
        <button className="secondary" type="button" onClick={()=>void copy()}><Copy size={14}/>{copied?'Copiado':'Copiar con cita'}</button>
        {url?<a className="text-button" href={url} target="_blank" rel="noreferrer noopener">Fuente oficial <ExternalLink size={13}/></a>:null}
        <button className="secondary" type="button" disabled={busy||!found.next} onClick={()=>go(found.next)}>{found.next?`Art. ${found.next.articleId}`:'Siguiente'}<ChevronRight size={15}/></button>
      </footer>
      <p className="muted small">{found.note}</p>
    </article>:null}
  </section>;
}
