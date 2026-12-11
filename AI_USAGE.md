# Uso de herramientas de IA

Requerido por las bases (README y pitch, sección 3:20–4:00). El participante responde por el
funcionamiento, el despliegue y el cumplimiento de las bases.

## Herramientas
- **Claude Code** (CLI, modelo Claude Opus) como asistente de ingeniería: lectura de las bases, diseño de
  arquitectura, scaffolding, implementación, pruebas y documentación.

## Cómo se usó
| Fase | Tarea asistida | Verificación humana / automática |
|------|----------------|----------------------------------|
| 0 | Lectura de las bases oficiales; plan por fases; verificación de versiones estables; scaffolding (create-next-app, shadcn); configuración de Vitest/Playwright/Drizzle; documentación base. | Lint, typecheck, prueba unitaria y e2e de humo ejecutadas; plan aprobado por el participante. |
| 0 | Tres rondas de revisión técnica del plan dirigidas por el participante: ciclo de vida del intento de pago, idempotencia con `checkout_operations`, fencing por `generation` (incluida la inserción del intento), revalidación de versiones dentro de la transacción, ledger de inventario con orden monótono, reversiones trazables, límites de ejecución en Vercel, semántica de pago simulado y tarjetas ficticias. La IA verificó leyendo el código instalado de Drizzle y `@libsql/client` el modo real de transacción (`BEGIN IMMEDIATE`) en lugar de asumirlo. | Cada corrección fue propuesta o exigida por el participante y aprobada antes de documentarse. |
| 1 | Identidad visual (tokens de los 7 HEX, prueba de contraste, `BrandLogo`); núcleo (`Money`, `Result`, errores, HTTP con Zod); esquema Drizzle completo con `CHECK`/`UNIQUE`/FK y triggers append-only; UoW y `withWriteRetry`; auth (scrypt, sesiones opacas, DAL, `proxy.ts`); páginas /login, /admin, /pos; seed; pruebas unitarias, de integración y e2e. La IA investigó con sondas el defecto de `@libsql/client` con `SQLITE_BUSY` (upstream #352, #361) y propuso alternativas; el participante eligió el mutex por archivo (D-019) y fijó sus requisitos (cobertura de toda escritura, reinicio en vez de reintento, aislamiento de bases, investigación de WAL). | Lint, typecheck, unitarias, integración, build y e2e ejecutados (TEST_PLAN); commits por subpaso revisados por el participante. |

## Reglas que se siguieron
- No se declara una prueba como aprobada sin ejecutarla.
- No se desactivan pruebas para ocultar errores.
- Los secretos nunca pasan por la IA ni se suben al repositorio.
- Ninguna operación de Git (rama, commit, push, PR) sin autorización explícita del participante.
