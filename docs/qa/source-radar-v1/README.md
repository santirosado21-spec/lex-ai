# Radar de reformas v1 (2026-12-03)

**Qué es.** Una página de todo el despacho («Herramientas jurídicas → Radar de reformas»). Junta las citas exactas que el agente usó en propuestas **pendientes y aprobadas** y las compara con la edición que **hoy** tiene la biblioteca pública local. Es de sólo lectura: no hay red ni escrituras, y no decide nada.

**Estados, de más a menos grave**

| Estado | Significado |
|---|---|
| `text_changed` | Hay otra edición de la ley y el texto del artículo cambió. |
| `article_missing` | La edición cargada ya no tiene el artículo (derogado, renumerado o ley no cargada). |
| `library_older` | La edición cargada es anterior a la citada: la biblioteca retrocedió. |
| `integrity` | Es la misma edición, pero el texto es distinto. Hay que revisar la biblioteca. |
| `new_edition_same_text` | Hay otra edición, pero el artículo no cambió. |
| `current` | Coincide con la edición cargada. No es una alerta. |

**Límites**
- «Al día» sólo significa que la cita coincide con la edición cargada en este equipo. **No** afirma vigencia.
- La fecha de cada edición sale del identificador de la biblioteca (`LEY@AAAA-MM-DD+pdfSha16`).
- El radar nunca cruza despachos e ignora las propuestas rechazadas y vencidas.
- Topes: 5 000 propuestas por pasada; se muestran las 500 alertas más graves y se informa cuántas faltan.
- No sustituye la revisión jurídica.

**Origen.** Retoma la idea de los radares de Cordelius (radar de la Gaceta, semáforo de plazos) como diseño. No se copió código: aquí se escribió desde cero sobre la verificación de citas de #45/#46.

**Pruebas (sólo datos ficticios)**
- `tests/source-radar.test.mjs`
  - Los seis estados y una búsqueda que lanza error.
  - Agrupación, aislamiento por despacho y orden por gravedad.
  - Biblioteca pública **real** en SQLite, construida con el mismo pipeline, con dos ediciones sucesivas.
  - `radar.sources` en el servicio: rechaza campos extra, es determinista y no muta nada.
- `tests/source-radar-ui.test.mjs`: Playwright con la captura `radar-ficticio.png`.

También en esta PR: la bandeja «Por aprobar» ahora muestra las etiquetas de `version_mismatch` y `version_unverified`, los dos estados que agregó la corrección del P2 en #45.

Esto no está validado jurídicamente ni probado con expedientes reales.
