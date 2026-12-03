import {FileText, Gavel, Orbit, RefreshCw, Scale, Search, Timer, Users, X} from 'lucide-react';
import {useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent} from 'react';
import {api} from './api';

type NodeType = 'matter'|'document'|'law'|'article'|'counterparty'|'deadline';
interface GalaxyNode {id:string; type:NodeType; label:string; weight:number; matters:number; matterId?:string; lawId?:string; articleId?:string; lawTitle?:string; dueAt?:string|null}
interface GalaxyEdge {source:string; target:string; kind:string}
interface Insight {id:string; label:string; matters?:number}
interface Galaxy {focusMatterId:string|null; nodes:GalaxyNode[]; edges:GalaxyEdge[]; counts:Partial<Record<NodeType,number>>; truncated:number;
  insights:{sharedCounterparties:Insight[]; topArticles:Insight[]; mattersWithoutDocuments:Insight[]}; note:string}

const TYPES:{type:NodeType; label:string; icon:typeof Scale}[]=[
  {type:'matter',label:'Asuntos',icon:Scale},{type:'article',label:'Artículos',icon:Gavel},{type:'law',label:'Leyes',icon:Gavel},
  {type:'counterparty',label:'Contrapartes',icon:Users},{type:'document',label:'Documentos',icon:FileText},{type:'deadline',label:'Plazos',icon:Timer},
];
const KIND:Record<string,string>={has:'documento',cites:'cita',contains:'artículo de',party:'contraparte',deadline:'plazo'};
const W=1000,H=700;

// Simulación de fuerzas sencilla y determinista (sin dependencias): misma entrada → mismo dibujo.
function seed(id:string){let h=2166136261;for(let i=0;i<id.length;i++){h^=id.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0)/4294967296;}
interface P {x:number;y:number;vx:number;vy:number}
function layout(nodes:GalaxyNode[],edges:GalaxyEdge[],steps:number,prev?:Map<string,P>){
  const pos=new Map<string,P>();
  const ring:Record<NodeType,number>={matter:120,counterparty:230,law:300,article:220,document:260,deadline:240};
  for(const n of nodes){const old=prev?.get(n.id);if(old){pos.set(n.id,{...old});continue;}const a=seed(n.id)*Math.PI*2,r=ring[n.type]*(0.7+seed(n.id+'r')*0.6);pos.set(n.id,{x:W/2+Math.cos(a)*r,y:H/2+Math.sin(a)*r,vx:0,vy:0});}
  const list=nodes.map(n=>pos.get(n.id)!);
  const links=edges.map(e=>[pos.get(e.source),pos.get(e.target)] as const).filter(([a,b])=>a&&b) as [P,P][];
  const cell=90;
  for(let step=0;step<steps;step++){
    const alpha=1-step/steps;
    // Repulsión sólo entre vecinos de rejilla: O(n) aproximado, suficiente para 800 nodos.
    const grid=new Map<string,P[]>();
    for(const p of list){const k=`${Math.floor(p.x/cell)},${Math.floor(p.y/cell)}`;(grid.get(k)??grid.set(k,[]).get(k)!).push(p);}
    for(const p of list){const gx=Math.floor(p.x/cell),gy=Math.floor(p.y/cell);
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const q of grid.get(`${gx+dx},${gy+dy}`)??[]){if(q===p)continue;let x=p.x-q.x,y=p.y-q.y,d2=x*x+y*y;if(d2<1){x=seed(String(d2+step))-0.5;y=0.5;d2=1;}if(d2>cell*cell)continue;const f=900/d2*alpha;p.vx+=x*f/Math.sqrt(d2);p.vy+=y*f/Math.sqrt(d2);}}
    for(const [a,b] of links){const x=b.x-a.x,y=b.y-a.y,d=Math.sqrt(x*x+y*y)||1,f=(d-70)*0.02*alpha;a.vx+=x/d*f;a.vy+=y/d*f;b.vx-=x/d*f;b.vy-=y/d*f;}
    for(const p of list){p.vx+=(W/2-p.x)*0.002*alpha;p.vy+=(H/2-p.y)*0.002*alpha;p.vx*=0.82;p.vy*=0.82;p.x+=p.vx;p.y+=p.vy;}
  }
  return pos;
}
// En el dibujo, leyes y artículos con la clave oficial («CCF», «Art. 1797 CCF»); el título completo va en la ayuda y en el detalle.
const clave=(lawId?:string)=>lawId?lawId.split('-').slice(2).join('-'):'';
const short=(n:GalaxyNode)=>n.type==='article'?`${n.label} ${clave(n.lawId)}`:n.type==='law'?clave(n.lawId)||n.label.slice(0,24):n.label.length>34?`${n.label.slice(0,33)}…`:n.label;
const radius=(n:GalaxyNode)=>n.type==='matter'?9:n.type==='law'?7:Math.min(4+Math.sqrt(n.weight)*1.6,11);

export default function FirmGalaxyView({onOpenMatter}:{onOpenMatter?:(matterId:string)=>void}) {
  const titleId=useId();
  const [focus,setFocus]=useState<string|undefined>();
  const [galaxy,setGalaxy]=useState<Galaxy|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [hidden,setHidden]=useState<Set<NodeType>>(new Set());
  const [selected,setSelected]=useState<string|null>(null);
  const [hover,setHover]=useState<string|null>(null);
  const [query,setQuery]=useState('');
  const [view,setView]=useState({x:0,y:0,w:W,h:H});
  const [positions,setPositions]=useState<Map<string,P>>(new Map());
  const drag=useRef<{x:number;y:number;view:typeof view}|null>(null);
  const svg=useRef<SVGSVGElement>(null);

  const request=useRef(0);
  // Sólo la última petición manda: un «Grafo local» lento no pisa uno más reciente.
  async function load(matterId?:string){
    const id=++request.current;setLoading(true);setError('');
    try{const next=await api<Galaxy>('galaxy.firm',matterId?{matterId}:{});if(id!==request.current)return;setGalaxy(next);setSelected(matterId?`matter:${matterId}`:null);setView({x:0,y:0,w:W,h:H});moved.current=false;}
    catch(reason){if(id!==request.current)return;setError(reason instanceof Error?reason.message:'No se pudo armar la galaxia.');setFocus(galaxy?.focusMatterId??undefined);}
    finally{if(id===request.current)setLoading(false);}
  }
  useEffect(()=>{void load(focus);},[focus]);

  const visible=useMemo(()=>{
    if(!galaxy)return {nodes:[] as GalaxyNode[],edges:[] as GalaxyEdge[]};
    const nodes=galaxy.nodes.filter(n=>!hidden.has(n.type));const ids=new Set(nodes.map(n=>n.id));
    return {nodes,edges:galaxy.edges.filter(e=>ids.has(e.source)&&ids.has(e.target))};
  },[galaxy,hidden]);
  // El dibujo se asienta por tandas, para que la pantalla no se congele y se vea «acomodarse».
  const moved=useRef(false);
  // Encuadra el dibujo al terminar de acomodarse, salvo que la persona ya haya movido o acercado la vista.
  function fit(pos:Map<string,P>){if(moved.current||!pos.size)return;let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(const p of pos.values()){x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);x1=Math.max(x1,p.x);y1=Math.max(y1,p.y);}
    const pad=60;let w=Math.max(x1-x0+pad*2,320),h=Math.max(y1-y0+pad*2,224);if(w/h>W/H)h=w*H/W;else w=h*W/H;setView({x:(x0+x1)/2-w/2,y:(y0+y1)/2-h/2,w,h});}
  useEffect(()=>{
    let cancelled=false,rounds=0;let current=layout(visible.nodes,visible.edges,40);setPositions(current);
    const tick=()=>{if(cancelled)return;if(rounds++>=6){fit(current);return;}current=layout(visible.nodes,visible.edges,25,current);setPositions(current);requestAnimationFrame(tick);};
    requestAnimationFrame(tick);return ()=>{cancelled=true;};
  },[visible]);

  const byId=useMemo(()=>new Map((galaxy?.nodes??[]).map(n=>[n.id,n])),[galaxy]);
  const neighbors=useMemo(()=>{const m=new Map<string,Set<string>>();for(const e of visible.edges){(m.get(e.source)??m.set(e.source,new Set()).get(e.source)!).add(e.target);(m.get(e.target)??m.set(e.target,new Set()).get(e.target)!).add(e.source);}return m;},[visible]);
  const active=hover??selected;
  const lit=active?new Set([active,...(neighbors.get(active)??[])]):null;
  const term=query.trim().toLowerCase();
  const matches=term?new Set(visible.nodes.filter(n=>n.label.toLowerCase().includes(term)||(n.lawTitle??'').toLowerCase().includes(term)).map(n=>n.id)):null;
  const sel=selected?byId.get(selected):null;
  const connections=sel?[...(neighbors.get(sel.id)??[])].map(id=>byId.get(id)!).filter(Boolean).sort((a,b)=>a.type.localeCompare(b.type)||a.label.localeCompare(b.label,'es')):[];

  function toggle(type:NodeType){setHidden(prev=>{const next=new Set(prev);if(next.has(type))next.delete(type);else next.add(type);return next;});}
  function zoom(deltaY:number){moved.current=true;const k=deltaY>0?1.12:1/1.12;setView(v=>{const w=Math.min(Math.max(v.w*k,200),W*3),h=w*H/W;return {x:v.x+(v.w-w)/2,y:v.y+(v.h-h)/2,w,h};});}
  // La rueda acerca el mapa sin desplazar la página (React registra onWheel como pasivo).
  useEffect(()=>{const el=svg.current;if(!el)return;const onWheel=(event:globalThis.WheelEvent)=>{event.preventDefault();zoom(event.deltaY);};el.addEventListener('wheel',onWheel,{passive:false});return ()=>el.removeEventListener('wheel',onWheel);},[galaxy]);
  function down(event:ReactPointerEvent<SVGSVGElement>){if((event.target as Element).closest('[data-node]'))return;drag.current={x:event.clientX,y:event.clientY,view};moved.current=true;}
  function move(event:ReactPointerEvent<SVGSVGElement>){const d=drag.current,box=svg.current?.getBoundingClientRect();if(!d||!box)return;const s=d.view.w/box.width;setView({...d.view,x:d.view.x-(event.clientX-d.x)*s,y:d.view.y-(event.clientY-d.y)*s});}

  // Un hallazgo puede apuntar a algo que no está en este mapa (grafo local, filtro o tope): entonces no se puede abrir.
  const shown=new Set(visible.nodes.map(n=>n.id));
  const Pick=({id,label}:{id:string;label:string})=>shown.has(id)?<button type="button" className="text-button" onClick={()=>setSelected(id)}>{label}</button>:<span className="galaxy-offmap" title="No está en este mapa">{label}</span>;
  // Recorrido por teclado: todos los elementos visibles en lista, filtrados por la búsqueda.
  const listed=visible.nodes.filter(n=>!matches||matches.has(n.id));
  return <section className="page galaxy-page" aria-labelledby={titleId}>
    <div className="page-heading"><div><p className="eyebrow">{galaxy?.focusMatterId?'Grafo local del asunto':'Todo el despacho'}</p><h1 id={titleId}>Galaxia del despacho</h1>
      <p>Asuntos, documentos, leyes citadas, contrapartes y plazos, y cómo se conectan. Todo se arma en este equipo.</p></div>
      <div className="galaxy-actions">{focus?<button className="secondary" type="button" onClick={()=>setFocus(undefined)}><Orbit size={15}/> Ver todo el despacho</button>:null}
        <button className="secondary" type="button" disabled={loading} onClick={()=>void load(focus)}><RefreshCw size={15}/>{loading?'Armando…':'Actualizar'}</button></div></div>
    {error?<div className="pending-error" role="alert"><span>{error}</span><button className="text-button" type="button" onClick={()=>setError('')}>Cerrar</button></div>:null}
    {loading&&!galaxy?<p className="pending-loading" role="status">Armando la galaxia…</p>:null}
    {galaxy?<>
      <div className="galaxy-toolbar">
        <div className="galaxy-filters" role="group" aria-label="Mostrar en la galaxia">{TYPES.map(({type,label,icon:Icon})=><button key={type} type="button" className="galaxy-chip" data-type={type} aria-pressed={!hidden.has(type)} onClick={()=>toggle(type)}><Icon size={13} aria-hidden="true"/>{label} <span>{galaxy.counts[type]??0}</span></button>)}</div>
        <label className="galaxy-search"><Search size={14} aria-hidden="true"/><input aria-label="Buscar en la galaxia" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar asunto, artículo, contraparte…"/></label>
      </div>
      <div className="galaxy-body">
        <div className="galaxy-canvas">
          {!visible.nodes.length?<p className="pending-all-clear">Todavía no hay nada que conectar. Crea asuntos, importa documentos o guarda respuestas con fuentes.</p>:
          <svg ref={svg} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} role="img" aria-label={`Galaxia con ${visible.nodes.length} elementos y ${visible.edges.length} conexiones. Usa la lista de la derecha para recorrerla con teclado.`}
            onPointerDown={down} onPointerMove={move} onPointerUp={()=>{drag.current=null;}} onPointerLeave={()=>{drag.current=null;}}>
            <g className="galaxy-edges">{visible.edges.map(e=>{const a=positions.get(e.source),b=positions.get(e.target);if(!a||!b)return null;const on=lit&&lit.has(e.source)&&lit.has(e.target)&&(e.source===active||e.target===active);
              return <line key={`${e.source}|${e.target}|${e.kind}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} data-kind={e.kind} data-on={on?'1':undefined} data-dim={lit&&!on?'1':undefined}/>;})}</g>
            <g>{visible.nodes.map(n=>{const p=positions.get(n.id);if(!p)return null;const dim=(lit&&!lit.has(n.id))||(matches&&!matches.has(n.id));const show=n.type==='matter'||n.type==='law'||n.weight>=4||lit?.has(n.id)||matches?.has(n.id);
              return <g key={n.id} data-node={n.id} className="galaxy-node" data-type={n.type} data-dim={dim?'1':undefined} data-selected={selected===n.id?'1':undefined} transform={`translate(${p.x},${p.y})`}
                onPointerEnter={()=>setHover(n.id)} onPointerLeave={()=>setHover(null)} onClick={()=>setSelected(n.id)}>
                <title>{n.type==='article'?`${n.lawTitle}, ${n.label.toLowerCase()}`:n.label}</title><circle r={radius(n)}/>{show?<text y={-radius(n)-4}>{short(n)}</text>:null}
              </g>;})}</g>
          </svg>}
          <p className="muted small">Rueda para acercar, arrastra el fondo para moverte, toca un punto para ver sus conexiones.{galaxy.truncated?` Se ocultaron ${galaxy.truncated} elementos menores para que el mapa siga legible.`:''}</p>
        </div>
        <aside className="galaxy-side" aria-label="Detalle y hallazgos">
          {sel?<div className="galaxy-detail" aria-live="polite">
            <div className="galaxy-detail-head"><div><span className="badge" data-type={sel.type}>{TYPES.find(t=>t.type===sel.type)?.label.replace(/s$/,'')}</span><h2>{sel.type==='article'?`${sel.lawTitle}, ${sel.label.toLowerCase()}`:sel.label}</h2></div>
              <button className="icon-button" type="button" aria-label="Cerrar detalle" onClick={()=>setSelected(null)}><X size={15}/></button></div>
            {sel.type==='matter'&&sel.matterId?<div className="button-row">
              {galaxy.focusMatterId!==sel.matterId?<button className="secondary" type="button" onClick={()=>setFocus(sel.matterId)}><Orbit size={14}/> Grafo local</button>:null}
              {onOpenMatter?<button className="text-button" type="button" onClick={()=>onOpenMatter(sel.matterId!)}>Abrir asunto</button>:null}</div>:null}
            {sel.dueAt?<p className="muted small">Vence {sel.dueAt.slice(0,10)}</p>:null}
            <h3>{connections.length} conexiones</h3>
            <ul className="galaxy-list">{connections.map(n=><li key={n.id}><button type="button" className="text-button" onClick={()=>setSelected(n.id)}>{n.type==='article'?`${n.lawTitle}, ${n.label.toLowerCase()}`:n.label}</button><small> · {TYPES.find(t=>t.type===n.type)?.label.toLowerCase().replace(/s$/,'')}</small></li>)}</ul>
          </div>:null}
          <details className="galaxy-insights galaxy-all" open={Boolean(term)}>
            <summary>Todos los elementos ({listed.length})</summary>
            {TYPES.filter(t=>!hidden.has(t.type)).map(({type,label})=>{const items=listed.filter(n=>n.type===type);if(!items.length)return null;
              return <section key={type} aria-label={label}><h3>{label} · {items.length}</h3><ul className="galaxy-list">{items.slice(0,60).map(n=><li key={n.id}><Pick id={n.id} label={n.type==='article'?`${n.lawTitle}, ${n.label.toLowerCase()}`:n.label}/></li>)}</ul>{items.length>60?<p className="muted small">y {items.length-60} más: afina la búsqueda.</p>:null}</section>;})}
          </details>
          <div className="galaxy-insights">
            <h2>Hallazgos</h2>
            <section aria-label="Contrapartes que se repiten"><h3><Users size={13} aria-hidden="true"/> Contrapartes en varios asuntos</h3>
              <p className="muted small">{galaxy.insights.sharedCounterparties.length?'Señal para revisar conflictos; no es un dictamen.':'Sin coincidencias de nombre entre asuntos. Esto no descarta conflictos: revisa también clientes y la página de Conflictos.'}</p>
              <ul className="galaxy-list">{galaxy.insights.sharedCounterparties.map(p=><li key={p.id}><Pick id={p.id} label={p.label}/><small> · {p.matters} asuntos</small></li>)}</ul></section>
            {galaxy.insights.topArticles.length?<section aria-label="Artículos más citados"><h3><Gavel size={13} aria-hidden="true"/> Artículos más citados</h3>
              <ul className="galaxy-list">{galaxy.insights.topArticles.map(a=><li key={a.id}><Pick id={a.id} label={a.label}/><small> · {a.matters} {a.matters===1?'asunto':'asuntos'}</small></li>)}</ul></section>:null}
            {galaxy.insights.mattersWithoutDocuments.length?<section aria-label="Asuntos sin documentos"><h3><FileText size={13} aria-hidden="true"/> Asuntos sin documentos</h3>
              <ul className="galaxy-list">{galaxy.insights.mattersWithoutDocuments.map(m=><li key={m.id}><Pick id={m.id} label={m.label}/></li>)}</ul></section>:null}
            <p className="muted small">{galaxy.note}</p>
          </div>
        </aside>
      </div>
    </>:null}
  </section>;
}
