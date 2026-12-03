# «Ley a la mano» v1 (2026-12-03)

**Qué es.** Un recuadro en la parte de arriba de «Biblioteca federal». Escribes el artículo como lo dirías en clase o en el despacho y abre ese artículo **exacto** de la biblioteca pública local. Muestra:
- el texto completo;
- la edición y la fecha de descarga;
- la página y el enlace a la fuente oficial;
- botones para ir al artículo anterior o al siguiente, y para copiarlo con su cita.

Esc lo cierra.

**Ejemplos que entiende** (sus pruebas están en `tests/law-quick-lookup.test.mjs`, con los 303 títulos reales del manifiesto):

| Escribes | Abre |
|---|---|
| `art. 13 penal`, `13 penal` | CPF 13 |
| `1916 civil` | CCF 1916 |
| `el 14 constitucional`, `cpeum 1` | CPEUM |
| `lft 47`, `Art 47 de la Ley Federal del Trabajo` | LFT 47 |
| `211 bis 1 cpf` | CPF 211-BIS-1 |
| `artículo 17-H del Código Fiscal de la Federación`, `art 17 h cff` | CFF 17-H |
| `art 26 quater cff` | CFF 26-QUATER |
| `170 amparo` | LAMP 170 |
| `artículo 1 de la Ley de Comercio Exterior` | LCE 1 |

La ley se reconoce por cuatro vías: el título oficial completo de cualquiera de las 303 leyes, la clave oficial de la Cámara de Diputados (`cpf`, `lft`, `lisr`…), nombres cortos y, sólo junto a un número, palabras genéricas («penal», «civil», «constitucional», «amparo», «laboral», «fiscal», «comercio»).

**No adivina**
- Sin ley, pide la ley.
- Un código local que no está cargado («penal de la CDMX») se dice claramente y **no** se sustituye por el federal.
- Una cifra dentro de una frase («plazo de 300 días») no se toma como artículo.

**Correcciones tras la revisión independiente de `28260a8c` (FAIL, dos P1)**
- **P1.** Se reconocen los 32 estados y sus abreviaturas (incluidas «nl», «edomex», «d.f.», «cd. mx» y «dist federal»), y también las constituciones locales. Todos dan «código local no cargado» y nunca la ley federal.
- **P1.** «Procedimientos civiles» y «procesal civil» sin precisar dan «varios códigos con ese nombre»; ya no caen al Código Civil Federal.
- **P2.** Conjunciones, rangos y varios artículos («17 a 20», «14 y 16», «13 cpf y 14 cff») dan «pediste varios artículos». Un número de más de 6 cifras ya no se trunca. «17-A» con guion se conserva.
- **P3.** Anterior y siguiente se limitan a la misma edición. Esc no cierra el artículo si estás en un diálogo, y descarta la respuesta en vuelo. «Copiar con cita» incluye la URL oficial y «Vigencia no verificada».

**Origen.** Retoma la idea del buscador de «ley vigente» de Córdelius (su pestañita para clase). El código se escribió desde cero sobre la biblioteca pública de Rejon. No hay red, no escribe nada y no usa modelo.

**Cambios**
- `server/law-quick-lookup.mjs`: núcleo puro.
- `server/public-library.mjs`: `articleNeighbors`, el artículo anterior y el siguiente de la misma ley en el orden del índice; es de sólo lectura.
- `server/main.mjs`: acción `library.article`, autenticada y con campos cerrados.
- `src/LawQuickLookup.tsx`, dentro de `PublicLibrary`.

**Pruebas**
- Unitarias y una biblioteca **real** construida con el mismo pipeline SQLite, con textos ficticios.
- La API HTTP: autenticación, campos cerrados y 400 ante entradas inválidas.
- Playwright, con la captura de esta carpeta.

**Límites**
- Sólo la biblioteca **federal** cargada: los códigos estatales y de la CDMX aún no están en la biblioteca principal.
- Anterior y siguiente siguen el orden del índice, que es el orden del corpus.
- «Edición» no es vigencia.
