// «Ley a la mano»: ir directo a UN artículo exacto de la biblioteca pública local escribiendo como
// se habla en clase o en el despacho: «art. 13 penal», «1916 civil», «14 constitucional»,
// «lft 47», «211 bis 1 cpf», «artículo 17-H del Código Fiscal de la Federación».
//
// Idea tomada de Córdelius (su buscador de «ley vigente» durante la clase); el código es nuevo y sólo
// usa la biblioteca pública ya instalada: sin red, sin escritura, sin modelo. No afirma vigencia.
//
// Cómo se reconoce la ley, de más a menos específico:
//  1. el título oficial completo de cualquier ley cargada («ley de comercio exterior 1»);
//  2. su clave oficial de la Cámara de Diputados, que es el sufijo del id («cpf», «lft», «cff», «lisr»);
//  3. nombres cortos de los códigos más usados («código penal», «procedimientos penales»…);
//  4. palabras GENÉRICAS («penal», «civil», «constitucional», «amparo», «laboral») sólo junto a un
//     número de artículo, como en «13 penal».
// Si no se reconoce ninguna ley, NO se adivina: se pide la ley.
import {ARTICLE_ID_PATTERN} from './article-id.mjs';

export const LAW_QUICK_LOOKUP_VERSION = 'law-quick-lookup-v1';
const norm = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim();
const SUFFIXES = 'bis|ter|quater|quinquies|sexies|septies|octies|nonies|decies';

// Nombres cortos → clave oficial (sufijo del id MX-FED-…). Del más específico al más general.
const SHORT = [
 [/\b(?:constitucion politica(?: de los estados unidos mexicanos)?|constitucion federal|constitucion|carta magna)\b/, 'CPEUM'],
 [/\bcodigo nacional de procedimientos civiles(?: y familiares)?\b|\bprocedimientos civiles y familiares\b/, 'CNPCF'],
 [/\bcodigo federal de procedimientos civiles\b|\bprocedimientos civiles federal\b/, 'CFPC'],
 [/\bcodigo nacional de procedimientos penales\b|\bprocedimientos penales\b/, 'CNPP'],
 [/\bcodigo civil federal\b|\bcivil federal\b/, 'CCF'],
 [/\bcodigo penal federal\b|\bpenal federal\b/, 'CPF'],
 [/\bcodigo de comercio\b/, 'CCOM'],
 [/\bcodigo fiscal(?: de la federacion)?\b/, 'CFF'],
 [/\bley federal del trabajo\b/, 'LFT'],
 [/\bley de amparo\b/, 'LAMP'],
 [/\b(?:ley general de )?sociedades mercantiles\b/, 'LGSM'],
 [/\b(?:ley general de )?titulos y operaciones de credito\b|\btitulos de credito\b/, 'LGTOC'],
 [/\bimpuesto sobre la renta\b/, 'LISR'],
];
// Sólo con número de artículo. Son FEDERALES: un código local no cargado nunca se sustituye en silencio.
const GENERIC = [
 [/\bconstitucional(?:es)?\b/, 'CPEUM'],
 [/\bamparo\b/, 'LAMP'],
 [/\b(?:trabajo|laboral(?:es)?)\b/, 'LFT'],
 [/\bcomercio\b/, 'CCOM'],
 [/\bcivil(?:es)?\b/, 'CCF'],
 [/\bpenal(?:es)?\b/, 'CPF'],
 [/\bfiscal(?:es)?\b/, 'CFF'],
];
// Una referencia LOCAL explícita a un código que no está cargado: se dice, no se cae al federal.
const LOCAL = /\b(?:cdmx|ciudad de mexico|distrito federal|df|local|estatal|del estado)\b/;
const STOP = new Set('art arts articulo articulos del de la el los las ley codigo y en que'.split(' '));

/**
 * parseLawQuery(text, laws) — laws: [{id:'MX-FED-CPF', title:'CÓDIGO Penal Federal'}, …] de la biblioteca.
 * → {lawId|null, articleId|null, reason}
 */
export function parseLawQuery(text, laws) {
 if (typeof text !== 'string' || !text.trim() || text.length > 200) return {lawId:null, articleId:null, reason:'invalid'};
 if (!Array.isArray(laws)) return {lawId:null, articleId:null, reason:'unavailable'};
 const known = new Map(laws.filter(l => l && typeof l.id === 'string' && l.id.startsWith('MX-FED-')).map(l => [l.id.slice(7).toUpperCase(), l]));
 let q = ` ${norm(text)} `;
 // Artículo: «art. 13», «artículo 211 bis 1», «17-H», «1o.», o un número suelto si sólo queda la ley.
 const tail = `(?:o\\b)?(?:\\s*-?\\s*([a-z])(?![a-z0-9]))?(?:\\s*(${SUFFIXES})\\b(?:\\s*(\\d{1,2})\\b)?)?`;
 const articleRe = new RegExp(`\\bart(?:iculos?|s)?\\s*(\\d{1,6})${tail}`);
 let match = articleRe.exec(q), loose = false;
 if (match) q = q.replace(match[0], ' ');
 let lawKey = null;
 // 1) título oficial completo, el más largo primero
 const titled = laws.filter(l => l && typeof l.title === 'string' && typeof l.id === 'string' && l.id.startsWith('MX-FED-'))
  .map(l => ({key:l.id.slice(7).toUpperCase(), title:` ${norm(l.title)} `})).filter(l => l.title.trim().length >= 8 && q.includes(l.title))
  .sort((a, b) => b.title.length - a.title.length)[0];
 if (titled) { lawKey = titled.key; q = q.replace(titled.title, ' '); }
 // 2) nombres cortos (aunque la ley no esté cargada: se dirá «ley no cargada», nunca se cae a otra)
 if (!lawKey) for (const [re, key] of SHORT) if (re.test(q)) { lawKey = key; q = q.replace(re, ' '); break; }
 // 3) clave oficial suelta («cpf», «lft»), exacta como palabra
 if (!lawKey) for (const token of q.split(' ')) if (token.length >= 2 && known.has(token.toUpperCase()) && !/^\d+$/.test(token)) { lawKey = token.toUpperCase(); q = q.replace(new RegExp(`\\b${token}\\b`), ' '); break; }
 const local = LOCAL.test(q);
 // Número suelto: sólo si es lo único que queda («13 penal», «1916 civil», «cpeum 1»)
 if (!match) {
  const rest = q.replace(new RegExp(LOCAL.source, 'g'), ' ').split(' ').filter(t => t && !STOP.has(t));
  const generic = GENERIC.find(([re]) => rest.some(t => re.test(` ${t} `)));
  const onlyNumber = new RegExp(`^(\\d{1,6})${tail}$`).exec(rest.filter(t => !(generic && generic[0].test(` ${t} `))).join(' '));
  if (onlyNumber) { match = onlyNumber; loose = true; }
 }
 if (!lawKey && match) {
  if (local) return {lawId:null, articleId:null, reason:'local_not_loaded'};
  const generic = GENERIC.find(([re]) => re.test(q));
  if (generic && known.has(generic[1])) lawKey = generic[1];
 }
 if (!lawKey) return {lawId:null, articleId:match ? articleId(match) : null, reason:match ? 'need_law' : 'not_a_reference'};
 if (local && !titled && lawKey !== 'CPEUM') return {lawId:null, articleId:null, reason:'local_not_loaded'};
 if (!match) return {lawId:`MX-FED-${lawKey}`, articleId:null, reason:'need_article'};
 const id = articleId(match);
 if (!ARTICLE_ID_PATTERN.test(id)) return {lawId:`MX-FED-${lawKey}`, articleId:null, reason:'need_article'};
 return {lawId:`MX-FED-${lawKey}`, articleId:id, reason:loose ? 'loose_number' : 'explicit'};
}

function articleId(m) {
 return [String(Number(m[1])), m[2], m[3], m[3] && m[4] ? String(Number(m[4])) : null].filter(Boolean).join('-').toUpperCase();
}

/**
 * lookupLawArticle({publicLibrary, query}) o ({publicLibrary, lawId, articleId}) → artículo exacto con procedencia y vecinos.
 */
export function lookupLawArticle({publicLibrary, query, lawId, articleId}) {
 if (!publicLibrary || typeof publicLibrary.lookupArticle !== 'function' || typeof publicLibrary.status !== 'function') return {status:'unavailable'};
 const laws = publicLibrary.status()?.laws ?? [];
 let ref;
 if (query !== undefined) ref = parseLawQuery(query, laws);
 else ref = {lawId:typeof lawId === 'string' ? lawId : null, articleId:typeof articleId === 'string' && ARTICLE_ID_PATTERN.test(articleId) ? articleId : null, reason:'explicit'};
 if (!ref.lawId || !ref.articleId) return {status:ref.reason, lawId:ref.lawId, articleId:ref.articleId};
 const law = laws.find(l => l.id === ref.lawId);
 if (!law) return {status:'law_not_loaded', lawId:ref.lawId, articleId:ref.articleId};
 let found = null;
 try { found = publicLibrary.lookupArticle({lawId:ref.lawId, articleId:ref.articleId}); } catch { found = null; }
 if (!found) return {status:'article_not_found', lawId:ref.lawId, articleId:ref.articleId, law:{id:law.id, title:law.title, articles:law.articles}};
 let neighbors = {previous:null, next:null};
 try { neighbors = publicLibrary.articleNeighbors?.({lawId:ref.lawId, sourceId:found.id}) ?? neighbors; } catch { /* sin vecinos */ }
 const dated = typeof found.version === 'string' ? /^(.+)@(\d{4}-\d{2}-\d{2})\+[a-f0-9]{16}$/.exec(found.version) : null;
 return {status:'found', version:LAW_QUICK_LOOKUP_VERSION, matched:ref.reason,
  law:{id:law.id, title:law.title, articles:law.articles},
  article:{id:found.id, articleId:found.article, title:found.title, text:found.text, url:found.url, pages:found.pages ?? [], versionId:found.version,
   editionDate:dated && dated[1] === law.id ? dated[2] : null, amendedAt:found.amendedAt ?? null, retrievedAt:found.retrievedAt ?? null, status:found.status ?? null},
  previous:neighbors.previous, next:neighbors.next,
  note:'Texto de la edición cargada en este equipo. No afirma vigencia: confirma en la fuente oficial.'};
}
