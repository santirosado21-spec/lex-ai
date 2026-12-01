# Citas en las propuestas del agente (fundamento verificable)

Rama apilada sobre #44. Sólo datos ficticios.

## Qué agrega

- **`agent.propose` acepta `citations` opcionales**: de 1 a 12 citas exactas (`lawId`, `articleId`, `fraction`, `versionId`, `versionDate`, `passageSha256`), con las mismas reglas que la bandeja. Campos extra, hashes inválidos, duplicados o más de 12 se rechazan con «Citas de la propuesta inválidas».
- **Almacén:** columna nueva `citations_json` en `agent_action_proposals`, agregada con `ALTER TABLE` si falta, siguiendo el patrón de `active_timers`. Las filas anteriores se leen con `citations: []`.
- **`agent.approve` revalida las citas DENTRO de su transacción** contra la biblioteca local. Si alguna ya no se verifica (texto cambiado, edición distinta, fracción no localizada), la aprobación falla y la propuesta sigue pendiente. Esto aplica también a la vía directa existente, no sólo a la bandeja.
- **Bandeja:** un plazo propuesto con cita verificada ya se puede aprobar. Con una cita que cambió, queda bloqueado.

## Evidencia

`node --test tests/agent-citations.test.mjs tests/approval-inbox-service.test.mjs tests/approval-inbox.test.mjs tests/agent-actions.test.mjs`: **33/33**. `tests/office-bridge.test.mjs`: 5/5, igual que antes del cambio.

Las pruebas cubren:
- guardar, verificar y aprobar con cita;
- fuente cambiada después de proponer: `agent.approve` directo se niega, la propuesta sigue pendiente y no se crea nada;
- citas inválidas rechazadas;
- migración de una base sin la columna.

## Límites y decisiones

- **El contrato de la bóveda** (`server/privacy/vault-dao-contract.mjs`, `proposalFields`) no incluye `citations`. Si el almacén cifrado se activa, hay que extender ese contrato en una PR aparte, porque es código de privacidad crítico. No se tocó aquí.
- **Propuestas sin citas:** no cambia nada en la vía directa. Un plazo sin cita sigue aprobable desde «Acciones propuestas»; sólo la bandeja lo bloquea. **Decisión de Santiago y Lorenzo:** exigir fuente también ahí.
- El modelo del agente todavía no sabe adjuntar citas: falta enseñárselo con la herramienta de investigación.
