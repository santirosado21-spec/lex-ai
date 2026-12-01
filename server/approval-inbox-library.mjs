// Adaptador de SÓLO LECTURA entre la bandeja «Por aprobar» y la biblioteca pública local.
//
// La biblioteca pública guarda UNA edición por ley; el identificador de cada artículo es
// 'PUB-' + sha256(`${version}:art:${article}`) (ver public-library.mjs). Por eso:
//  - Sólo se reconoce una cita cuyo versionId coincide EXACTAMENTE con la edición cargada; una
//    versión distinta no se encuentra y la fuente queda «missing» (bloquea). No se inventa versión.
//  - No hay lista de versiones: `latestVersion` no se ofrece (la vigencia sigue sin verificarse).
//  - Las fracciones se reconocen sólo como numerales romanos al inicio de línea ("II.", "II.-",
//    "II)"); si el texto no las muestra así, la fracción citada queda sin verificar (bloquea).
import {createHash} from 'node:crypto';

const sha256 = text => createHash('sha256').update(text).digest('hex');
const FRACTION = /(?:^|\n)[ \t]*([IVXLC]{1,8})[ \t]*(?:\.-|\.–|\.|-|–|\))/g;

export function fractionsOf(text) {
 if (typeof text !== 'string') return [];
 return [...new Set([...text.matchAll(FRACTION)].map(m => m[1]))];
}

export function createInboxLibrary({publicLibrary} = {}) {
 const lookup = ({lawId, versionId, articleId}) => {
  if (!publicLibrary || typeof publicLibrary.getSource !== 'function') return null;
  if (typeof lawId !== 'string' || typeof versionId !== 'string' || typeof articleId !== 'string' || !versionId.startsWith(`${lawId}@`)) return null;
  let source;
  try { source = publicLibrary.getSource('PUB-' + sha256(`${versionId}:art:${articleId}`)); } catch { return null; }
  // Identidad exacta: el registro devuelto debe ser precisamente la ley, la edición y el artículo citados.
  if (!source || source.lawId !== lawId || source.version !== versionId || source.article !== articleId || typeof source.text !== 'string') return null;
  return {text:source.text, title:typeof source.title === 'string' ? source.title : null, fractions:fractionsOf(source.text)};
 };
 return {lookup};
}
