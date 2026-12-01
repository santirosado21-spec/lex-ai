# Citas del agente por id de fuente

Rama apilada sobre #45. Sólo datos ficticios.

## Por qué

Un modelo no puede calcular `passageSha256` de forma confiable. Ahora el agente cita con el **id de la fuente que recuperó en la investigación** (`{sourceId: 'PUB-…', fraction?: 'II'}`) y el servidor completa la cita exacta desde la biblioteca local antes de guardar: ley, artículo, edición, fecha de la edición y hash del pasaje. Lo que se guarda siempre es la cita exacta.

## Reglas

- `sourceId` debe tener la forma `PUB-` + 64 hex y existir en la biblioteca pública local. Si no existe, la biblioteca falta o falla, la propuesta se rechaza y no se guarda nada.
- La fecha de la edición sale del `versionId` (`LEY@AAAA-MM-DD+pdfSha16`); si no tiene fecha, se rechaza.
- La fracción, si se cita, debe constar en el texto, con la misma regla estricta de la bandeja. Si no, se rechaza al proponer.
- Se pueden mezclar referencias y citas exactas; tras resolver no puede haber duplicados.
- Después aplica todo lo de #45: verificación en la bandeja y revalidación dentro de `agent.approve`.

## Evidencia

- `node --test tests/agent-citations.test.mjs tests/approval-inbox-real-library.test.mjs tests/approval-inbox-service.test.mjs tests/approval-inbox.test.mjs tests/agent-actions.test.mjs tests/office-bridge.test.mjs`: **41/41**.
- `approval-inbox-real-library.test.mjs` construye y abre la **biblioteca pública real** (`buildPublicLibrary` y `openPublicLibrary`) con una fila sintética. El id sale de `search()`, se resuelve a la cita exacta y queda verificado en la bandeja.

## Pendiente

- Decirle al modelo, en la descripción de su herramienta, que puede adjuntar `citations: [{sourceId, fraction}]`. Hoy no hay una descripción de herramienta para el agente en este repo; el contrato queda listo para quien la escriba.
- Ampliar a `corpus` y `stateLibrary`: hoy sólo funciona con ids `PUB-`.
