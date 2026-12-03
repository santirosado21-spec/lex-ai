// Adaptador de SÓLO LECTURA entre la bandeja «Por aprobar» y la biblioteca pública local.
//
// La biblioteca pública guarda UNA edición por ley; el identificador de cada artículo es
// 'PUB-' + sha256(`${version}:art:${article}`) (ver public-library.mjs). Por eso:
//  - Sólo se reconoce una cita cuyo versionId coincide EXACTAMENTE con la edición cargada; una
//    versión distinta no se encuentra y la fuente queda «missing» (bloquea). No se inventa versión.
//  - No hay lista de versiones: `latestVersion` no se ofrece (la vigencia sigue sin verificarse).
//  - Las fracciones se reconocen sólo como numerales romanos estrictos al inicio de línea ("II.", "II.-")
//    y en secuencia desde I; si el texto no las muestra así, la fracción citada queda sin verificar (bloquea).
import {createHash} from 'node:crypto';
import {passageSha256} from './approval-inbox.mjs';

const sha256 = text => createHash('sha256').update(text).digest('hex');
// Numeral romano estricto (1..3999, sin vacío) al inicio de línea, seguido de «.», «.-» o «.–» y un espacio.
// No se aceptan «)» ni «-» sueltos (incisos y guiones). Además las fracciones de una ley van en secuencia
// I, II, III…: sólo se conserva el prefijo consecutivo desde I, así «CC.» o «LIC.» sueltos nunca cuentan.
const FRACTION = /(?:^|\n)[ \t]*(M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3}))[ \t]*(?:\.-|\.–|\.)[ \t]/g;
const ROMAN = {M:1000, D:500, C:100, L:50, X:10, V:5, I:1};
const romanValue = text => [...text].reduce((sum, ch, i, all) => { const v = ROMAN[ch], next = ROMAN[all[i + 1]] ?? 0; return sum + (v < next ? -v : v); }, 0);

export function fractionsOf(text) {
 if (typeof text !== 'string') return [];
 const out = [];
 for (const match of text.matchAll(FRACTION)) {
  const numeral = match[1];
  if (!numeral) continue;
  if (romanValue(numeral) === out.length + 1) out.push(numeral);
  if (out.length >= 300) break;
 }
 return out;
}

export function createInboxLibrary({publicLibrary} = {}) {
 const lookup = ({lawId, versionId, articleId}) => {
  if (!publicLibrary || typeof publicLibrary.getSource !== 'function') return null;
  if (typeof lawId !== 'string' || typeof versionId !== 'string' || typeof articleId !== 'string' || !versionId.startsWith(`${lawId}@`)) return null;
  let source;
  try { source = publicLibrary.getSource('PUB-' + sha256(`${versionId}:art:${articleId}`)); } catch { return null; }
  // Identidad exacta: el registro devuelto debe ser precisamente la ley, la edición y el artículo citados.
  if (!source || source.lawId !== lawId || source.version !== versionId || source.article !== articleId || typeof source.text !== 'string') return null;
  // La fecha de la edición sale del propio identificador de la biblioteca (`LEY@AAAA-MM-DD+pdfSha16`), nunca de la cita.
  const dated = /^(.+)@(\d{4}-\d{2}-\d{2})\+[a-f0-9]{16}$/.exec(source.version);
  return {text:source.text, versionDate:dated && dated[1] === lawId ? dated[2] : null, title:typeof source.title === 'string' ? source.title : null, fractions:fractionsOf(source.text)};
 };
 return {lookup};
}

// Un modelo no puede calcular hashes: cita por el id de la fuente que recuperó ('PUB-…') y el servidor
// completa la cita exacta desde la biblioteca local (ley, edición, fecha de la edición y hash del pasaje).
const SOURCE_ID = /^PUB-[a-f0-9]{64}$/;
const VERSION_DATE = /^(.+)@(\d{4}-\d{2}-\d{2})\+[a-f0-9]{16}$/;
export function resolveSourceCitation(publicLibrary, ref) {
 const fail = message => { throw new Error(message); };
 if (!ref || typeof ref !== 'object' || Array.isArray(ref) || Object.keys(ref).some(k => k !== 'sourceId' && k !== 'fraction') || typeof ref.sourceId !== 'string' || !SOURCE_ID.test(ref.sourceId)) fail('Cita por fuente inválida.');
 if (ref.fraction !== undefined && ref.fraction !== null && (typeof ref.fraction !== 'string' || !/^[IVXLCDM]{1,12}$/.test(ref.fraction))) fail('Cita por fuente inválida.');
 let source = null;
 try { source = publicLibrary?.getSource?.(ref.sourceId) ?? null; } catch { source = null; }
 if (!source || source.id !== ref.sourceId || typeof source.text !== 'string' || typeof source.lawId !== 'string' || typeof source.version !== 'string' || typeof source.article !== 'string') fail('La fuente citada no está en la biblioteca local.');
 const match = VERSION_DATE.exec(source.version);
 if (!match || match[1] !== source.lawId) fail('La fuente citada no tiene una edición fechada.');
 const fraction = ref.fraction ?? null;
 if (fraction !== null && !fractionsOf(source.text).includes(fraction)) fail('La fracción citada no consta en el artículo de la biblioteca local.');
 return {lawId:source.lawId, articleId:source.article, fraction, versionId:source.version, versionDate:match[2], passageSha256:passageSha256(source.text)};
}
