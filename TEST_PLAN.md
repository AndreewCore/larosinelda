# Plan de pruebas

## Niveles
| Nivel | Herramienta | Alcance | Comando |
|-------|-------------|---------|---------|
| Unitarias | Vitest (`unit`) | Núcleo funcional: dinero, precios/IVA, descuentos, recetas, estrategias de pago, estados, políticas de rol. | `pnpm test` |
| Integración | Vitest (`integration`) | Casos de uso + repositorios Drizzle contra libSQL real (archivo temporal, migraciones aplicadas): transacciones, rollback, idempotencia, numeración. | `pnpm test:int` |
| E2E | Playwright (desktop + Pixel 7) | Flujos críticos sobre build de producción con BD sembrada. | `pnpm e2e` |
| Estático | ESLint + `tsc --noEmit` (strict) | Todo el código. | `pnpm lint`, `pnpm typecheck` |

`pnpm check` ejecuta lint + typecheck + unitarias + integración.

## Flujos E2E críticos (objetivo)
1. Login por rol; cajero bloqueado en catálogo/inventario (UI y API 403).
2. Venta completa en efectivo → factura → stock descontado → panel actualizado.
3. Tarjeta rechazada → intento guardado; sin venta, factura ni cambio de stock.
4. Doble envío con la misma clave de idempotencia → una sola venta.
5. Stock insuficiente → venta bloqueada.
6. Anular factura con motivo → stock devuelto.
7. Cambio de precio en el panel → visible en POS y sitio público.

## Registro de ejecuciones
| Fecha | Fase | Comando | Resultado |
|-------|------|---------|-----------|
| 2026-12-11 | 0 | `pnpm lint` | ✅ sin errores |
| 2026-12-11 | 0 | `pnpm typecheck` | ✅ sin errores |
| 2026-12-11 | 0 | `pnpm test` | ✅ 1/1 (smoke de tooling) |
| 2026-12-11 | 0 | `pnpm e2e` | ✅ 2/2 (home en desktop y mobile, build de producción) |
