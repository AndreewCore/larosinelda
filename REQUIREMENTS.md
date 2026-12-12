# Requisitos — La Rosinelda (VibeThon 2026)

Fuente: «VibeThon 2026 – Bases Oficiales» (IEEE Computer Society UTN SBC) + decisiones técnicas aprobadas
(ver [DECISIONS.md](DECISIONS.md)).

Estado: ⬜ pendiente · 🟨 en progreso · ✅ cumplido (con la prueba que lo demuestra).

## Módulos obligatorios (bases, sección 3)

| ID | Módulo | Requisito | Se debe demostrar | Fase | Estado |
|----|--------|-----------|-------------------|------|--------|
| M1 | Catálogo | Sabores, conos, copas, toppings y bebidas con precio, categoría, imagen y estado activo/inactivo. Crear, editar y desactivar. | Un cambio de precio se refleja de inmediato en el POS. | 2 | ✅ CRUD, desactivación sin borrado y lecturas sin caché (`catalog.test.ts` integración y unitaria, `e2e/catalog.spec.ts`: precio editado visible en panel y caja al recargar); seed real de 9 categorías y 37 productos (D-021) |
| M2 | Punto de venta | Pedido con productos y cantidades, descuentos, subtotal, IVA y total. | Totales correctos al centavo. | 4 | ✅ carrito con cantidades, descuento por pedido (% o $) repartido en las líneas, subtotal, IVA y total al centavo con `quoteOrder` (`sales-domain.test.ts`, `checkout.test.ts`, `e2e/pos.spec.ts`) |
| M3 | Pago simulado | Efectivo (vuelto), tarjeta (aprobado/rechazado por regla de prueba), transferencia (referencia). Cada intento se guarda con su estado. | Pago aprobado cierra la venta; rechazado no. | 4 | ✅ efectivo con vuelto, tarjeta de prueba aprobada/rechazada por selector de tarjetas ficticias y transferencia con referencia; cada intento queda en `payment_attempts` con su estado (`sales-domain.test.ts`, `checkout.test.ts`, `e2e/pos.spec.ts`) |
| M4 | Facturación | Número secuencial, cliente o «Consumidor final», detalle, subtotal, IVA, total, forma de pago. Consultar, imprimir, anular con motivo. | No se repiten números. Anular devuelve stock. | 5 | ✅ consulta con filtros (fecha, estado, forma de pago, número) y detalle leídos de los snapshots; ticket de 80 mm con `@media print`; anulación con motivo validado por Zod en una transacción que devuelve el stock; los números siguen consecutivos y sin repetirse tras anular y volver a vender (`billing.test.ts` unitaria e integración, `e2e/invoices.spec.ts`: vender → factura → imprimir → anular → el stock sube en el historial; D-029) |
| M5 | Inventario | Insumos con stock actual y mínimo, ingreso, salida automática por venta, alerta de stock bajo, historial. Receta por producto. | Cada venta descuenta insumos de su receta. Sin stock no se vende. | 3, 4 | ✅ insumos, ingresos, historial append-only, alertas y recetas (fase 3); cada venta descuenta su receta con `consumeRecipe()` dentro de la transacción del checkout (un `SALE_OUT` por insumo enlazado al ítem) y sin stock no hay venta (`checkout.test.ts`: venta, sin stock antes y dentro de la transacción, 15 ventas concurrentes con 12 en stock; `e2e/pos.spec.ts`: el stock baja en el historial del insumo) |
| M6 | Panel | Ventas del día, más vendidos, insumos con stock bajo, total por forma de pago. | Cifras coinciden con ventas registradas. | 6 | ⬜ |
| M7 | Acceso por rol | Login; administrador (total) y cajero (vender y consultar). | Cajero no edita catálogo, precios ni inventario. | 1 | 🟨 login, sesiones y `can()` (`policy.test.ts`, `auth.test.ts`, `e2e/auth.spec.ts`); catálogo, precios e IVA: cajero con «Acceso denegado» en la UI y 403 sin escribir nada (`catalog.test.ts`, `e2e/catalog.spec.ts`); inventario y recetas igual (`inventory.test.ts`, `e2e/inventory.spec.ts`); facturas: el cajero consulta e imprime, pero anular le da 403 sin escribir y no ve el formulario (`billing.test.ts`, `e2e/invoices.spec.ts`) |
| M8 | Sitio promocional | Página pública: presentación, catálogo, promociones, contacto. | Cambio en el panel aparece en el sitio. | 7 | ⬜ |

## Reglas de las bases

| ID | Regla | Fase | Estado |
|----|-------|------|--------|
| R1 | Todo dato operativo proviene de Turso; nada comercial hardcodeado ni pantallas simuladas. | todas | 🟨 |
| R2 | Una venta se guarda completa o no se guarda (venta + detalle + pago aprobado + factura + descuento de insumos + movimientos en una transacción; rollback ante fallo). | 4 | ✅ venta, ítems, ledger, factura, intento `APPROVED` y operación `COMPLETED` en un `BEGIN IMMEDIATE`; fallo inyectado tras los ítems, tras el ledger o tras la factura → cero filas nuevas, stock y numeración intactos (`checkout.test.ts`). Aplicada a la anulación (fase 5): factura, venta y `VOID_RETURN` en un solo `uow.write()`; fallo inyectado tras anular la factura, tras anular la venta o tras la primera devolución → ningún cambio (`billing.test.ts`) |
| R3 | Pago rechazado conserva su intento y estado; no crea venta, factura ni descuento. | 4 | ✅ tarjeta rechazada → intento `REJECTED`, operación `REJECTED` 402, sin venta, factura ni movimientos (`checkout.test.ts`, `e2e/pos.spec.ts`) |
| R4 | Dinero en centavos (enteros). | 1 | ✅ `Money` (`money.test.ts`) y columnas `*_cents` enteras con `CHECK` (`schema-constraints.test.ts`) |
| R5 | IVA configurable, 15 % por defecto. | 2 | ✅ `/admin/ajustes` + `PUT /api/settings` por la UoW con versión (`iva.test.ts`, `catalog.test.ts`, `e2e/catalog.spec.ts`) |
| R6 | Imágenes del catálogo y del sitio en Vercel Blob. | 2, 3 | ✅ puerto `ImageStorage` con `VercelBlobStorage`, `LocalDevStorage` y `FakeImageStorage`; subida validada por bytes y tamaño; arranque en producción sin token falla (`images.test.ts`, `catalog.test.ts`, D-022). Verificado contra el almacén real (2026-12-11, base aparte `data/blob-check.db`): el seed subió 21 fotos y las 21 `image_url` apuntan a `*.public.blob.vercel-storage.com/catalog/seed/…`; una segunda ejecución no subió nada y el almacén tiene 21 objetos bajo `catalog/seed/`, sin sufijos aleatorios ni duplicados; una subida desde el panel con `pnpm build && pnpm start` quedó en `…/catalog/uploads/…` y la foto se mostró. Fotos del sitio público: fase 7 |
| R7 | Sin pasarela real, sin SRI, sin APIs externas; RUC/cédulas ficticios; no se piden ni guardan datos reales de tarjetas ni de personas. | todas | 🟨 |
| R8 | Tokens solo en variables de entorno, nunca en el repo. | 0 | ✅ `.env*` ignorado; `.env.example` sin valores |
| R9 | Seed: catálogo, insumos, recetas, usuarios. Credenciales en README. | 1–3, 9 | 🟨 usuarios demo, ajustes (IVA 15 %), secuencia de facturas, catálogo con fotos reales, 32 insumos con su stock inicial (movimientos `INITIAL`) y recetas de los 37 productos, en una transacción idempotente (`seed.test.ts`, `seed-inventory.test.ts`; cantidades de demostración, D-024). Falta publicar las credenciales de la demo en el README (fase 9) |
| R10 | Responsive celular y computador. | 8 | ⬜ |
| R11 | Vibe Pack: logo SVG + paleta oficial como base del diseño; micro-interacción implementada. Las bases hablan de 3 HEX; la guía del cliente fija 7 (D-018). | 0, 8 | 🟨 logo, 7 tokens y Open Sans aplicados (`brand-contrast.test.ts`); micro-interacción pendiente (fase 8) |

## Reglas técnicas aprobadas

| ID | Regla | Fase | Estado |
|----|-------|------|--------|
| T1 | Sin borrado físico de ventas, facturas, intentos de pago ni movimientos (triggers `BEFORE DELETE`; movimientos además sin `UPDATE`). | 1 | ✅ `drizzle/0001_append_only_triggers.sql` (`schema-constraints.test.ts`) |
| T2 | Protección en frontend y backend: `proxy.ts` solo redirige; cada Route Handler y página admin valida sesión y rol. | 1 | ✅ DAL + meta-prueba `route-guards.test.ts` (recorre todas las `route.ts` de `src/app` desde la fase 3); 401/403 en `auth.test.ts`; redirecciones en `e2e/auth.spec.ts` |
| T3 | Validación (Zod) y manejo de errores tipados en toda modificación. | todas | 🟨 login, catálogo, imágenes, ajustes, insumos, ingresos, recetas, checkout y anulación (motivo de 10–300 caracteres, cuerpo estricto, 409 `INVOICE_ALREADY_VOIDED`) (`catalog.test.ts`, `iva.test.ts`, `inventory.test.ts`, `checkout-dto.test.ts`, `billing.test.ts`, `http.test.ts`) |
| T4 | Ciclo del intento de pago: `PENDING` antes de simular → `REJECTED` / `APPROVED` (solo con venta confirmada) / `CHECKOUT_FAILED`. Decisión simulada separada del resultado final. | 4 | ✅ `PENDING` antes de simular → `REJECTED` / `APPROVED` (con venta) / `CHECKOUT_FAILED`, transiciones guardadas en SQL (`checkout.test.ts`, `sales-domain.test.ts`) |
| T5 | La inserción del intento `PENDING` verifica atómicamente la propiedad de la operación (`INSERT … SELECT … WHERE state='PROCESSING' AND generation=?`, exactamente 1 fila). Sin propiedad no se crea el intento. | 4 | ✅ `INSERT … SELECT` guardado por estado y `generation`; sin propiedad no se crea intento (`checkout.test.ts`) |
| T6 | Idempotencia con `checkout_operations`: clave única, hash SHA-256 de la petición normalizada, estado explícito, resultado terminal persistido, replay sin re-ejecución, clave reutilizada con otro payload → 422. | 4 | ✅ clave única, SHA-256 de la petición normalizada, replay idéntico con `Idempotent-Replayed`, 422 `IDEMPOTENCY_KEY_REUSED`, doble toque → una venta (`checkout.test.ts`, `e2e/pos.spec.ts`) |
| T7 | Fencing: toda escritura sobre una operación verifica `generation`; una petición obsoleta nunca completa una operación recuperada por otra. | 4 | ✅ fence al inicio y al final de la transacción; una petición recuperada por otra no escribe nada (`checkout.test.ts`) |
| T8 | Recuperación de operaciones `PROCESSING` con lease vencido: sin re-ejecución automática; se cierran como `FAILED/INTERRUPTED`. Lease > `maxDuration` + margen. | 4 | ✅ toma de control con `generation + 1` y cierre `FAILED/INTERRUPTED` sin re-ejecutar; lease vigente → 409 `IN_PROGRESS` + `Retry-After`; `LEASE_MS` ≥ (`maxDuration` + margen)·1000 (`checkout.test.ts`, `limits.test.ts`) |
| T9 | Revalidación dentro de la transacción: versiones de productos (precio, activo, receta) e IVA; la venta usa solo valores leídos en la transacción. | 4 | ✅ versiones de producto e IVA releídas en la transacción → `CATALOG_CHANGED` con rollback (`checkout.test.ts`) |
| T10 | Ledger de inventario: todo cambio de `stock_qty` (seed inicial, ingreso, ajuste, venta, anulación) registra su movimiento en la misma transacción. Orden monótono por insumo (`supply_seq`). | 1, 3–5 | 🟨 `InventoryLedger` (único escritor de `stock_qty`) para `INITIAL`, `IN` y `SALE_OUT`, con `supply_seq` tomado en el mismo `UPDATE`; `assertLedgerConsistent` tras cada prueba de inventario; rollback con fallo inyectado (`inventory.test.ts`, `seed.test.ts`). `SALE_OUT` desde el checkout (`checkout.test.ts`); `VOID_RETURN` desde la anulación, en la misma transacción que factura y venta, con rollback total ante un fallo inyectado en cada paso (`billing.test.ts`); `ADJUST` fuera del alcance base (D-024) |
| T11 | Reversiones: cada `VOID_RETURN` referencia su `SALE_OUT` (único) y devuelve la cantidad registrada, nunca la receta actual. | 5 | ✅ `InventoryLedger.reverse()` copia insumo, venta, ítem y cantidad del `SALE_OUT` con `reverses_movement_id` único; con la receta duplicada después de la venta se devuelve lo registrado; una segunda reversión falla por `UNIQUE`; 5 anulaciones concurrentes → una gana; `assertLedgerConsistent` verifica cada reversión (`billing.test.ts`) |
| T12 | Snapshots históricos: `sale_items` congela nombre, categoría, precio y versión del producto; factura congela cliente y totales. | 4 | ✅ `sale_items` congela nombre, categoría, precio y versión; la factura congela cliente y totales (`checkout.test.ts`) |
| T13 | Semántica de pago: una aprobación simulada no es un cobro; un fallo posterior no se describe como reembolso ni reverso. | 4 | ✅ mensajes «aprobado por el simulador», «no se realizó ningún cobro»; nunca reembolso ni reverso (`checkout.test.ts`, `e2e/pos.spec.ts`) |
| T14 | Tarjeta de prueba: selector explícito de tarjetas ficticias; no se solicitan números ni últimos 4 dígitos reales. | 4 | ✅ selector de tres tarjetas demo; el DTO rechaza cualquier número de tarjeta (`checkout-dto.test.ts`, `sales-domain.test.ts`) |

## Entregables (bases, sección 6)

| ID | Entregable | Estado |
|----|-----------|--------|
| E1 | Repo público GitHub con commits progresivos (`AndreewCore/larosinelda`) | 🟨 repo creado, sin push |
| E2 | README: stack, uso de IA, mapa de BD, instrucciones de prueba, credenciales demo | ⬜ |
| E3 | URL de producción en Vercel sobre Turso | ⬜ |
| E4 | Pitch YouTube 2:00–4:00 grabado sobre producción (responsabilidad del participante) | ⬜ |
