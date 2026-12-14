# Plan de pruebas

## Niveles
| Nivel | Herramienta | Alcance | Comando |
|-------|-------------|---------|---------|
| Unitarias | Vitest (`unit`) | Núcleo funcional: dinero, precios/IVA, descuentos, recetas, estrategias de pago, máquinas de estado, políticas de rol, normalización/hash, límites. | `pnpm test` |
| Integración | Vitest (`integration`) | Casos de uso + repositorios Drizzle contra libSQL real (archivo temporal, migraciones reales): transacciones, rollback, idempotencia, fencing, ledger, autorización. | `pnpm test:int` |
| E2E | Playwright (desktop + Pixel 7) | Flujos críticos sobre build de producción con BD sembrada. | `pnpm e2e` |
| Estático | ESLint + `tsc --noEmit` (strict) | Todo el código. | `pnpm lint`, `pnpm typecheck` |

Reglas: nunca se declara una prueba aprobada sin ejecutarla; no se desactivan ni debilitan pruebas.
Las pruebas de concurrencia usan archivo temporal (con `:memory:` el cliente tiene una sola conexión).
`assertLedgerConsistent(db)` se ejecuta tras **cada** prueba de integración que toque inventario.

E2E en local: Playwright prepara su propia base `data/e2e.db` (migraciones + seed idempotente,
`pnpm e2e:db`) antes del build; nunca usa la base de desarrollo (D-019).

`pnpm test:int` usa `--passWithNoTests` (solo en ese script): en Vitest 5 esa opción es global y no se admite
dentro de un proyecto de `vitest.config.mts`. Mientras no haya pruebas de integración (fase 0) termina con
exit 0; `pnpm test` y `pnpm test:all` conservan el comportamiento estricto. El CI ejecuta lint, typecheck,
`pnpm test:all` y `pnpm build` (e2e aún no).

## Unitarias
- `PricingService`: al centavo, descuentos `PERCENT`/`AMOUNT`, IVA 0/12/15 %, redondeo half-up.
- Estrategias: efectivo (vuelto, monto insuficiente), tarjetas demo (`DEMO_APPROVED` aprueba, `DEMO_DECLINED_*`
  rechazan, id desconocido → error de validación), transferencia (formato de referencia).
- Máquinas de estado (transiciones válidas e inválidas); `can(role, action)`; `formatInvoiceNumber`;
  clasificación de errores reintentables.
- Normalización/hash: tabla de equivalentes (orden de líneas, líneas duplicadas fusionadas, espacios/mayúsculas
  en referencia, descuento ausente vs 0) → mismo hash; tabla de diferencias (cantidad, producto, tipo/valor de
  descuento, cliente, método, monto entregado, `testCardId`, referencia, total esperado, cajero) → hash distinto;
  200 permutaciones/divisiones aleatorias de líneas → hash idéntico.
- Límites: `LEASE_MS ≥ (maxDuration + margen)·1000` y `maxDuration` exportado por las rutas = constante.

## Integración
1. Checkouts concurrentes con la misma clave (×5) → 1 venta, 1 factura, 1 juego de movimientos.
2. Misma clave con otro payload → 422; misma clave por otro cajero → 422.
3. Replay de `COMPLETED`, `REJECTED` y `FAILED` → resultado idéntico, conteos de filas sin cambio.
4. Tarjeta demo rechazada → intento `REJECTED`; sin venta, factura, stock ni movimientos.
5. Aprobada + stock agotado entre pre-check y transacción → `CHECKOUT_FAILED/INSUFFICIENT_STOCK`; nada más.
6. Datos obsoletos (pausa tras la cotización con `CheckoutHooks`; cambiar precio / activo / receta / IVA) →
   `CHECKOUT_FAILED/CATALOG_CHANGED`, nada persistido. Control sin cambios → venta con valores idénticos a los
   re-leídos.
7. `expectedTotalCents` desactualizado → 409 `PRICE_CHANGED`, sin intento.
8. **Carrera en la inserción del intento**: A se pausa justo antes de insertar el intento `PENDING`; se vence el
   lease; B recupera (generación 2, `FAILED/INTERRUPTED`); A reanuda → el `INSERT … SELECT` inserta 0 filas,
   A devuelve el resultado terminal de B. Verificar: **ningún intento `PENDING` huérfano**, ningún intento con
   `operation_generation = 1`, 0 ventas.
9. **Fencing en la transacción**: A se pausa antes de su transacción; B recupera; A reanuda → `LeaseLostError`,
   rollback, 0 ventas, A devuelve el resultado de B. Variante: A dentro de la transacción (bloqueo tomado), B
   intenta tomar control → espera/BUSY → A confirma → B ve `COMPLETED` (replay). Variante: A lento sin toma de
   control → completa.
10. Fallo inyectado tras insertar la factura → rollback total; intento `CHECKOUT_FAILED/DB_ERROR`.
11. `COMMIT` ambiguo → la verificación previa al reintento encuentra la venta; no duplica.
12. `SQLITE_BUSY`: en transporte remoto (HTTP/WS) → reintento exitoso al liberarse, falla tras 3 intentos si no;
    errores de negocio sin reintento (verificación contra `sqld`/`turso dev` antes de la fase 4). En `file:` local
    (D-019): escrituras del mismo proceso serializadas por el mutex, sin BUSY; BUSY de otro proceso → cliente en
    «requiere reinicio», sin reintento (`local-write-lock`, `local-write-cross-process`,
    `reader-blocked-commit`).
13. Dos checkouts por la última unidad → uno gana, stock nunca < 0. Números de factura concurrentes únicos y
    sin huecos.
14. `PROCESSING` atascado (transacción abandonada) → 409 con lease vigente; luego recuperación.
15. Anulación: cantidades exactas aunque cambie la receta; doble anulación concurrente → una gana; segunda
    reversión manual falla por `UNIQUE`; triggers bloquean `UPDATE`/`DELETE` en movimientos y `DELETE` en
    tablas históricas.
16. **Ledger**: seed → `stock_qty` = Σ movimientos `INITIAL`; ingreso y ajuste atómicos (fallo inyectado tras el
    `UPDATE` no deja stock ni movimiento); ajuste negativo bajo 0 rechazado; secuencia mixta concilia.
    `assertLedgerConsistent` verifica, ordenando por `(supply_id, supply_seq)`:
    `supply_seq` = 1..n sin huecos; `last_movement_seq = n`; `balance_after[k] = balance_after[k-1] + dir·qty`
    (desde 0); `stock_qty = balance_after[n] = Σ dir·qty`; `id` crece con `supply_seq`; cada `VOID_RETURN`
    coincide en insumo y cantidad con su `SALE_OUT` de una venta `VOIDED`; ventas `VOIDED` totalmente revertidas.
17. Snapshots: cambiar precio/nombre/categoría/receta tras una venta no altera `sale_items`, factura ni
    movimientos.
18. Autorización: matriz ruta × {anónimo, cajero, admin} → 401/403/2xx; meta-prueba: todo `route.ts` bajo
    `src/app` (desde la fase 3, no solo `/api`) usa `handleRoute` y llama a `requireRole`/`requireUser`/`requirePermission`,
    salvo la lista blanca justificada (login, logout, respaldo `/uploads` de D-022).

## Fase 2 (catálogo, IVA, imágenes)
- Unitarias: `catalog.test.ts` (campos que suben versión, `isSellable`, DTO Zod de productos y categorías, precio vía
  `Money`, `parseIdParam`), `iva.test.ts` (15 % por defecto, parseo/formato de porcentaje, DTO), `images.test.ts`
  (firmas, límite de 4 MB, modo de almacenamiento por entorno, fallo de arranque, adaptadores, respaldo `/uploads`),
  `image-selection.test.ts` (exclusiones `._*`/videos/fuentes/PDF, presupuesto ~5 MB del manifiesto).
- Integración: `catalog.test.ts` ejecuta los `route.ts` reales (solo se sustituyen la lectura de cookies del DAL y el
  contenedor): matriz anónimo/cajero/admin con 401/403 sin escrituras/2xx, CRUD y desactivación por la UoW, versión,
  409 por versión obsoleta y edición concurrente (gana una), duplicados, URL de imagen ajena, rollback con fallo
  inyectado tras el `UPDATE`, subidas con `FakeImageStorage`, IVA. `seed.test.ts`: catálogo con fotos, segunda
  ejecución sin cambios ni subidas, precios editados conservados, rollback total ante un fallo a mitad de
  transacción, fallo de subida antes de escribir.
- E2E (`e2e/catalog.spec.ts`, desktop y Pixel 7): crear con foto, editar precio y verlo al recargar en panel y caja;
  desactivar/reactivar; precio inválido; IVA solo por admin y visible en la caja; cajero con «Acceso denegado» y 403
  por `fetch` directo en cada escritura; nombre y rol visibles en la cabecera.

## Fase 3 (inventario y recetas)
- Unitarias: `inventory.test.ts` (stock bajo `actual ≤ mínimo` con tabla de bordes, inactivos sin alerta, orden de
  alertas, `explodeRecipe`/`findShortages`/`planRecipeConsumption` incluidos rechazo sin stock y cantidades no enteras,
  cero o negativas, DTO Zod de insumos, ingresos, recetas e historial), `seed-inventory.test.ts` (las 37 recetas
  existen, solo usan insumos sembrados, cantidades enteras positivas, una sola alerta inicial, el stock inicial alcanza
  para vender cada producto), `brand-usage.test.ts` (ningún `className` pone texto blanco sobre amarillo o celeste),
  `route-guards.test.ts` (ahora sobre todo `src/app`), `http.test.ts` (errores de control de Next devueltos sin registrar).
- Integración: `inventory.test.ts` ejecuta los `route.ts` reales: matriz anónimo/cajero/admin (401/403 sin escrituras/
  2xx en las cuatro escrituras; lecturas abiertas al cajero), alta con `INITIAL`, duplicados, fracciones, edición con
  versión y 409, ediciones e ingresos concurrentes (gana uno), ingresos `IN` con motivo y usuario, doble envío → 409
  `STOCK_CHANGED`, insumo inactivo/inexistente, historial por `supply_seq`, triggers append-only, rollback con fallo
  inyectado tras el `UPDATE` del ledger y tras reemplazar la receta, alertas, recetas (versión, idempotencia, vacía,
  insumos inválidos, invalidación de una edición de catálogo con la versión vieja) y `consumeRecipe` aislada (descuento
  ×cantidad con `SALE_OUT` enlazado al ítem, rechazo sin stock sin escribir, stock exacto → 0, rollback de ítems
  anteriores, guarda SQL ante lectura obsoleta, producto sin receta). `assertLedgerConsistent` tras cada prueba.
  `seed.test.ts`: insumos con `INITIAL`, recetas de los 37 productos, re-ejecución sin cambios, recetas para productos
  ya existentes con subida de versión, rollback total ante receta o insumo inválido. `migrations.test.ts`: `0002`
  sobre una base con datos de las fases 1–2. `schema-constraints.test.ts`: `supplies_version_positive`.
- E2E (`e2e/inventory.spec.ts`, desktop y Pixel 7): ingreso visible primero en el historial con saldo, motivo y
  usuario; alerta en el panel al llegar al mínimo y desaparición tras un ingreso; edición de receta persistente (y
  versión del producto +1); cajero con «Acceso denegado» en las cuatro pantallas y 403 por `fetch` directo en cada
  escritura sin cambios.

## Fase 4 (caja y pagos)
- Unitarias: `sales-domain.test.ts` (totales al centavo, IVA redondeado una vez sobre el subtotal con descuento,
  descuentos % y $ con reparto exacto en las líneas, descuento > subtotal rechazado, vuelto, regla de tarjetas
  demo, referencia de transferencia, normalización y hash, JSON canónico, número de factura, máquinas de estado),
  `checkout-dto.test.ts` (Zod estricto: campos ajenos al método, números de tarjeta, efectivo insuficiente,
  1–99 unidades, 30 productos, cédula/RUC, `Idempotency-Key`), `limits.test.ts` (`LEASE_MS` ≥ (`maxDuration` +
  margen)·1000 y `maxDuration = 30` literal en las dos rutas).
- Integración: `checkout.test.ts` sobre el `route.ts` real (o el servicio con un store envuelto para intercalar
  «otra petición»): acceso y validación; venta en efectivo con vuelto, tarjeta aprobada y transferencia; cliente
  identificado; descuentos; `SALE_OUT` por insumo enlazado al ítem y stock descontado (M5); idempotencia (replay,
  cuerpo distinto → 422, doble toque concurrente → una venta); 15 ventas concurrentes con 12 en stock → 12 ventas;
  tarjeta rechazada (R3); sin stock antes y dentro de la transacción; `PRICE_CHANGED`; `CATALOG_CHANGED` por versión
  de producto o de IVA (T9); fallo inyectado tras ítems, ledger y factura → cero filas nuevas (R2); fencing (T7),
  propiedad perdida antes del `PENDING` (T5), lease vigente/vencido y recuperación `INTERRUPTED` (T8).
  `assertLedgerConsistent` tras cada prueba. `journal-mode.test.ts` (WAL, D-026).
- Sondas HTTP (D-027): `turso-dev.test.ts` contra `turso dev` local (se salta si no está instalado, como en CI) y
  `pnpm test:turso-dev` contra `larosinelda-dev` (opcional, nunca en CI, tabla `_probe_` creada y borrada).
- E2E (`e2e/pos.spec.ts`, desktop y Pixel 7): el cajero arma un carrito con descuento, cobra en efectivo, con tarjeta
  demo aprobada y por transferencia, ve el rechazo de una tarjeta sin venta, y el stock baja en el historial del
  insumo (3 `SALE_OUT`); doble toque en «Cobrar» → una clave y una venta; objetivos táctiles ≥ 44 px.

## Fase 5 (facturación y anulación)
- Unitarias: `billing.test.ts` (motivo de anulación: normalización, 10–300 caracteres, cuerpo estricto; transiciones
  `COMPLETED → VOIDED` e `ISSUED → VOIDED` y que `VOIDED` es terminal; texto sin «reembolso» ni «reverso» (T13); días de
  Ecuador; búsqueda por número; filtros de la lista). `route-guards.test.ts` cubre las rutas nuevas.
- Integración: `billing.test.ts` sobre los `route.ts` reales (anulación, lista, detalle y checkout): matriz anónimo/cajero/
  admin (401, 403 sin escribir, 2xx); validación 422 y 404; anulación feliz con la receta duplicada y el producto
  renombrado y con otro precio después de la venta → factura y venta `VOIDED`, intento `APPROVED`, un `VOID_RETURN` por
  `SALE_OUT` con la cantidad registrada, `reverses_movement_id` único, stock restaurado y detalle leído de los snapshots;
  doble anulación → 409 sin cambios; 5 anulaciones concurrentes → una gana; segunda reversión manual → `UNIQUE`; fallo
  inyectado en cada paso de la anulación → ningún cambio y una anulación posterior funciona; numeración 1..4 sin huecos
  ni repeticiones tras anular y volver a vender; filtros, paginación y cliente identificado. `assertLedgerConsistent`
  (ampliado con las reversiones) tras cada prueba.
- E2E (`e2e/invoices.spec.ts`, desktop y Pixel 7): el cajero vende y abre la factura desde la caja, la imprime (diálogo
  simulado y medio `print`: solo queda el ticket, en negro), no ve el formulario de anulación; el administrador la busca
  por número, la anula con motivo (rechazo de un motivo corto, confirmación), el stock sube con un `VOID_RETURN` en el
  historial del insumo, la factura aparece anulada para ambos roles y una segunda anulación da 409. El cajero recibe 403
  por `fetch` y «Acceso denegado» en `/admin/facturas`, con la factura intacta.

## Fase 6 (panel y cobros interrumpidos)
- Unitarias: `dashboard.test.ts` (día de Ecuador de un instante en los bordes de medianoche, fin de año y 29 de febrero;
  ventana de 24 h; las tres formas de pago en orden con ceros; DTO `?day=` con fechas inexistentes o mal escritas; la
  política: solo el administrador tiene `dashboard.read` y `operations.recover`). `route-guards.test.ts` cubre las dos rutas
  nuevas.
- Integración: `dashboard.test.ts` sobre los `route.ts` reales (panel, cierre, checkout y anulación). Escenario sembrado con
  ventas `COMPLETED` en efectivo, tarjeta demo y transferencia (con descuento % y $), una venta anulada, un intento
  `REJECTED`, un `CHECKOUT_FAILED` (fallo inyectado tras la factura) y ventas a las 00:00:00.000 y 23:59:59.999 del día y
  1 ms fuera por cada lado: ventas, total, anuladas, total por método y los dos top coinciden exactamente con un recuento
  hecho en la prueba en JS desde las filas crudas (sin SQL agregado ni código del módulo), y el recuento se fija además con
  valores concretos. Día vacío con ceros; «hoy» por defecto; anular saca la venta de totales, método y top. Top con
  empates (unidades iguales → importe; unidades e importe iguales → id), límite de 5 y producto renombrado a media jornada.
  Stock bajo igual a la alerta de la fase 3 (en el mínimo sí, uno por encima no). Cierre: solo se listan las vencidas; cerrar
  una → `generation` 2, `FAILED/INTERRUPTED`, intento `CHECKOUT_FAILED/INTERRUPTED` de la generación 1, sin venta; repetir →
  409 `OPERATION_ALREADY_CLOSED` sin cambios; lease vigente → 409 `LEASE_ACTIVE` sin cambios; cajero 403 y anónimo 401 sin
  escribir; 404 y operación `COMPLETED` → 409. `assertLedgerConsistent` tras cada prueba.
- E2E (`e2e/dashboard.spec.ts`, desktop y Pixel 7): vender por transferencia en la caja → el panel suma 1 venta y $5.75 en
  el total y en «Transferencia» → anularla desde la factura → vuelve a las cifras previas y cuenta 1 anulada; la API coincide
  con la pantalla; el panel cabe en la pantalla sin desplazamiento horizontal, muestra todos los bloques y cambia de día
  (con aviso ante una fecha inexistente); el cajero ve «Acceso denegado» y recibe 403 en `/api/dashboard` y en el cierre.

## Fase 7 (sitio promocional y SEO)
- Unitarias: `seo.test.ts` (metadata raíz `noindex, nofollow` con entorno vacío, de producción y con la antigua variable
  `SITE_INDEXING=allow`, que ya no activa nada; el layout raíz y `/admin`, `/pos`, `/login` usan esa metadata; el
  `X-Robots-Tag` cubre `/:path*` y es lo que devuelve `next.config.ts`; `robots.txt` con `Allow: /`, `Disallow` solo en
  las áreas privadas y sin `Sitemap`; no existe ruta de sitemap; `metadataBase` por `NEXT_PUBLIC_SITE_URL` →
  `VERCEL_PROJECT_PRODUCTION_URL` → localhost, con URL inválidas rechazadas; Open Graph `es_EC`, Twitter
  `summary_large_image` y canonical). `site.test.ts` (JSON-LD sin campos nulos, con los datos sembrados y con `<` escapado;
  los datos sembrados son exactamente los confirmados; enlaces `tel:` y `wa.me`; redes solo por https en su dominio; carta
  agrupada; ventana de promoción incluida en sus dos bordes; DTO estrictos de promociones e información del local).
  `image-selection.test.ts` cubre las capas nuevas de la portada, la decoración y el ícono, y lo que queda fuera (banner
  rosa, frutas desenfocadas, vídeos). `route-guards.test.ts` cubre las cinco rutas nuevas.
- Integración: `site.test.ts` sobre los `route.ts` reales. Seed: crea `shop_info` con los datos confirmados y la portada
  subida por `ImageStorage`; una segunda ejecución no pisa lo editado ni vuelve a subir; no siembra promociones. Matriz:
  anónimo 401, cajero 403 sin escribir y administrador 2xx en `PUT /site/shop-info`, `POST /promotions` y
  `PATCH /promotions/:id`; el cajero tampoco lee y su subida de imagen no guarda nada; no hay `DELETE`. Información del
  local: lo editado llega a la página, un campo vacío pasa a `NULL`; formulario viejo → 409 sin escribir; el token sube
  aunque el reloj vaya detrás; imagen ajena o campos inválidos → 422 sin escribir. Carta: un precio editado por la ruta del
  catálogo es el que muestra el sitio; producto inactivo o de categoría inactiva fuera; orden del catálogo. Promociones:
  crear → aparece; desactivar → sale; reactivar → vuelve; solo las activas dentro de su ventana según el reloj de la BD, en
  orden; días de Ecuador con el fin incluido; edición vieja → 409 y ventana invertida por edición parcial → 422, sin
  escribir; imagen ajena 422 e id inexistente 404. Migración `0003` sobre una base con una fila de `shop_info`.
- E2E (`e2e/site.spec.ts`, escritorio y Pixel 7): la página abre sin login con los datos sembrados y oculta lo
  desconocido, pie de demostración y `lang="es-EC"`, sin desplazamiento horizontal; SEO real del build (meta robots,
  `X-Robots-Tag` en `/`, `/login`, la API y robots.txt, robots.txt sin bloquear `/`, `/sitemap.xml` 404, JSON-LD, imagen
  OG PNG); precio editado en el panel → nuevo precio en el sitio; promoción creada en el panel → en el sitio, desactivada →
  fuera; información del local editada → en el sitio, teléfono vaciado → desaparecen «Llamar» y el contacto (se restaura en
  un `finally`); el cajero ve «Acceso denegado» en las tres pantallas y recibe 403 en las cinco operaciones, sin cambios en
  el sitio.

## Fase 8 (Vibe Pack, pulido y endurecimiento)
- Unitarias: `rbva.test.ts` (tabla RBVA de abajo, con `it.each`); `image-hardening.test.ts` (JPEG, PNG y WebP válidos;
  truncados, con datos dañados o solo cabecera → `IMAGE_CORRUPT`; formato distinto de la firma; topes de 8000 px por lado y
  40 MP en sus bordes; PNG «bomba» de 6400 × 6400 rechazado sin decodificar; `storeUploadedImage` no guarda nada ante un
  archivo dañado o enorme; `owns()` solo con el host del almacén propio, con y sin prefijo `store_`, sin `BLOB_STORE_ID`
  hasta que un `put()` revela el host, id de otro almacén → `BlobStoreMismatchError`; Vercel producción no arranca sin un
  `BLOB_STORE_ID` válido). `images.test.ts`: `owns()` con el id del almacén y rechazo de otro almacén.
- Integración: `rbva.test.ts` sobre el servicio y las rutas reales: lease con el reloj de la BD inyectado (1 ms antes y el
  instante exacto → 409 `IN_PROGRESS` sin toma de control; 1 ms después → `FAILED/INTERRUPTED`, `generation` 2, sin
  re-ejecutar) y `GET /api/invoices?from=&to=` con facturas a las 23:59:59.998/.999 y 00:00:00.000/.001 de Ecuador. Las
  subidas de `catalog.test.ts` y `site.test.ts` usan un PNG real (ahora se decodifican).
- E2E (escritorio y Pixel 7): `vibe.spec.ts` (drawer: abre con Enter, `aria-expanded`/`aria-controls`, nombre «Menú»,
  Tab y Shift+Tab no salen del panel, Esc cierra y devuelve el foco, pulsación fuera y enlace cierran, sección actual con
  `aria-current`, el cajero solo ve sus dos secciones; escritorio sin drawer; la espiral se sirve y se balancea sin mover
  las cajas del logo ni del título; con `prefers-reduced-motion` ni la espiral ni el drawer se animan);
  `responsive.spec.ts` (22 pantallas sin desplazamiento horizontal: sitio, login, todo `/admin` con sus subpáginas, caja,
  facturas, ticket y 404; axe WCAG 2.0/2.1 A y AA sin violaciones en 9 pantallas principales); `uploads.spec.ts` (catálogo y
  sitio desde los formularios reales: archivo que no es imagen, WebP truncado y archivo de 4 MB + 1 con su mensaje visible,
  error de red simulado con `page.route` y su mensaje, subida correcta con vista previa, guardado fallido tras una subida
  correcta que conserva nombre, precio y foto y luego guarda bien en el catálogo, y no guarda nada en el sitio).
  `catalog`, `inventory` y `site` navegan con `goToSection()`, que abre el drawer en celular.

### Tabla RBVA (análisis de valores frontera robusto)
| Límite | mín−1 | mín | mín+1 | nominal | máx−1 | máx | máx+1 | Dónde |
|--------|-------|-----|-------|---------|-------|-----|-------|-------|
| Líneas distintas por pedido (1–30) | 0 ✗ | 1 ✓ | 2 ✓ | 15 ✓ | 29 ✓ | 30 ✓ | 31 ✗ | `checkoutRequestSchema` |
| Cantidad por línea (1–99) | 0 ✗ | 1 ✓ | 2 ✓ | 50 ✓ | 98 ✓ | 99 ✓ | 100 ✗ | DTO; fusión 98+1 ✓, 99+1 ✗ (`normalizeCheckout`) |
| Precio del producto (0–100 000 ¢) | −1 ✗ | 0 ✓ | 1 ¢ ✓ | 450 ✓ | 99 999 ✓ | 100 000 ✓ | 100 001 ✗ | `CreateProductSchema` |
| Stock mínimo e inicial (0–1 000 000) | −1 ✗ | 0 ✓ | 1 ✓ | 5 000 ✓ | 999 999 ✓ | 1 000 000 ✓ | 1 000 001 ✗ | `CreateSupplySchema`, `UpdateSupplySchema` |
| Ingreso de stock (1–1 000 000) | 0 ✗ | 1 ✓ | 2 ✓ | 500 ✓ | 999 999 ✓ | 1 000 000 ✓ | 1 000 001 ✗ | `StockEntrySchema` |
| IVA escrito (0–100 %, 2 decimales) | «-1» ✗ | «0» ✓ | «0.01» ✓ | «15» ✓ | «99.99» ✓ | «100» ✓ | «100.01» ✗ | `parseIvaPercent`; «15.255» y «0.001» ✗ |
| IVA en bp (0–10 000) | −1 ✗ | 0 ✓ | 1 ✓ | 1 500 ✓ | 9 999 ✓ | 10 000 ✓ | 10 001 ✗ | `isValidIvaRate` = `UpdateSettingsSchema`; 1500.5 ✗ |
| Vencimiento del lease | lease−1 ms: vigente | lease: vigente | lease+1 ms: vencido | — | — | — | — | `isLeaseExpired`; servicio con reloj inyectado (integración) |
| Día de Ecuador en el filtro de facturas | 23:59:59.999 del día anterior ✗ | 00:00:00.000 ✓ | 00:00:00.001 ✓ | 12:00 ✓ | 23:59:59.998 ✓ | 23:59:59.999 ✓ | 00:00:00.000 del día siguiente ✗ | `shopDayRangeMs` (unitaria) y `GET /api/invoices` (integración) |
| Tamaño de subida (1 B – 4 MB) | 0 B ✗ | 3 B (firma) ✓ | — | — | 4 MB − 1 ✓ | 4 MB ✓ | 4 MB + 1 ✗ | `checkImageFile`; 4 MB + 1 también en el e2e |
| Lado de la imagen (≤ 8000 px) | — | — | — | 400 ✓ | 7999 ✓ | 8000 ✓ | 8001 ✗ | `fitsImageCaps`, `decodeImage` |
| Píxeles (≤ 40 MP) | — | — | — | — | 8000 × 4999 ✓ | 8000 × 5000 ✓ | 8000 × 5001 ✗ | `fitsImageCaps`; 6324² ✓, 6325² ✗ |
| Descuento por importe (≤ subtotal 1 000 ¢) | — | — | — | 150 ✓ | 999 ✓ (total 1 ¢ + IVA 0) | 1 000 ✓ (total 0) | 1 001 ✗ | `quoteOrder` |
| Efectivo (≥ total 1 549 ¢) | 1 548 ✗ | 1 549 ✓ (vuelto 0) | 1 550 ✓ (vuelto 1 ¢) | — | — | — | — | `simulatePayment` y `checkoutRequestSchema` |
| Contraseña nueva (10–128 caracteres, D-043) | 9 ✗ | 10 ✓ | — | — | — | 128 ✓ | 129 ✗ | `passwordLengthProblem`, `ChangePasswordSchema` (unitaria) y `PUT /api/account/password` (integración) |
| Fallos de login por correo (5 en 15 min, D-043) | — | — | — | — | 4: abierto | 5: el 6.º bloqueado | 6: bloqueado | `countedFailures` + `lockedForMs` (unitaria) y `POST /api/auth/login` (integración, 401 genérico idéntico) |
| Fallos de login por IP (20 en 15 min, D-043) | — | — | — | — | 19: abierto | 20: bloqueado | — | `POST /api/auth/login` con `VERCEL=1` (integración) |
| Fin del bloqueo (15 min desde el primer fallo, D-043) | 15 min − 1 ms: bloqueado | 15 min: abierto | 15 min + 1 ms: abierto | — | — | — | — | `lockedForMs` (unitaria) y la ruta con reloj inyectado (integración) |

## Fase 9 (despliegue)
- Integración: `login-throttle.test.ts` por la ruta real `POST /api/auth/login` con reloj inyectado (D-034). RBVA por
  correo: intento 5 → 401, intento 6 → 429 `TOO_MANY_LOGIN_ATTEMPTS` con `Retry-After` exacto; bloqueado, la contraseña
  correcta da 429 sin llamar a scrypt; a `T0 + 15 min − 1 ms` sigue en 429 y a `T0 + 15 min` entra; 4 fallos + login
  correcto reinicia el correo; otro correo en otra IP no se ve afectado; correos inexistentes se limitan igual. RBVA por IP:
  fallo 20 → 401, intento 21 → 429 aunque la cuenta no tenga fallos; un login correcto no reinicia la IP. Solo se guardan
  digests y se podan las filas fuera de la ventana; sin cabecera de IP solo rige el correo.
- Unitarias: `login-throttle.test.ts` (4/5/6 fallos, fallo exactamente en el borde de la ventana, valores documentados,
  429 con `Retry-After` y minutos redondeados hacia arriba, `clientIp`); `production-env.test.ts` (cada variable que
  falta se nombra; `migrate` solo exige las de la BD; URL `file:`, `BLOB_STORE_ID` inválido, contraseñas de desarrollo o
  iguales entre sí rechazadas; ningún mensaje contiene un valor).
- Smoke (`pnpm smoke`, `smoke/production.spec.ts`, D-033) contra `PLAYWRIGHT_BASE_URL`, nunca en CI: `/` 200 con
  `noindex` en meta y `X-Robots-Tag`, `robots.txt`, `/login`, login de administrador y cajero con cierre de sesión, foto de
  la carta servida desde el almacén propio de Blob. Venta de prueba con anulación solo con `SMOKE_SALE=1`.

## Fase 10 (rediseño del sitio y `/carta`)
- Unitarias: `site.test.ts` (`pickFeatured` solo con productos a la venta; `pickHighlights` por turnos de categoría, solo
  con foto y sin repetir el de la portada; DTO con `featuredProductId` entero positivo o `null`, obligatorio);
  `brand-usage.test.ts` (marrón claro, rojo o `muted-foreground` nunca como texto sobre beige sólido; botones rojos con
  texto blanco y amarillos con marrón en `site-styles.ts`); `production-env.test.ts` con un token de ejemplo que no
  parece real (P3).
- Integración (`site.test.ts`, rutas reales): el seed crea la fila con la foto de la Copa Frisky y ese producto en la
  portada; elegir otro producto lo muestra con su precio vivo; limpiarlo deja solo la foto; un producto inactivo o
  inexistente da 422 sin escribir; desactivado después desaparece de la portada y la elección se conserva; el seed
  sustituye solo la portada heredada (`site/seed/productos.webp`) moviendo el token, nunca una del panel; migración 0005
  sobre datos (relleno con la Copa Frisky de «copas», FK activa, `NULL` sin producto). `schema-constraints` cuenta 24 FK.
- E2E (`site.spec.ts`, escritorio y Pixel 7): portada con producto, precio y banda de la BD, sin «N.º», «Agregar» ni
  carrito; `/carta` con `noindex` (meta y cabecera), conteos por categoría que coinciden con las tarjetas, filtro,
  búsqueda sin tildes y mensaje vacío, sin scroll horizontal; producto de la portada cambiado en `/admin/sitio` visible en
  `/` con su precio y restaurado en un `finally` (M8). `responsive.spec.ts` y axe incluyen `/carta`; `vibe.spec.ts` sin
  cambios sobre la nueva cabecera.
- Revisión del PR #12: `brand-font.test.ts` (token `--font-brand` = Myriad Pro al frente de `--font-heading` con Open
  Sans detrás; `--font-sans` es Open Sans; `@font-face` con la URL de `BRAND_FONT_URL`, WOFF2, peso 700 y `swap`; la URL
  es https en un host de Blob público con la ruta fija y, si se conoce `BLOB_STORE_ID`, en el almacén propio; las recetas
  de etiquetas, precios, botones y menús usan `font-heading`; git no rastrea ningún archivo de Myriad). `site.spec.ts`:
  el `h1` declara Myriad Pro y el texto corrido Open Sans (sin esperar la descarga: el e2e no depende de la red); en `/` y
  `/carta` toda imagen y fondo es del origen propio, ninguno de Facebook, y no hay `<video>` ni `<iframe>`. Smoke (fuera
  del CI): la fuente responde 200 con `font/woff2` y CORS `*` desde el almacén propio; comprobado a mano con `curl`.

## Fase 10.0 (enlace «Panel» en la caja, D-036)
- Unitarias (`staff-nav.test.ts`): `posNavFor` da al administrador «Caja», «Facturas» y «Panel» → `/admin`; al cajero
  exactamente `POS_NAV`, sin enlaces a `/admin`; para cada rol de `ROLES`, «Panel» aparece si y solo si
  `can(role, "admin.access")`; las secciones de la caja van primero y sin cambios; `POS_NAV` no se muta.
- E2E (`pos-nav.spec.ts`, escritorio y Pixel 7): el administrador ve en `/pos` «Caja», «Facturas», «Panel» (en celular,
  dentro del drawer), sigue el enlace y llega a `/admin` con su rol intacto; el cajero ve solo «Caja» y «Facturas» y
  `/admin` le sigue dando «Acceso denegado»; axe sin violaciones WCAG A/AA en `/pos` para los dos roles, y en celular
  también con el drawer abierto.
- Pruebas existentes modificadas (ninguna se debilita): `e2e/support/nav.ts` (`goToSection` espera a que el encabezado
  transmitido sustituya al respaldo y usa solo el botón de menú visible) y `e2e/vibe.spec.ts` (mismo localizador visible
  y espera antes de abrir el drawer del cajero en `/pos`). Motivo: con la navegación por rol, React deja un instante el
  encabezado resuelto en un `<div hidden>` junto al respaldo y `getByTestId("nav-drawer-trigger")` encontraba dos
  botones (violación de modo estricto). Las aserciones no cambian.

## Fase 10.1 (redes reales, vídeo y ningún campo vacío, D-037)
- Unitarias (`site.test.ts`): `UpdateShopInfoSchema` con `whatsappUrl`; rechaza Facebook en `fb.com`, Instagram en el
  host de Facebook, WhatsApp en `api.whatsapp.com`, por http o como número suelto, y el campo viejo `whatsapp`; acepta los
  enlaces reales recortados. `isUrlOnHost` rechaza credenciales, puerto explícito, `javascript:`, `data:` y URL sin
  esquema. El seed: enlaces reales válidos por la regla del panel, `SHOP_INFO_FILLABLE` sin correo ni TikTok, promociones
  demo marcadas, todos los productos con descripción, rutas y tipos del vídeo.
- Integración (`site.test.ts`, `seed.test.ts`): la fila sembrada con enlaces, `about` demo y vídeo (tres archivos con su
  `content-type`, cada vídeo < 1 MB) que `publicSite()` devuelve; seis enlaces inválidos → 422 con el campo y la fila
  intacta; un guardado del panel cambia los enlaces y deja el vídeo; el seed rellena una fila con huecos, el Facebook
  viejo, el vídeo y una descripción `null` moviendo el token, sin pisar la frase ni la descripción del panel, y una
  segunda ejecución no cambia nada; un Facebook del panel se conserva; promociones demo una sola vez; migración 0006 sobre
  datos (relleno, número → `wa.me`, enlaces propios conservados, `whatsapp` conservada con su valor y escribible como lo
  hace v1.0.0, no-op sin fila); ni el seed ni un guardado del panel escriben la columna obsoleta.
- E2E (`site.spec.ts`, escritorio y Pixel 7): enlaces reales con `target="_blank"` y `rel="noopener noreferrer"` en
  cabecera (WhatsApp), contacto (Facebook, Instagram, WhatsApp) y pie (Facebook, Instagram); correo y TikTok ausentes;
  texto y promociones demo visibles; el vídeo se carga (≤ 1280 × 720), va silenciado, arranca y se pausa y reanuda con su
  botón; con movimiento reducido no arranca; un Facebook editado en `/admin/sitio` aparece en el contacto y el pie de `/`
  y en el pie de `/carta`, y uno en `fb.com` muestra el error del campo sin guardarse. Medios solo del origen propio y sin
  `<iframe>`; axe (`responsive.spec.ts`) y sin scroll horizontal en `/` y `/carta`.
- Pruebas existentes modificadas, con su motivo, en D-037.

## Fase 11 (constructor «Arma tu helado» y migración 0007, D-038)
- **Unitarias** (`ice-cream-builder.test.ts`):
  - cada producto que nombra el constructor existe en `CATALOG_SEED`;
  - menú con 6 bases (bolas y tipo), 8 sabores, 2 salsas, 6 toppings, 2 coronas y cereza, todos con el precio del seed;
  - un precio distinto en la BD es el precio de la opción;
  - una opción cae si su producto se desactiva, se renombra o cambia de categoría; un sabor sin ilustración no aparece;
    `null` sin bases o sin sabores; pasos sin opciones;
  - selección inicial, cambio de base (recorta o rellena sabores) y normalización de ids desconocidos;
  - líneas de caja (base y extras, sin cobrar las bolas), con un total igual al subtotal de `quoteOrder`;
  - frase del helado;
  - las 26 ilustraciones de `public/brand/builder/` coinciden con `BUILDER_PIECES` y con sus medidas reales (`sharp`);
  - cada base con todo encima cabe en el escenario;
  - orden de capas en cono, canasta y cristal (copia translúcida delante);
  - ninguna constante de precio en los archivos del constructor;
  - `seedSiteReport` imprime los cuatro campos también cuando valen «no» o 0.
  - `seed-inventory.test.ts` pasa a 47 productos con receta.
- **Integración:**
  - `site.test.ts`:
    - `builderMenu()` con los ids y precios de `products`;
    - un precio y una desactivación por la ruta del panel cambian el menú; una categoría desactivada quita sus opciones,
      y sin sabores no hay constructor;
    - migración 0007 sobre datos: solo cae `whatsapp`, de 21 a 20 columnas; los demás valores y `updated_at` intactos;
      los conteos de `shop_info`, `products` y `promotions` no cambian; la FK y los `CHECK` siguen vigentes;
    - 0007 es no-op en una base vacía; la base de prueba migrada no tiene la columna y el panel guarda la fila.
  - `seed.test.ts`: sobre un catálogo sembrado como v1.1.0 y editado en el panel, el seed crea 1 categoría, 10 productos,
    4 insumos con `INITIAL` y 10 recetas; deja idéntico cada producto existente, el ledger cuadra y otra ejecución no cambia
    nada.
- **E2E** (`builder.spec.ts`, escritorio y Pixel 7):
  - la portada, el bento y la cabecera (el menú lateral en celular) llevan a `/arma-tu-helado`, que es noindex;
  - recorrido completo con la Copa de cristal:
    - el total coincide en cada paso con los precios de la API del catálogo;
    - las bolas no suman;
    - se dibujan 10 piezas;
    - el resumen «Así queda tu helado · Pídelo así en la caja» tiene 6 líneas y el total;
    - no hay textos de carrito, pedido ni cuenta, ni `<form>`, y los medios son solo del origen propio.
  - Un precio editado y un topping desactivado en el panel se ven en el constructor, y se restauran.
  - Teclado (escritorio): radios con flechas, checkbox con espacio y el foco en el título de cada paso.
  - Cada paso sin scroll horizontal y sin errores de axe.
  - Con movimiento reducido no hay animación ni transición; con movimiento permitido las piezas se animan.
  - La imagen fija con su total cabe en la pantalla: menos del 40 % en Pixel 7.
  - `responsive.spec.ts` añade `/arma-tu-helado` al recorrido sin scroll horizontal y a axe.
- **Ilustraciones como imagen de producto (revisión de la fase 11, D-038):**
  - unitarias: cada pieza asignada existe y coincide con la del constructor; solo Fruta picada queda sin imagen;
    `isIllustrationUrl`; `pickHighlights` nunca elige una ilustración; `imagesFilled` en el informe;
  - integración (`seed.test.ts`): en una base nueva cada producto ilustrado lleva su WebP; sobre v1.1.0 con una imagen
    del panel se rellenan solo los `NULL` sin tocar precio, versión ni fotos, y otra ejecución no cambia nada; una imagen
    guardada en el panel durante la subida no se pisa;
  - e2e: `/carta` (origen propio, `contain` en ilustraciones, `cover` en fotos del cliente, marcador en Fruta picada, sin
    scroll horizontal), panel y caja.
- **Smoke** (`production.spec.ts`, solo lectura): `/arma-tu-helado` carga con un total en $ y `cono-0.webp` del origen
  propio.
- Pruebas existentes modificadas, con su motivo, en D-038.

## Fase 11.1 (pulido visual, D-039)
- **Entrega A · constructor fiel al prototipo y como sección del inicio:**
  - unitarias (`ice-cream-builder.test.ts`): geometría del prototipo (cono 1,1/0,6; canasta y copa con dos bolas lado a
    lado y una arriba al centro; vaso con subida de 0,55); `rimClipMask` y `sheenMask` capa por capa; máscara solo en
    las bolas hundidas; pared delantera con `subtract` y opacidad 0,35 solo en el vaso y la copa; sombra dentro del
    escenario; `scoopPosition`; canasta con 3 bolas; `basketUpgraded` en el informe;
  - integración (`seed.test.ts`): la canasta sembrada con 2 bolas pasa a 3 (descripción, receta, versión, precio
    intacto) una sola vez; con la descripción o la receta editadas no se toca;
  - e2e (`builder.spec.ts`): la sección es la segunda de la portada; cabecera, menú lateral, hero y bento llevan a
    `/#arma-tu-helado` y la sección queda en pantalla; `/arma-tu-helado` responde 308; etiquetas de las bolas; piezas
    con máscara y sombra del suelo; `responsive.spec.ts` recorre `/#arma-tu-helado`;
  - smoke: 308 y constructor dentro de `/`.
- **Entrega B · portada, cabecera y pie:**
  - unitarias (`site.test.ts`): `promotionPictures`;
  - integración (`seed.test.ts`): fotos de 1600 px en una base nueva; las de 480 px sembradas se cambian una vez, sin
    tocar una foto del panel, la versión ni el precio;
  - e2e (`home.spec.ts`): orden de secciones, contacto en el pie, hero centrado, cápsula centrada a ±2 px en 1440 y
    1024, CTA con sombra amarilla, WhatsApp flotante sin tapar la pausa ni el total, fotos de promociones acordes y del
    origen propio, y el producto destacado con su precio sin promociones (axe incluido); `site.spec.ts` y
    `builder.spec.ts` adaptados.
- **Entrega C · fondo:** unitaria (`brand-contrast.test.ts`: tokens, sin HEX, AA en cada parada) y e2e (`home.spec.ts`:
  degradado en `/` y `/carta`, tarjetas blancas, nada en `/admin` ni `/pos`).
- Pruebas existentes modificadas, con su motivo, en D-039.

## Fase 11.2 (correcciones del sitio, D-040)
- e2e nuevo (`navigation.spec.ts`, escritorio y Pixel 7):
  - cada enlace de la cabecera (cápsula y botón rojo en escritorio, menú lateral en Pixel 7), desde `/` y desde
    `/carta`: «Inicio» deja `scrollY = 0`; `#arma-tu-helado` y `#promociones` dejan el borde superior de la sección en
    su margen de desplazamiento (±8 px); `#contacto`, que está en el pie y no puede subir tanto, deja la página al
    final con la sección entera en pantalla. Se mide pasados 1,5 s y otra vez 1 s después (sin movimiento);
  - carga directa de `/#promociones`, `/#arma-tu-helado` y `/#contacto`;
  - regresión: tras avanzar un paso del constructor, ir a `/carta` y volver con «Inicio» deja la página arriba y el
    título del paso sin foco;
  - el hero reserva su alto: no cambia al cargar el vídeo;
  - cada cápsula de título (`pill-name`, `pill-builder`, `pill-carta`) centra la tinta de su palabra a ±2 px en
    vertical y horizontal, a 1440 y 1024 (escritorio) y en Pixel 7;
  - las tarjetas de bola no llevan precio ni «Incluida»;
  - constructor compacto: a 1440×900 el escenario, los pasos, el total y «Siguiente» caben sin desplazar; en Pixel 7
    el escenario mide menos de un tercio de la pantalla y queda a ≤ 16 px de los pasos.
- Pruebas existentes modificadas: ninguna (D-040).

## Fase 11.3 (distribución de colores, D-041)
- Unitaria (`brand-contrast.test.ts`): `--band-yellow` (amarillo 45 %), `--band-sky` (celeste 35 %) y `--hero-veil`
  (marrón 75 % con `transparent`) son mezclas de tokens; `:root` sin funciones de color literales; marrón y marrón claro
  sobre las dos bandas, rojo de puntero sobre celeste, blanco y amarillo sobre el pie marrón, marrón sobre los botones
  amarillo y blanco del pie, texto de las tarjetas sobre blanco y bordes marrones ≥ 3:1; el velo, sobre blanco puro
  (peor caso), deja el texto blanco en 5,12:1 (al 70 % fallaría).
- E2E nuevo (`home.spec.ts`, escritorio y Pixel 7): cabecera blanca a todo el ancho con borde marrón de 3 px y pie
  marrón con texto blanco y antetítulo amarillo en `/` y `/carta`; velo marrón con alfa 0,75; constructor sin fondo
  propio; promociones sobre amarillo diluido con tarjetas blancas y sombra marrón; teaser sobre celeste diluido con
  tarjetas blancas y sombra roja, pegado al pie.
- axe limpio (con `color-contrast`) en `/`, `/carta` y `/#arma-tu-helado` (`responsive.spec.ts`).
- Pruebas existentes modificadas: ninguna (D-041).

## Fase 11.4 (barra lateral del personal, D-042)
- E2E nuevo (`staff-sidebar.spec.ts`, administrador y cajero, a 1440, 1280, 1024 y 768 px y en Pixel 7):
  - sin scroll horizontal (`scrollWidth ≤ clientWidth`) en `/admin`, cada sección del panel, `/pos` y `/pos/facturas`;
  - todas las secciones visibles y alcanzables desde la barra o el cajón: 8 en el panel, y en la caja 3 para el
    administrador y 2 para el cajero;
  - el marco según el ancho: desplegado (≥ 1280), plegado a iconos (1024–1279) o cajón (< 1024), con el nombre y el rol
    siempre visibles y `aria-current="page"` en la sección actual;
  - plegar y desplegar en escritorio (1440 y 1280), con la elección recordada tras recargar y sin parpadeo (ancho medido
    en `DOMContentLoaded`), y el tooltip con la barra plegada. En tableta (1024) empieza plegada y se despliega;
  - el cajón a 768 y en Pixel 7: Esc y clic fuera cierran, el foco vuelve al ☰ y la página no salta. Al seguir un
    enlace, se llega a la sección con el foco en el ☰;
  - axe limpio con la barra desplegada, plegada y el cajón abierto.
- Cajero en `/admin` (revisión): ningún enlace a `/admin/*` en la barra ni en el cajón (1440, 1280, 1024, 768 y Pixel 7,
  con el cajón abierto); el administrador sigue viendo las 8 secciones. Unitaria: `adminNavFor` según `can()`.
- `home.spec.ts` (colores de D-041) estabilizada: un único elemento visible antes de medir y la distancia del teaser al
  pie con `expect.poll` (D-042); 20/20 con `--repeat-each=10`.
- Pruebas existentes modificadas: `auth.spec.ts` y `catalog.spec.ts`, cuyos localizadores de `user-name` y `user-role`
  pasan a filtrar los visibles, igual que el logo de `auth.spec.ts` (motivo en D-042).

## Fase 11.5 (usuarios y acceso, D-043)
- Unitarias (`users.test.ts`, `login-throttle.test.ts`, `policy.test.ts`, `staff-nav.test.ts`):
  - salvaguardas puras: nadie se desactiva, se cambia el rol ni se restablece la contraseña a sí mismo; el último
    administrador activo no se desactiva ni se degrada (con 0 y 1 administradores más);
  - generador de temporales: 14 caracteres sin ambiguos (`0Oo1lIi`), fuente determinista y 200 muestras del CSPRNG
    válidas y distintas;
  - reglas de contraseña (RBVA 9, 10, 128, 129; puntos de código) y DTO estrictos (sin contraseña desde el cliente, sin
    editar el correo, confirmación igual);
  - ventana de intentos: RBVA 4, 5 y 6 fallos y 15 min − 1 ms, 15 min y 15 min + 1 ms; un éxito reinicia el correo y no la
    IP; claves HMAC; `clientIp` solo en Vercel; `AUTH_SECRET` obligatorio en producción y aleatorio fuera;
  - matriz de permisos con `users.manage` (16 acciones × 2 roles); `adminNavFor` con 9 secciones y `adminAreaFor`.
- Integración contra libSQL (`users.test.ts`, `login-throttle.test.ts`, `migrations.test.ts`, `schema-constraints.test.ts`):
  - 0008 sobre una base con datos de 0007 (usuarios, sesión, fallos de D-034): filas y sesiones intactas,
    `must_change_password = 0`, `INSERT` de v1.3.3 sin la columna, `CHECK` e índice usado por la consulta;
  - crear (temporal una vez, `no-store`, solo hash scrypt, 409 `EMAIL_TAKEN`), primer acceso (403
    `PASSWORD_CHANGE_REQUIRED`, la temporal no se puede repetir, cierre de la otra sesión), «Mi cuenta» (pide la actual,
    RBVA de longitud, cierra las demás), desactivar (cierra sus sesiones, no entra) y reactivar, restablecer (cierra
    sesiones, la vieja deja de valer);
  - salvaguardas por la ruta (409) y dos administradores desactivándose a la vez, por la ruta y por el servicio: uno gana
    y queda exactamente un administrador activo;
  - cajero 403 en todas las rutas de usuarios por `fetch` directo; sin sesión 401;
  - límite de login por la ruta real: bloqueo con el mismo 401 que un fallo, sin verificar la contraseña real, apertura
    exacta, solo claves HMAC guardadas, poda, `login_failures` ya no se escribe.
- E2E (`users.spec.ts`, escritorio y Pixel 7; cada cuenta creada tiene un correo propio y nadie cambia la contraseña de
  los usuarios del seed): el administrador crea un cajero y ve la temporal una vez; el cajero entra, tiene que cambiarla
  (no puede repetirla) y llega a la caja; desactivarlo corta su sesión; «Mi cuenta» cambia la contraseña; el 6.º intento,
  con la contraseña correcta, recibe el mensaje genérico; un cajero no ve ni abre `/admin/usuarios` (403 por API); axe
  limpio y sin scroll horizontal en `/admin/usuarios`, la temporal, «Elige tu contraseña» y «Mi cuenta».
- `scripts/e2e-db.ts` vacía `login_attempts` de la base del e2e al prepararla, para que ejecuciones repetidas de la
  prueba de credenciales erróneas no bloqueen al administrador sembrado.
- Pruebas existentes modificadas (motivo en D-043): `login-throttle.test.ts` (unitaria e integración), `auth.test.ts`,
  `policy.test.ts`, `staff-nav.test.ts`, `schema-constraints.test.ts` (+ `helpers/rows.ts`), `seo.test.ts`,
  `staff-sidebar.spec.ts` y `vibe.spec.ts`.

## E2E críticos
1. Login por rol; cajero bloqueado en UI y API (403 por `fetch` directo).
2. Venta completa en efectivo → factura → stock descontado → panel actualizado.
3. Tarjeta demo rechazada → reintento en efectivo → venta.
4. Doble clic en «Cobrar» → una sola venta.
5. Stock insuficiente → venta bloqueada.
6. Anular factura con motivo → stock devuelto.
7. Cambio de precio en el panel → visible en POS y sitio público; carrito con precio viejo → aviso y recotización.
8. Usuario nuevo con contraseña temporal → cambio obligatorio → caja; desactivarlo corta su sesión (fase 11.5).

Fase 9: suites 1, 8, 9, 12, 13 y 15 contra una BD Turso de desarrollo; smoke en producción.

## Registro de ejecuciones
| Fecha | Fase | Comando | Resultado |
|-------|------|---------|-----------|
| 2026-12-11 | 0 | `pnpm lint` | ✅ sin errores |
| 2026-12-11 | 0 | `pnpm typecheck` | ✅ sin errores |
| 2026-12-11 | 0 | `pnpm test` | ✅ 1/1 (smoke de tooling) |
| 2026-12-11 | 0 | `pnpm e2e` | ✅ 2/2 (home en desktop y mobile, build de producción) |
| 2026-12-11 | 0 (revisión de plan) | `pnpm lint` | ✅ exit 0 |
| 2026-12-11 | 0 (revisión de plan) | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-11 | 0 (revisión de plan) | `pnpm test` | ✅ 1/1 |
| 2026-12-11 | 0 (revisión de plan) | `pnpm e2e` | ✅ 2/2 |
| 2026-12-11 | 0 (Playwright 1.65.2) | `pnpm lint` | ✅ exit 0 |
| 2026-12-11 | 0 (Playwright 1.65.2) | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-11 | 0 (Playwright 1.65.2) | `pnpm test` | ✅ 1/1 |
| 2026-12-11 | 0 (Playwright 1.65.2) | `pnpm e2e` | ✅ 2/2 |
| 2026-12-11 | 0 (revisión PR #1) | `pnpm lint` | ✅ exit 0 |
| 2026-12-11 | 0 (revisión PR #1) | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-11 | 0 (revisión PR #1) | `pnpm test` | ✅ 1/1 |
| 2026-12-11 | 0 (revisión PR #1) | `pnpm test:int` | ✅ exit 0 (sin archivos de prueba aún) |
| 2026-12-11 | 0 (revisión PR #1) | `pnpm build` | ✅ exit 0 |
| 2026-12-11 | 0 (revisión PR #1) | `pnpm e2e` | ✅ 2/2 |
| 2026-12-11 | 1 | `pnpm lint` | ✅ exit 0 |
| 2026-12-11 | 1 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-11 | 1 | `pnpm test` | ✅ 134/134 (8 archivos: money, result, http, retry, policy, password, brand-contrast, route-guards) |
| 2026-12-11 | 1 | `pnpm test:int` | ✅ 163/163 (7 archivos: schema-constraints, uow, local-write-lock, local-write-cross-process, reader-blocked-commit, auth, seed) |
| 2026-12-11 | 1 | `pnpm build` | ✅ exit 0 |
| 2026-12-11 | 1 | `pnpm e2e` | ✅ 20/20 (10 pruebas × desktop y Pixel 7, base `data/e2e.db`) |
| 2026-12-11 | 2 | `pnpm lint` | ✅ exit 0 |
| 2026-12-11 | 2 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-11 | 2 | `pnpm test` | ✅ 225/225 (12 archivos; nuevos: catalog, iva, images, image-selection) |
| 2026-12-11 | 2 | `pnpm test:int` | ✅ 195/195 (8 archivos; nuevo: catalog; seed ampliado) |
| 2026-12-11 | 2 | `pnpm build` | ✅ exit 0 (también con `VERCEL_ENV=production` sin token: el fallo es al arrancar, D-022) |
| 2026-12-11 | 2 | `pnpm e2e` | ✅ 36/36 (18 pruebas × desktop y Pixel 7) |
| 2026-12-11 | 3 | `pnpm lint` | ✅ exit 0 |
| 2026-12-11 | 3 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-11 | 3 | `pnpm test` | ✅ 338/338 (15 archivos; nuevos: inventory, seed-inventory, brand-usage; ampliados: route-guards, http) |
| 2026-12-11 | 3 | `pnpm test:int` | ✅ 242/242 (10 archivos; nuevos: inventory, migrations; ampliados: seed, schema-constraints) |
| 2026-12-11 | 3 | `pnpm build` | ✅ exit 0; 0 «unexpected error», `HANGING_PROMISE` o «unstable value» en el log (D-025) |
| 2026-12-11 | 3 | `pnpm e2e` | ✅ 46/46 (23 pruebas × desktop y Pixel 7) |
| 2026-12-11 | 3 (R6) | `pnpm seed` ×2 contra Vercel Blob (`data/blob-check.db`) + subida desde el panel con `build && start` | ✅ 21 URLs de Blob; 2.ª ejecución sin subidas; 21 objetos sin duplicados; subida del panel servida desde Blob |
| 2026-12-11 | 4 | `pnpm lint` | ✅ exit 0 |
| 2026-12-11 | 4 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-11 | 4 | `pnpm test` | ✅ 367/367 (18 archivos; nuevos: sales-domain, checkout-dto, limits) |
| 2026-12-11 | 4 | `pnpm test:int` | ✅ 273/273 (13 archivos; nuevos: checkout, journal-mode, turso-dev) |
| 2026-12-11 | 4 | `pnpm test:turso-dev` | ✅ 5/5 contra larosinelda-dev (tabla `_probe_` creada y borrada; 0 restos) |
| 2026-12-11 | 4 | `pnpm build` | ✅ exit 0, sin errores registrados |
| 2026-12-11 | 4 | `pnpm e2e` | ✅ 52/52 (26 pruebas × desktop y Pixel 7; nuevo: pos.spec) |
| 2026-12-11 | 5 | `pnpm lint` | ✅ exit 0 |
| 2026-12-11 | 5 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-11 | 5 | `pnpm test` | ✅ 394/394 (19 archivos; nuevo: billing; `route-guards` cubre las rutas nuevas) |
| 2026-12-11 | 5 | `pnpm test:int` | ✅ 285/285 (14 archivos; nuevo: billing; `assertLedgerConsistent` ampliado con las reversiones; `turso-dev` 6/6) |
| 2026-12-11 | 5 | `pnpm test:turso-dev` | ✅ 5/5 contra larosinelda-dev (tabla `_probe_` creada y borrada; sin migrar ni sembrar) |
| 2026-12-11 | 5 | `pnpm build` | ✅ exit 0, sin errores registrados |
| 2026-12-11 | 5 | `pnpm e2e` | ✅ 56/56 (28 pruebas × desktop y Pixel 7; nuevo: invoices.spec) |
| 2026-12-11 | 6 | `pnpm lint` | ✅ exit 0 |
| 2026-12-11 | 6 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-11 | 6 | `pnpm test` | ✅ 417/417 (20 archivos; nuevo: dashboard; `route-guards` cubre las rutas nuevas) |
| 2026-12-11 | 6 | `pnpm test:int` | ✅ 296/296 (15 archivos; nuevo: dashboard) |
| 2026-12-11 | 6 | `pnpm build` | ✅ exit 0, sin errores registrados |
| 2026-12-11 | 6 | `pnpm e2e` | ✅ 62/62 (31 pruebas × desktop y Pixel 7; nuevo: dashboard.spec). Una primera ejecución falló en Pixel 7: el panel desbordaba 66 px por los nombres largos del top; corregido con `min-w-0` en los elementos del grid |
| 2026-12-12 | 7 | `pnpm lint` | ✅ exit 0 |
| 2026-12-12 | 7 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-12 | 7 | `pnpm test` | ✅ 467/467 (22 archivos; nuevos: seo, site; ampliado: image-selection; `route-guards` cubre las rutas nuevas) |
| 2026-12-12 | 7 | `pnpm test:int` | ✅ 318/318 (16 archivos; nuevo: site; ampliado: seed) |
| 2026-12-12 | 7 | `pnpm build` | ✅ exit 0, sin errores registrados |
| 2026-12-12 | 7 | `pnpm e2e` | ✅ 74/74 (37 pruebas × escritorio y Pixel 7; nuevo: site.spec). Una primera ejecución de `site.spec` falló: el formulario del local se remontaba al refrescar (`key` por `updated_at`) y perdía el aviso de guardado; corregido. La restauración del local pasó a un `finally` por la API tras dejar el teléfono vacío en `data/e2e.db` |
| 2026-12-12 | 8 | `pnpm lint` | ✅ exit 0 |
| 2026-12-12 | 8 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-12 | 8 | `pnpm test` | ✅ 592/592 (24 archivos; nuevos: rbva, image-hardening; ampliado: images) |
| 2026-12-12 | 8 | `pnpm test:int` | ✅ 322/322 (17 archivos; nuevo: rbva; catalog y site con un PNG real) |
| 2026-12-12 | 8 | `pnpm build` | ✅ exit 0, sin errores registrados |
| 2026-12-12 | 8 | `pnpm e2e` | ✅ 89/89 + 3 omitidas por diseño (46 pruebas × escritorio y Pixel 7; el drawer solo existe en celular y una prueba es solo de escritorio; nuevos: vibe, responsive, uploads). Las primeras ejecuciones encontraron: el drawer animado con movimiento reducido, `/admin/catalogo` desbordando 9 px en Pixel 7, la `<dl>` de contacto y el nombre de las tarjetas de la caja (axe); corregidos |
| 2026-12-12 | 9 | `pnpm lint` | ✅ exit 0 |
| 2026-12-12 | 9 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-12 | 9 | `pnpm test` | ✅ 600/600 (26 archivos; nuevos: login-throttle, production-env) |
| 2026-12-12 | 9 | `pnpm test:int` | ✅ 334/334 (18 archivos; nuevo: login-throttle; schema-constraints cubre `login_failures`). La primera ejecución falló 3 pruebas de la meta-prueba del esquema (faltaban la fila válida y los casos del `CHECK` de la tabla nueva); corregido |
| 2026-12-12 | 9 | `pnpm build` | ✅ exit 0 |
| 2026-12-12 | 9 | `pnpm e2e` | ✅ 89/89 + 3 omitidas por diseño (46 pruebas × escritorio y Pixel 7) |
| 2026-12-12 | 9 | `pnpm smoke` contra `next start` local (`data/e2e.db`, `SMOKE_SALE=1`) | ✅ 6/7: noindex, robots.txt, /login, login de administrador y cajero, venta y anulación; ✘ la foto desde Blob, esperado en local (las imágenes salen de `/uploads`). Prueba del propio smoke, no de producción |
| 2026-12-12 | 10 | `pnpm lint` | ✅ exit 0 |
| 2026-12-12 | 10 | `pnpm typecheck` | ✅ exit 0 |
| 2026-12-12 | 10 | `pnpm test` | ✅ 698/698 (26 archivos; ampliados: site, brand-usage; production-env con fixture nuevo) |
| 2026-12-12 | 10 | `pnpm test:int` | ✅ 341/341 (18 archivos; ampliados: site, seed, schema-constraints) |
| 2026-12-12 | 10 | `pnpm build` | ✅ exit 0, sin errores registrados |
| 2026-12-12 | 10 | `pnpm e2e` | ✅ 93/93 + 3 omitidas por diseño (48 pruebas × escritorio y Pixel 7; nuevas en site.spec: carta y producto de la portada). La primera ejecución falló en Pixel 7: `/carta` desbordaba 1149 px porque los conteos `sr-only` escapaban de la fila desplazable de categorías; corregido con `relative` en cada botón |
| 2026-12-13 | 10 (revisión PR #12) | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 10 (revisión PR #12) | `pnpm test` | ✅ 703/703 (27 archivos; nuevo: brand-font) |
| 2026-12-13 | 10 (revisión PR #12) | `pnpm test:int` | ✅ 341/341 |
| 2026-12-13 | 10 (revisión PR #12) | `pnpm build` | ✅ exit 0 |
| 2026-12-13 | 10 (revisión PR #12) | `pnpm e2e` | ✅ 93/93 + 3 omitidas por diseño; pasó también mientras el Blob bloqueaba esta máquina (la fuente cae a Open Sans por `swap`) |
| 2026-12-13 | 10 (revisión PR #12) | `curl` a la fuente en Blob | ✅ 200, `font/woff2`, CORS `*` (también con `Origin`); Chrome headless recibe 403 `x-vercel-mitigated: challenge` |
| 2026-12-13 | 10.0 | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 10.0 | `pnpm test` | ✅ 709/709 (28 archivos; nuevo: staff-nav) |
| 2026-12-13 | 10.0 | `pnpm test:int` | ✅ 341/341 |
| 2026-12-13 | 10.0 | `pnpm build` | ✅ exit 0, sin errores registrados; `/pos` sigue con prerender parcial (◐) |
| 2026-12-13 | 10.0 | `pnpm e2e` | ✅ 101/101 + 3 omitidas por diseño (nuevo: pos-nav). La primera ejecución falló 5 pruebas (4 de pos-nav y la del drawer del personal en vibe) por dos botones de menú durante el streaming de `/pos`; corregidos los localizadores (D-036). `pos-nav` y `vibe` pasaron después 3 veces seguidas (`--repeat-each=3`) |
| 2026-12-13 | 10.1 | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 10.1 | `pnpm test` | ✅ 730/730 (28 archivos; ampliado: site) |
| 2026-12-13 | 10.1 | `pnpm test:int` | ✅ 352/352 (18 archivos; ampliados: site, seed). La primera ejecución falló 15 pruebas esperadas por el cambio de contrato (campo `whatsapp`, promociones demo, resultado del seed); actualizadas según D-037 |
| 2026-12-13 | 10.1 | `pnpm build` | ✅ exit 0; `/carta` sigue con prerender parcial (◐) |
| 2026-12-13 | 10.1 | `pnpm e2e` | ✅ 107/107 + 3 omitidas por diseño (nuevas en site.spec: vídeo, vídeo con movimiento reducido y enlace editado en el panel) |
| 2026-12-13 | 10.1 (revisión: 0006 aditiva) | `pnpm check` (lint, typecheck, unitarias e integración) | ✅ exit 0; 1082/1082 (730 unitarias + 352 integración) |
| 2026-12-13 | 10.1 (revisión: 0006 aditiva) | `drizzle-kit generate` | ✅ sin deriva («No schema changes») |
| 2026-12-13 | 10.1 (revisión: 0006 aditiva) | `pnpm build` | ✅ exit 0 |
| 2026-12-13 | 10.1 (revisión: 0006 aditiva) | `pnpm e2e` | ✅ 107/107 + 3 omitidas por diseño, sobre una base e2e nueva: `data/e2e.db` tenía aplicada la 0006 anterior (con `DROP`), que nunca salió de esta rama, y el puerto 3100 lo ocupaba otro servidor. Se usó una copia temporal de la configuración (puerto 3200, `data/e2e-101.db`), borrada después |
| 2026-12-13 | 11 | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 11 | `pnpm test` | ✅ 756/756 (29 archivos; nuevo: ice-cream-builder; ampliado: seed-inventory, 47 productos) |
| 2026-12-13 | 11 | `pnpm test:int` | ✅ 359/359 (18 archivos; ampliados: site con constructor y migración 0007 sobre datos, seed con catálogo v1.1.0 editado) |
| 2026-12-13 | 11 | `drizzle-kit generate` tras 0007 | ✅ sin deriva («No schema changes») |
| 2026-12-13 | 11 | `pnpm build` | ✅ exit 0; `/arma-tu-helado` con prerender parcial (◐) |
| 2026-12-13 | 11 | `pnpm e2e` (`E2E_PORT=3200`) | ✅ 118/118 + 4 omitidas (3 por diseño y el teclado del constructor en Pixel 7). Antes de la primera ejecución se borró `data/e2e.db`, que tenía la 0006 anterior con `DROP`. Se usó el puerto 3200 porque en el 3100 corría un `next dev` ajeno con otra base, que Playwright habría reutilizado. Las ejecuciones previas de `builder.spec` encontraron dos fallos, corregidos antes de esta: la transición de 0,5 s con movimiento reducido y la imagen fija más alta que una pantalla de 720 px |
| 2026-12-13 | 11 (revisión) | `pnpm lint` / `pnpm typecheck` / `pnpm build` | ✅ exit 0 / exit 0 / exit 0 |
| 2026-12-13 | 11 (revisión) | `pnpm test` | ✅ 760/760 (ilustraciones como imagen de producto, destacados sin ilustraciones, `imagesFilled`) |
| 2026-12-13 | 11 (revisión) | `pnpm test:int` | ✅ 361/361 (seed: relleno condicionado sobre v1.1.0 y carrera con el panel) |
| 2026-12-13 | 11 (revisión) | `pnpm e2e` (`E2E_PORT=3200`) | ✅ 120/120 + 4 omitidas. La primera ejecución falló en la prueba nueva (2 fallos, escritorio y Pixel 7) porque la prueba leía `currentSrc`, que está vacío en una imagen diferida aún no cargada. Se corrigió la prueba para leer `src`. Capturas de `/carta` y de la caja revisadas |
| 2026-12-13 | 11 (revisión) | `pnpm smoke` | ⏳ lo ejecuta el participante tras el release v1.2.0 (incluye `/arma-tu-helado`, solo lectura) |
| 2026-12-13 | 11.1 A | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 11.1 A | `pnpm test` | ✅ 762/762 (29 archivos; ampliado: ice-cream-builder) |
| 2026-12-13 | 11.1 A | `pnpm test:int` | ✅ 364/364 (18 archivos; ampliado: seed con la canasta de 3 bolas). La primera ejecución falló 4 pruebas: la canasta antigua se actualizaba en la misma ejecución que la creaba y faltaba `basketUpgraded` en dos resultados exactos. Se corrigió el seed (no actualiza una canasta recién creada) y se añadió el campo |
| 2026-12-13 | 11.1 A | `pnpm e2e` (`E2E_PORT=3200`) | ✅ 120/120 + 4 omitidas. Las ejecuciones previas de `builder.spec` encontraron dos fallos, corregidos antes de esta: la sección no quedaba en pantalla al llegar desde `/carta` (se añadió `ScrollToHash`) y la segunda visita a `/#arma-tu-helado` desde `/` no recargaba la página (se corrigió la prueba) |
| 2026-12-13 | 11.1 B+C | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 11.1 B+C | `pnpm test` | ✅ 767/767 (29 archivos; ampliados: site con `promotionPictures`, brand-contrast con el fondo) |
| 2026-12-13 | 11.1 B+C | `pnpm test:int` | ✅ 365/365 (ampliado: seed con fotos de 1600 px y cambio de las de 480 px) |
| 2026-12-13 | 11.1 B+C | `pnpm e2e` (`E2E_PORT=3200`, con build) | ✅ 129/129 + 5 omitidas (nuevo: home.spec, 5 pruebas en escritorio y Pixel 7, con la cápsula omitida en Pixel 7 por diseño; adaptados: site y builder). Capturas a 1440, 1024 y Pixel 7 revisadas |
| 2026-12-13 | 11.1 corrección CTA | `pnpm lint` / `pnpm typecheck` / `pnpm test` | ✅ exit 0 / exit 0 / 767/767 |
| 2026-12-13 | 11.1 corrección CTA | e2e `home.spec` + `site.spec` (`E2E_PORT=3200`, con build) | ✅ 32/32 + 2 omitidas (nueva: CTA en una línea y sin solaparse con la cápsula a 1024 y 1280) |
| 2026-12-13 | 11.2 | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 11.2 | `pnpm test` | ✅ 769/769 (29 archivos) |
| 2026-12-13 | 11.2 | `pnpm test:int` | ✅ 365/365 (18 archivos) |
| 2026-12-13 | 11.2 | `pnpm build` | ✅ exit 0 |
| 2026-12-13 | 11.2 | `pnpm e2e` (`E2E_PORT=3200`, con build) | ✅ 146/146 + 6 omitidas (nuevo: navigation.spec, 8 pruebas en escritorio y Pixel 7). La primera ejecución de `navigation.spec` falló 3 pruebas por la propia prueba: el router deja en el DOM la página oculta (localizadores filtrados por visibles) y el texto de una sola bola está en singular. Antes de corregir, un diagnóstico con Playwright reprodujo las cuatro causas de D-040. Capturas a 1440, 1024 y Pixel 7 revisadas |
| 2026-12-13 | 11.3 | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 11.3 | `pnpm test` | ✅ 786/786 (29 archivos; ampliado: brand-contrast con bandas, pie y velo) |
| 2026-12-13 | 11.3 | `pnpm test:int` | ✅ 365/365 (18 archivos) |
| 2026-12-13 | 11.3 | `pnpm build` | ✅ exit 0 |
| 2026-12-13 | 11.3 | `pnpm e2e` (`E2E_PORT=3201`, con build) | ✅ 148/148 + 6 omitidas (nueva: colores de la propuesta B en `home.spec`, escritorio y Pixel 7; axe y navigation.spec sin cambios). La primera ejecución falló solo la prueba nueva, por la propia prueba: `site-band` aparece dos veces mientras llega en streaming (el fallback vacío) y Tailwind antepone capas de anillo transparentes al `box-shadow`. Puerto 3201 porque el 3200 lo ocupaba un `pnpm start` huérfano de una ejecución anterior. Capturas a 1440, 1024 y Pixel 7 de `/`, `/carta` y el pie revisadas |
| 2026-12-13 | 11.4 | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 11.4 | `pnpm test` | ✅ 788/788 (29 archivos) |
| 2026-12-13 | 11.4 | `pnpm test:int` | ✅ 365/365 (18 archivos) |
| 2026-12-13 | 11.4 | `pnpm build` | ✅ exit 0 (dentro del e2e, en un worktree aparte del mismo commit) |
| 2026-12-13 | 11.4 | `pnpm e2e` (`E2E_PORT=3202`, con build) | ✅ 169/169 + 23 omitidas (nuevo: `staff-sidebar.spec`, 21 pruebas en escritorio y Pixel 7). La primera ejecución falló 2 pruebas de `auth.spec` en Pixel 7, por la propia prueba: el localizador del logo tomaba el primero del DOM, que es el de la barra lateral oculta (corregido en D-042). En dos ejecuciones intermedias falló `home.spec:218` (colores de D-041, sitio público), con `boundingBox` nulo. La misma prueba falla igual contra el build anterior a esta fase, así que es previa e intermitente; la ejecución final pasa. Puerto 3202 porque el 3200 y el 3201 los ocupaban `next start` que no arranqué. Capturas a 1440, 1024, 768 y Pixel 7 del panel y la caja, con administrador y cajero, revisadas, además de la barra plegada con tooltip y el cajón abierto |
| 2026-12-13 | 11.4 (revisión) | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 11.4 (revisión) | `pnpm test` | ✅ 792/792 (29 archivos; nuevo: `adminNavFor` en `staff-nav.test.ts`) |
| 2026-12-13 | 11.4 (revisión) | `pnpm test:int` | ✅ 365/365 (18 archivos) |
| 2026-12-13 | 11.4 (revisión) | `pnpm build` | ✅ exit 0 |
| 2026-12-13 | 11.4 (revisión) | `home.spec` (colores de D-041) con `--repeat-each=10` | ✅ 20/20 (escritorio y Pixel 7) |
| 2026-12-13 | 11.4 (revisión) | `pnpm e2e` (`E2E_PORT=3202`, con build) | ✅ 176/176 + 28 omitidas (nuevo: el cajero en `/admin` sin enlaces del panel, a 1440, 1280, 1024, 768 y Pixel 7, y el administrador con sus 8). La ejecución anterior falló 1 prueba, `vibe.spec` del cajón del personal en Pixel 7, por la propia prueba: pulsaba el ☰ del fallback antes de que llegaran los enlaces por streaming. Se corrigió con `staffNavSettled`, como ya se hacía en `/pos`, y pasa 10/10 (D-042) |
| 2026-12-13 | 11.5 | `pnpm lint` / `pnpm typecheck` | ✅ exit 0 / exit 0 |
| 2026-12-13 | 11.5 | `pnpm test` | ✅ 849/849 (30 archivos; nuevo: `users.test.ts`) |
| 2026-12-13 | 11.5 | `pnpm test:int` | ✅ 392/392 (19 archivos; nuevo: `users.test.ts` y el bloque de la 0008 en `migrations.test.ts`) |
| 2026-12-13 | 11.5 | `pnpm build` | ✅ exit 0; 0 apariciones de «unexpected error», `HANGING_PROMISE` y «unstable value» |
| 2026-12-13 | 11.5 | `pnpm e2e` (`E2E_PORT=3202`, con build) | ✅ 190/190 + 28 omitidas (nuevo: `users.spec`, 7 pruebas en escritorio y Pixel 7). La primera ejecución de `users.spec` falló por axe (`label-content-name-mismatch`: el nombre accesible del botón «Restablecer contraseña» no contenía su texto visible), corregido antes de las dos ejecuciones completas, ambas en verde. Capturas a 1440, 1024 y Pixel 7 de `/admin/usuarios`, la temporal mostrada, «Elige tu contraseña» y «Mi cuenta» (administrador y cajero), revisadas |
| 2026-12-13 | 11.5 | Ensayo de la 0008 | ✅ sobre copias locales de `data/e2e.db` y `data/f114.db` (nunca Turso); detalle en D-043 |
| 2026-12-13 | 11.6 | lint · typecheck · test · test:int · build · e2e afectados (invoices, site, responsive, home) | ✅ exit 0 en todos; 859/859 unitarias, 392/392 integración, e2e 42 + 2 omitidas (`site.spec` ajustado al mapa de la v1.3.4, D-044) |
| 2026-12-13 | 12 | lint · typecheck · test · test:int · build · e2e afectados (annex, dashboard, home, site) | ✅ exit 0 en todos; 868/868 unitarias, 393/393 integración, e2e 42 + 2 omitidas; 0009 ensayada en `data/e2e.db` (D-045) |
| 2026-12-13 | 12b | lint · typecheck · test · test:int · build · e2e afectados (inventory, dashboard) | ✅ exit 0 en todos; 872/872 unitarias, 394/394 integración (D-046) |
| 2026-12-13 | 12c | lint · typecheck · test · test:int · build · e2e (pos, invoices, kitchen y listas de enlaces) | ✅ exit 0 en todos; 0010 ensayada en una copia de `data/e2e.db` (D-047) |
