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
