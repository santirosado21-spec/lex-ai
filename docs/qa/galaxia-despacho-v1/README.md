# Galaxia del despacho v1 (2026-12-03)

**Qué es.** Un mapa de todo el despacho al estilo de la «vista de grafo» de Obsidian. Muestra los asuntos, sus documentos, las leyes y artículos citados (en respuestas fundadas y en propuestas del agente pendientes o aprobadas), las contrapartes y los plazos, y cómo se conectan. Al tocar un punto se ven sus conexiones. «Grafo local» muestra un asunto con lo suyo y con los **otros asuntos que comparten** con él un artículo o una contraparte.

**Hallazgos automáticos** (se calculan sobre todo el despacho, también en el grafo local):
- **Contrapartes en varios asuntos.** Reconoce la misma contraparte aunque esté escrita distinto («Inmobiliaria Ficticia, S.A. de C.V.» y «INMOBILIARIA FICTICIA SA»). Es una **señal para revisar conflictos**, no un dictamen.
- **Artículos más citados** del despacho.
- **Asuntos sin documentos.**

**Por qué.** Al investigar apps similares encontré la misma idea en los productos grandes:
- NetDocuments lanzó en mayo de 2026 un «legal context graph» que conecta asuntos, documentos, personas y conocimiento.
- Obsidian popularizó el grafo global y el local.
- Córdelius ya tiene su Galaxia.

Aquí todo es **local**: nada sale del equipo y no se usa modelo.

**Privacidad y límites**
- Es de sólo lectura y está limitado al despacho actual: nunca mezcla despachos (`galaxy.firm` rechaza campos extra y asuntos ajenos).
- Los nombres de contrapartes y documentos sólo se muestran en esta pantalla local.
- Topes:
  - Hasta 800 puntos. Primero se sueltan documentos y artículos con una sola cita; los asuntos nunca se pierden. Se dice cuántos elementos se ocultaron.
  - Hasta 20 citas por respuesta o propuesta, y 10 contrapartes por asunto.
- El dibujo usa una simulación de fuerzas propia y determinista, sin dependencias nuevas. Se acomoda por tandas para no congelar la pantalla y se encuadra solo.
- Accesibilidad: el panel lateral permite recorrer conexiones y hallazgos con teclado. El SVG lleva una descripción.
- Una cita no afirma vigencia. Una contraparte repetida no prueba un conflicto de interés.

**Pruebas (sólo datos ficticios)**
- `tests/firm-galaxy.test.mjs`, 5 pruebas:
  - Aislamiento por despacho, propuestas rechazadas fuera y nombres de contraparte equivalentes.
  - Grafo local, determinismo y tope de 800.
  - `galaxy.firm` en el servicio real: de sólo lectura, con campos cerrados y asunto ajeno rechazado.
- `tests/firm-galaxy-ui.test.mjs`: Playwright con un despacho ficticio de 6 asuntos. Cubre filtros, hallazgos, detalle, grafo local, «Abrir asunto» y la vuelta al despacho. Las capturas están en esta carpeta.
