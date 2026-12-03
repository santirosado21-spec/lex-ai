# Galaxia del despacho v1 (2026-12-03)

**Qué es.** Un mapa de todo el despacho al estilo de la «vista de grafo» de Obsidian. Muestra los asuntos, sus documentos, las leyes y artículos citados (en respuestas fundadas y en propuestas del agente pendientes o aprobadas), las contrapartes y los plazos, y cómo se conectan. Al tocar un punto se ven sus conexiones. «Grafo local» muestra un asunto con lo suyo y con los **otros asuntos que comparten** con él un artículo o una contraparte.

**Hallazgos automáticos** (se calculan sobre todo el despacho, también en el grafo local):
- **Contrapartes en varios asuntos.** Usa **la misma regla que la página de Conflictos** (`normalizePartyName`), así que reconoce la misma contraparte aunque esté escrita distinto («Inmobiliaria Ficticia, S.A. de C.V.» y «INMOBILIARIA FICTICIA SA»). Es una **señal para revisar conflictos**, no un dictamen. Si no hay coincidencias, también lo dice: «esto no descarta conflictos».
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
  - Hasta 800 puntos. Primero se sueltan documentos y artículos con una sola cita, y los asuntos al final: sólo se perderían con más de 800 asuntos. Siempre se dice cuántos elementos se ocultaron.
  - Hasta 20 citas por respuesta o propuesta, y 10 contrapartes por asunto.
- El dibujo usa una simulación de fuerzas propia y determinista, sin dependencias nuevas. Se acomoda por tandas para no congelar la pantalla y se encuadra solo.
- Accesibilidad: «Todos los elementos», en el panel lateral, lista con teclado cada punto visible, agrupado y filtrado por la búsqueda. Desde ahí se abre cualquier punto, también su grafo local y el asunto. El SVG lleva una descripción. Un hallazgo que no está en el mapa actual se muestra sin enlace.
- Una cita no afirma vigencia. Una contraparte repetida no prueba un conflicto de interés.

**Pruebas (sólo datos ficticios)**
- `tests/firm-galaxy.test.mjs`, 5 pruebas:
  - Aislamiento por despacho, propuestas rechazadas fuera y nombres de contraparte equivalentes.
  - Grafo local, determinismo y tope de 800.
  - `galaxy.firm` en el servicio real: de sólo lectura, con campos cerrados y asunto ajeno rechazado.
- `tests/firm-galaxy-ui.test.mjs`: Playwright con un despacho ficticio de 6 asuntos. Cubre filtros, hallazgos, detalle, grafo local, «Abrir asunto» y la vuelta al despacho. Las capturas están en esta carpeta.

**Revisión independiente de `70698e07`:** PASS con un P1 y varios P2, ya corregidos en el HEAD siguiente:
- **P1.** Faltaba un recorrido por teclado hasta cada punto. Se agregó la lista «Todos los elementos».
- **P2.** La regla de contrapartes era distinta a la de Conflictos; ahora es la misma.
- **P2.** La sección de contrapartes estaba oculta cuando no había coincidencias, y eso podía leerse como «sin conflicto». Ahora se muestra siempre con su aviso.
- **P2.** Una respuesta vieja de un grafo local podía pisar una más reciente. Ahora sólo cuenta la última petición.
- **P2.** La afirmación «los asuntos nunca se pierden» no era exacta. Se corrigió.
- **P3.** Los hallazgos que no están en el mapa ya no dejan el detalle en blanco. El peso ya no se infla con aristas repetidas. La rueda acerca el mapa sin desplazar la página.
