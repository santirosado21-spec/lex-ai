# Bandeja «Por aprobar» v1 — núcleo puro (Packet A)

Autor: Pedro Cordero (cofundador), con Claude Code. Base: `main` @ `176d768075b2`. Datos: sólo ficticios. Estado: **candidato para revisión de Santiago; no conectado al servicio ni a la UI**.

## Qué es

`server/approval-inbox.mjs` junta en una vista por asunto las propuestas de agente pendientes (`agent.propose`) y los recordatorios propuestos. Para cada pendiente muestra sus fuentes jurídicas: instrumento, artículo, fracción, versión, fecha y hash del pasaje. Las comprueba contra la biblioteca local que se le inyecta (`lookup`, `latestVersion`).

No sustituye ni relaja `agent.approve`; el servicio sigue revalidando dentro de su transacción. El módulo sólo decide si la vista puede **ofrecer** «Aprobar», y fija una huella que invalida la decisión si el pendiente o sus fuentes cambiaron.

## Reglas

| Regla | Resultado |
|---|---|
| Pendiente de otro despacho o asunto | Error `foreign_scope` (no se filtra en silencio) |
| Plazo (`kind: deadline`) o pendiente con citas sin fuente verificable | No aprobable |
| Hash del pasaje distinto (`changed`) o fuente inexistente en la biblioteca (`missing`) | No aprobable |
| Versión posterior del mismo instrumento (`superseded`) | No aprobable hasta confirmar vigencia. Es un aviso por versión disponible, **no** una determinación jurídica de vigencia |
| Vencido o ya decidido | No aprobable; aprobado, rechazado y vencido son terminales |
| Cambia el pendiente o sus fuentes | Cambia la huella; una decisión con huella vieja es `stale` |
| Citas con campos extra, hashes o ids inválidos, duplicados, más de 200 pendientes | Falla cerrado |

Origen del diseño: la bandeja de aprobación de Córdelius (reductor puro, rechazos terminales, sólo lo aprobado habilita actuar). Se reutilizó la idea, no el código.

## Evidencia

- `node --test tests/approval-inbox.test.mjs`: 14/14 en Linux, Node 22.23.4, el 1 de diciembre de 2026 (11 originales + 3 de los hallazgos P2 y P3 de la primera revisión independiente).
- Las pruebas cubren aislamiento, plazo sin fuente, changed/missing/superseded, vencimiento, huella stale, determinismo, terminales, que `decide` no muta, entradas inválidas, orden y cero llamadas a `fetch`.
- No se corrió la suite completa, ni build, ni la prueba de la app de escritorio.

## Revisión independiente

1. Revisor: subagente distinto del autor, sobre los sha256 `dd5fc94f…` (módulo) y `ff6dc30f…` (pruebas). Veredicto: **REVIEW_FAIL**, con 2 P2 y 6 P3.
   - P2-1: un plazo propuesto por un agente se podía aprobar sin fuente.
   - P2-2: la huella no cubría la nota, la regla, el origen, los argumentos ni el título completo.
   - P3: fracción no verificada, versión posterior sin fecha, errores no controlados, `dueAt` sin validar, orden de fechas por texto y tope de capacidad.
2. Se corrigieron todos y se añadieron 3 pruebas. La segunda revisión, sobre el HEAD del commit, se registra aparte.

## Límites y decisiones pendientes

- Las propuestas de agente reales todavía no traen `citations`. Hoy sólo `reminder.create` con `kind: deadline` cuenta como afirmación jurídica sin citas. **Decisión de Santiago y Lorenzo:** qué otras acciones deben exigir fuente.
- `decide` debe recibir una vista reconstruida por el servidor, nunca la que devuelve el cliente.
- La huella cubre el registro completo del pendiente; `argsHash` se recalcula a partir de `args` y, si no coincide, el pendiente se rechaza.
- Con esta regla, los plazos actuales del planificador aparecerían bloqueados hasta que se les adjunte fundamento. Es intencional, pero hay que confirmarlo.
- Para vencer, el núcleo usa `expiresAt <= ahora`; el servicio usa `>`. En el instante exacto, la bandeja es más conservadora que el servicio.
- Siguiente corte, separado: un endpoint de sólo lectura `approval.inbox` en `service.mjs`, la vista `ApprovalInboxView.tsx` y el adaptador `lookup` sobre la biblioteca local. Requiere revisión independiente en el HEAD exacto.
- Sin red, proveedores, bóveda ni datos de clientes. No se editaron LOG ni STATE, para no generar conflictos; los actualiza el integrador.
