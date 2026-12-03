# Rejon.AI · Radares multipista V1 (público / sintético)

**Fecha:** 3 dic 2026. **Autor de apoyo:** Pedro/ChatGPT. **Base:** PR #10 (Radar V0), no `main`. **Estado:** módulo puro candidato; no hay integración en UI, cron, scraping, notificaciones, instalación de herramientas ni uso en despachos. **Instinct/Claude:** revisión independiente pendiente.

## 12 carriles jurídicos de descubrimiento

Se reutilizan los sobres estrictos de `server/public-radar-observations.mjs`: DOF y Semanario Judicial, URL/host cerrado, fechas y hash suministrado por un capturador público autorizado. No se valida el contenido remoto ni se resuelve vigencia. Se añaden **2 carriles por fuente** (Diario Oficial, criterios judiciales) y **10 temas de título**: comercio exterior, fiscal, laboral, ambiental, civil/mercantil, administrativo, constitucional, procesal, penal y electoral.

Entrada: `buildPublicRadarLanes({observations,previous,signals,now})`. Hasta 200 observaciones nuevas, 500 anteriores y 20 señales. Se obtienen:

- `candidates`: eventos públicos nuevos con título, fuente, URL, fecha, revisión, carriles y campo `requiresHumanReview:true`.
- `transitions`: `first-observation` o `new-revision-observed` cuando cambia revisión/digest de **una URL pública**. **Esto no demuestra reforma, publicación nueva, cambio de vigencia o calidad jurídica.**
- `repeats`: mismo ID de evento, incluidos replays; no aparecen dos propuestas.
- `sourceHealth`: distingue `failed`, `ok-empty`, `ok-observations`, `unknown` y `stale` por observación más reciente.
- `lanes`: cada evento puede estar en más de un carril. Los temas son **coincidencias de palabras del título**, sin análisis de contenido ni verificación jurídica.

## 7 áreas de tecnologías públicas

`server/public-tool-radar.mjs` recibe metadatos ficticios/públicos de repositorios GitHub y los ordena en privacidad, documentos/OCR, jurídico, automatización, búsqueda, evaluación e interfaz. No usa token ni API y no hace peticiones. `normalizePublicToolRepository()` exige URL `https://github.com/owner/repo` exacta sin query/fragment/credenciales, nombres acotados, fecha UTC válida, descripción corta y campos cerrados. `buildPublicToolRadar({repositories,previous,state,now})` diferencia repos nuevos, nuevos pushes y duplicados; una subida de estrellas no implica mejora. Estados de búsqueda `failed` y `ok-empty` son distintos.

Ninguna coincidencia demuestra licencia válida, compatibilidad, seguridad o valor. La propuesta contiene `licenseStatus:'not-reviewed'`, `securityStatus:'not-reviewed'`, `suitability:'unknown'`; para adoptar una herramienta se requerirían revisión de licencia, procedencia, seguridad, compatibilidad y aprobación humana **por separado**.

## Resumen Hoy jurídico (implementado)

`server/public-radar-brief.mjs` proporciona `buildPublicLegalBrief({observations, previous, signals, selectedLaneIds, now})`. Recalcula el radar V1 desde sobres públicos y admite **únicamente IDs de carril conocidos**, nunca consultas libres o nombres de asuntos. Filtra por categorías, prioriza observaciones de revisiones nuevas, devuelve hasta 20 fichas con enlaces y `action:'none'`, y reporta tres estados que no deben confundirse: `needs-manual-review`, `source-coverage-unknown` y `no-new-candidates-reported`. La ausencia de candidatos de la captura **no acredita** ausencia de reformas o publicaciones oficiales.

Regresiones en `tests/public-radar-brief.test.mjs`: selección válida/inválida, revisión sin vigencia jurídica, fallo o ausencia de fuentes, orden y ausencia de efectos. No hay página de UI ni avisos reales: el motor prepara solo un resumen de datos sintéticos/públicos.
## Barreras y límites

- Sin importación de expedientes, firma, almacenamiento de observaciones, red, scraping, n8n, agenda, correos, Telegram, ejecución de agentes o tareas reales.
- Sin criterios abiertos del usuario que puedan filtrar nombres de clientes al buscador. Las etiquetas pertenecen a catálogos cerrados. Los datos extra o fuentes no permitidas se rechazan.
- La fuente V0 rechaza URLs con parámetros, incluso si son URLs oficiales legítimas del DOF/SJF. **No levantar este bloqueo por conveniencia**: un futuro adaptador debe diseñar patrones documentales auditados por fuente.
- Los `digest` originales son declaraciones de un capturador, no pruebas de autenticidad remota; los títulos pueden estar mal clasificados. La observación de un cambio en la misma URL no acredita que el derecho aplicable cambió.
- `action:'none'` y `mode:'report-only'` en todos los resultados, incluso nuevos; el motor no escribe ni propone al expediente.
- No compartir nombres, documentos, metadatos, fechas internas o consultas de asuntos. Las coincidencias **con** asuntos deberán ejecutarse solo en dispositivo local y requerir diseño propio.

## Verificación

Se proporcionan los archivos `tests/public-radar-lanes.test.mjs` y `tests/public-tool-radar.test.mjs`; workflow **`public-radar-multipista.yml`** (Ubuntu GitHub-hosted, Node 22.13.1, sin secretos) verifica también la suite original de V0. Los resultados CI deben consultarse contra el HEAD exacto; crear el workflow no equivale a que haya pasado.

## Siguientes módulos separados

1. **Claude + Santiago:** pantalla de «Radares públicos» en Rejon, con semáforo de fuente, carriles, filtros cerrados, timeline de observaciones y enlace a fuente. Solo lectura y datos demo hasta contar con capturadores validados. No duplicar el Taller ya integrado en `main`.
2. **ChatGPT/Codex:** adaptadores de fuentes oficiales con URL y proveniencia documentadas, inicialmente solo diseño. No permitir scraping indiscriminado ni documentos privados.
3. **Instinct por canal autorizado de Santiago:** adversarial del parser y títulos, URLs/Unicode, aislamiento de datos, mezclas de fuentes, timezones, señales contradictorias, deduplicación, y «se detectó publicación» frente a «se reformó la ley». No declarar REViEW_PASS sin HEAD exacto.
4. **Experiencia posterior:** «Hoy jurídico», seguimiento por fuente, propuestas de lectura y aprobación humana, notificaciones opt-in. Sin crear plazos ni asesoría legal automáticamente.

Origen de ideas: radares de fuentes, seguimientos e inteligencia de mejoras de Córdelius. No se copió su runtime ni se reusaron rutas internas, tokens o datos personales.
