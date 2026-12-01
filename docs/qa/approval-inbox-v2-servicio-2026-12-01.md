# Bandeja «Por aprobar» v2: acción de servicio y adaptador de biblioteca

Rama apilada sobre la PR #42 (`pedro/approval-inbox-v1-20261201`). Sólo datos ficticios. **Sólo lectura.**

## Qué agrega

- **Acción `approval.inbox` {matterId} en `service.mjs`.**
  - Valida el asunto en el despacho y no admite campos extra.
  - Toma las filas crudas de `store.listAgentProposals` y `store.listReminders` de ese asunto y llama a `buildApprovalInbox`, con `now = plannerNow()`.
  - No escribe nada. Decidir sigue en `agent.approve`, `agent.reject` y `reminder.update`.
- **`server/approval-inbox-library.mjs`: adaptador `lookup` sobre la biblioteca pública local.**
  - Usa la misma identidad que `public-library.mjs`: `PUB-` + sha256 de `${version}:art:${article}`.
  - Sólo reconoce la edición cargada exacta. Si la versión, el artículo o la ley son distintos, la fuente queda «missing» y bloquea.
  - No ofrece `latestVersion`, porque la biblioteca guarda una edición por ley: la vigencia sigue sin verificarse.
  - Las fracciones se reconocen sólo como numerales romanos **estrictos** al inicio de línea, seguidos de `.`, `.-` o `.–`, y en **secuencia desde I**. Así no cuentan siglas como «LIC.» o «CC.», ni incisos como «C)».
- **Ajustes al núcleo de la #42, encontrados al integrarlo.**
  - `versionId` acepta `@` y `+`. Las ediciones reales tienen la forma `LEY@fecha+pdfSha16` y antes se rechazaban.
  - `dueAt` acepta la misma gramática que `reminderDueAt()`: con offset y sin segundos. Antes, un recordatorio válido podía tumbar toda la bandeja.

- **Capacidad.** La historia (decididos, hechos, descartados) ya no cuenta contra ningún tope. Con más de 200 pendientes, la bandeja muestra los 200 más urgentes y avisa en `truncated` cuántos quedan fuera.
- **Fechas.** `dueAt` y `versionDate` validan el calendario real: `2026-02-30` se rechaza.

## Revisión independiente

1. Subagente Sonnet sobre el commit `2b26dc0f`: **REVIEW_FAIL**.
   - P1: el regex de fracciones aceptaba «LIC.», «CC.» y «C)» como fracciones y las daba por verificadas.
   - P2: un asunto con historia larga, o con más de 200 pendientes, se quedaba sin bandeja.
   - P3: fechas imposibles aceptadas y pruebas incompletas.
2. Se corrigió todo y se agregaron casos negativos. La segunda ronda, sobre el HEAD nuevo, se registra en la PR.

## Evidencia

`node --test tests/approval-inbox-service.test.mjs tests/approval-inbox.test.mjs tests/agent-actions.test.mjs`: 26/26 en Linux, Node 22, con casos negativos de fracciones, calendario y capacidad.

Las pruebas cubren:
- un plazo propuesto por un agente queda bloqueado y un seguimiento queda listo;
- no aparecen pendientes del asunto B ni recordatorios ya aprobados;
- la acción no muta (las propuestas siguen pendientes) y no hace llamadas de red;
- un asunto inválido o un campo extra se rechazan;
- el adaptador reconoce la edición exacta, verifica fracciones y marca «missing» otra versión, otro artículo, otra ley, una biblioteca ausente o una que falla.

**No** se corrieron la suite completa ni la app de escritorio. Estas pruebas no están en la lista del workflow `portable-contracts-and-build`; agregarlas al CI es decisión de Santiago.

## Pendiente

- La pantalla `ApprovalInboxView.tsx`.
- Fuentes de `corpus` y `stateLibrary`: hoy sólo se consulta la biblioteca pública, y las demás quedan «missing».
- Que las propuestas de agente traigan `citations`.
