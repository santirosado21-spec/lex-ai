# Primera medición en un equipo físico de 8 GB: MacBook Air Intel

2026-12-03 · Pedro Cordero (cofundador), en su propio equipo, con Claude Code por Desktop Commander. Código de `main` @ `176d768075b2`, sin cambios. Datos sintéticos. **Mide la línea base existente; no valida el producto completo en 8 GB.**

## Resultado

En una MacBook Air Intel de 8 GB, la línea base de Rejon (servidor local, índice SQLite/FTS de 4 asuntos y 20 documentos sintéticos, e interfaz web en Chromium) tuvo un pico de RSS de árbol de **313 a 394 MiB** en tres corridas. Es menos que en la Mac de 24 GB del 9 de noviembre (520 MiB) y que en Linux x64 (1 000 MiB). La memoria libre del sistema se mantuvo entre 53 % y 55 % antes y después de cada corrida, sin limitación térmica.

| Equipo | Fecha | Node | Backend en reposo | Con índice | Backend + UI web (pico) |
|---|---|---|---:|---:|---:|
| **MacBook Air Intel i3-1000NG4, 4 hilos, 8 GiB, macOS 15.7.9 (x86_64)**, corrida 1 | 2026-12-03 | v22.23.5 | 135,0 MiB | 136,0 MiB | 312,7 MiB |
| Ídem, corrida 2 | 2026-12-03 | v22.23.5 | 134,0 MiB | 135,2 MiB | 368,7 MiB |
| Ídem, corrida 3 | 2026-12-03 | v22.23.5 | 133,9 MiB | 135,0 MiB | 393,8 MiB |
| Mac Apple Silicon, 24 GiB (referencia de [H4a](hybrid-H4a-2026-11-09.md)) | 2026-11-09 | v22.22.3 | 143,7 MiB | 147,3 MiB | 520,3 MiB |
| Linux x64 en contenedor, 2 vCPU, 7,8 GiB (control, misma revisión) | 2026-12-03 | v22.23.4 | 143,0 MiB | 143,4 MiB | 1 000,6 MiB |

Proceso medidor (`/usr/bin/time -l`, sólo el proceso de Node, sin el árbol de Chromium): 7,3–8,2 s reales, RSS máximo 143–144 MiB y huella máxima 109–111 MiB en las tres corridas.

## Reproducibilidad

- Mismo `measurementScriptSha256` (`e7de7ca6…`) y mismo `builtAssetsSha256` (`b2eead2a…`) en la Mac Intel y en Linux: el build de `main` es idéntico en las dos máquinas.
- Node portátil v22.23.5 para darwin-x64, verificado contra `SHASUMS256.txt` de nodejs.org. El sistema tiene Node 20 y no se tocó.
- Chromium de Playwright 156.0.8078.4, local a la carpeta de medición.
- Script exacto: [`preparar-y-medir.sh`](device-8gb-mac-intel-2026-12-03/preparar-y-medir.sh). JSON completos: [`baseline-1.json`](device-8gb-mac-intel-2026-12-03/baseline-1.json), [`baseline-2.json`](device-8gb-mac-intel-2026-12-03/baseline-2.json), [`baseline-3.json`](device-8gb-mac-intel-2026-12-03/baseline-3.json).
- Preparar todo (Node, `npm ci`, Chromium y build) tomó unos 2 minutos en este equipo.

## Qué NO cubre

- **No hay detector de privacidad, inferencia real ni Tauri/WKWebView nativo**: es la línea base de `measure-privacy-baseline.mjs` (inferencia simulada, Chromium headless). Los límites que declara el propio script siguen vigentes; su texto fijo «does not validate a physical 8 GB computer» se refiere a eso. Esta corrida sí ocurrió en un equipo físico de 8 GB, pero sólo para esta carga.
- El RSS de árbol puede contar páginas compartidas varias veces y perder picos breves. La comparación entre sistemas operativos es orientativa: Linux y macOS cuentan la memoria de Chromium de forma distinta.
- Equipo de uso personal, con otras aplicaciones abiertas, y con los runners de CI de Córdelius instalados pero sin tocarlos. No es una máquina limpia.
- Falta, en este orden: el detector local cuando exista candidato; el piloto r32.1 empaquetado; la app Tauri instalada; Windows (Pedro tiene una HP de 12 GB y una ASUS) y Mac Apple Silicon de 8 GB.

## Siguiente paso propuesto

Repetir con el mismo script en Windows nativo, en la HP o la ASUS de Pedro, y medir la app Tauri cuando haya un paquete para x86_64. Si Santiago define una carga más representativa (piloto r32.1 con detector), Pedro puede correrla en estos equipos.
