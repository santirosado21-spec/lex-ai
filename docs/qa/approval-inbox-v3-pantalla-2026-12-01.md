# Bandeja «Por aprobar» v3: pantalla y decisión con huella

Rama apilada sobre #43. Sólo datos ficticios.

## Qué agrega

- **`approval.decide`** {matterId, kind, itemId, action: approve|reject, fingerprint} en `service.mjs`.
  - **Reconstruye** la bandeja en el servidor y exige la huella que vio el abogado (`stale` si el pendiente cambió).
  - Bloquea la aprobación sin fuente verificable. Rechazar sí se permite.
  - Después delega en las acciones existentes (`agent.approve`, `agent.reject`, `reminder.update`), que revalidan en su propia transacción.
  - No agrega una ruta de escritura nueva: sólo envuelve las que ya existen.
- **`src/ApprovalInboxView.tsx`** y la entrada «Por aprobar» en «Herramientas jurídicas» de `App.tsx`.
  - Cada pendiente muestra sus fuentes (ley, artículo, fracción, versión y estado) y los motivos de bloqueo.
  - «Aprobar» queda deshabilitado si `canApprove` es falso.
  - Avisa cuando hay más de 200 pendientes.
  - Aclara que «verificada» no significa vigente.
- Ajuste al núcleo: los pendientes del agente muestran `args.title` como título y la acción técnica aparte, en `action`.

## Evidencia

- `node --test tests/approval-inbox-ui.test.mjs tests/approval-inbox-service.test.mjs tests/approval-inbox.test.mjs tests/agent-actions.test.mjs`: **30/30** en Linux, Node 22, con Chromium headless.
  - UI: render con fuentes y bloqueos, «Aprobar» deshabilitado si está bloqueado, envío de la huella vista y recarga tras decidir, cero errores de página.
  - Servicio: huella vieja, plazo sin fuente, acción inválida, otro asunto y campos extra se rechazan sin mutar; aprobar crea el recordatorio; repetir falla cerrado; rechazar un plazo bloqueado funciona; recordatorios del planificador se aprueban o descartan.
- `tsc --noEmit` y `vite build` OK.
- No se corrieron la suite completa ni la app Tauri.

## Revisión independiente

1. Subagente Sonnet sobre `ef156f07`: **REVIEW_PASS**, sin P1, con estos hallazgos:
   - P2: con aprobar y rechazar simultáneos sobre un `document.import`, el servicio respondía `decision:'approved'` aunque el resultado real fuera `rejected`.
   - P3: un error al recargar se tragaba en silencio; los botones no tenían un nombre accesible por pendiente; faltaban pruebas de rechazo y de error.
2. Corregido en el HEAD siguiente:
   - `approval.decide` exige que el resultado delegado coincida con la decisión y, si no, informa que otra decisión ganó;
   - la pantalla muestra el error de recarga;
   - los botones llevan `aria-label` con el título y `aria-describedby` con los motivos de bloqueo;
   - hay una prueba de UI de rechazo con error de servidor.

## Límites

- Entre la comprobación de la huella y la acción delegada hay una ventana fuera de una sola transacción. La acción delegada revalida estado y vencimiento, pero no la huella.
- Pospuesto, diferir y pedir más investigación no tienen almacenamiento: esta versión sólo aprueba o rechaza.
- Las propuestas del agente todavía no traen `citations`.
