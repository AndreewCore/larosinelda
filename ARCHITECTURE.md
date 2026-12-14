# Arquitectura

## 1. Visión
Monolito modular en Next.js 16 (App Router). Frontend, Route Handlers (backend) y acceso a datos viven en
un solo proyecto desplegado en Vercel, sobre Turso (libSQL) con Drizzle ORM.

- **Hexagonal ligera (Ports & Adapters)** por módulo de negocio.
- **Functional Core / Imperative Shell**: reglas puras en `domain/`; efectos (BD, cookies, Blob, reloj) en
  `infrastructure/` y `app/`.
- **POO** para entidades y servicios con responsabilidad; **funcional** para cálculos y transformaciones.

```
src/
  app/                      rutas Next (delgadas): (public)/, login, admin/, pos/, cuenta/ (fase 11.5), api/**/route.ts
  modules/<módulo>/
    domain/                 entidades, value objects, máquinas de estado, funciones puras
    application/            casos de uso, puertos, DTOs (zod), normalización
    infrastructure/         repositorios Drizzle, adaptadores
  shared/                   money, Result/errores, db, uow, retry, auth (DAL), contenedor DI, calendario del local (`domain/shop-calendar`)
  db/schema/                esquema Drizzle  ·  drizzle/ migraciones (incl. SQL propio)  ·  scripts/
assets/images/              WebP optimizados (fuente para el seed → Blob)
tests/unit, tests/integration, e2e/
```

Implementados: `auth` (fase 1), `catalog` y `settings` (fase 2: dominio puro, DTO Zod, servicio con UoW, repositorio
Drizzle; rutas `/api/catalog/{categories,products,images}` y `/api/settings`; lecturas sin caché, D-021) e `inventory`
(fase 3, D-024): dominio puro (`supply.ts`: stock bajo y alertas; `stock.ts`: `StockService` con explosión de recetas y
faltantes), DTO Zod, `InventoryService` con UoW, `DrizzleInventoryRepository`, `DrizzleInventoryLedger` y
`consumeRecipe()` (descuento por receta para el checkout de la fase 4). Rutas `/api/inventory/supplies[/:id[/entries|
/movements]]`, `/api/inventory/low-stock` y `/api/inventory/recipes/:productId`; pantallas `/admin/inventario[/nuevo|/:id]`
y `/admin/catalogo/:id/receta`; alerta de stock bajo en `/admin`. `sales` (fase 4, §5–§8) y `billing` (fase 5, D-029):
dominio puro (`billing/domain/invoice.ts`: días de Ecuador, búsqueda por número; máquinas de estado de venta y factura en
`sales/domain/state-machines.ts`), DTO Zod, `BillingService` (consulta y anulación con UoW) y `DrizzleInvoiceRepository`.
Rutas `/api/invoices`, `/api/invoices/:id` y `/api/invoices/:id/void`; pantallas `/admin/facturas[/:id]` y
`/pos/facturas[/:id]` con el ticket imprimible. `dashboard` (fase 6, D-030): dominio puro (`dashboard/domain/metrics.ts`:
día de Ecuador, ventana del día, formas de pago), `DashboardService` y `DrizzleDashboardRepository` con agregados SQL sobre
ventas `COMPLETED`; rutas `GET /api/dashboard?day=` y `POST /api/sales/operations/:id/interrupt`; panel `/admin` con
selector de día. `site` y `promotions` (fase 7, D-031): dominio puro (`site/domain/shop-info.ts`: enlaces de contacto,
JSON-LD `IceCreamShop` sin campos nulos; `site/domain/menu.ts`: carta por categoría; `promotions/domain/promotion.ts`:
ventana en días de Ecuador y estado), DTO Zod, `SiteService` (información del local y modelo de lectura de la página
pública, que reutiliza la lista vendible del catálogo) y `PromotionsService`, con `DrizzleShopInfoRepository` y
`DrizzlePromotionRepository` (filtro de vigencia en SQL con el reloj de la BD). Rutas `/api/site/shop-info`,
`/api/site/images`, `/api/promotions[/:id]`; pantallas `/admin/sitio` y `/admin/promociones[/nuevo|/:id]`; página pública
`/` (sin login, leída en cada visita) con `robots.ts` y `opengraph-image.tsx`. Constructor de helado (fase 11, D-038):
`site/domain/ice-cream-builder.ts` (puro) fija la composición (producto de cada paso por slug de categoría y nombre,
bolas por base, ilustración) y calcula las líneas de caja y el total. `SiteService.builderMenu()` la cruza con los
productos vendibles que lee `site/infrastructure/drizzle-builder-catalog.ts` en cada petición, así que los precios solo
salen de la BD. `src/components/site/builder/` contiene el dibujo (`builder-layout.ts`, puro, con la geometría y las
máscaras CSS del prototipo) y la pantalla cliente, que desde D-039 es la sección `#arma-tu-helado` de `/`
(`/arma-tu-helado` redirige con un 308).

Módulos: `auth`, `settings`, `catalog`, `promotions`, `inventory`, `sales`, `payments`, `billing`,
`dashboard`, `site`.

Regla de dependencias: `app → application → domain`; `infrastructure` implementa puertos de `application`.
El dominio no importa Next, Drizzle ni Zod.

## 2. Patrones (solo donde resuelven un problema)
| Patrón | Dónde | Problema que resuelve |
|--------|-------|------------------------|
| Repository | `modules/*/infrastructure` | Casos de uso independientes del ORM; pruebas contra libSQL real. |
| Unit of Work | `shared/db/uow.ts` → `uow.write(fn)` | Checkout y anulación tocan 6–8 tablas de 4 módulos: un solo `BEGIN IMMEDIATE … COMMIT/ROLLBACK`, con reintentos acotados. |
| Strategy | `payments/domain` | Efectivo, tarjeta de prueba y transferencia deciden distinto; `Record<Method, PaymentStrategy>`, sin factory. |
| Dependency Injection | `shared/container.ts` (manual) | Casos de uso reciben repos/adaptadores/reloj/hooks; las pruebas inyectan fallos y pausas. |
| Domain Services | `PricingService`, `StockService` | Totales al centavo; explosión de recetas a insumos. Puros. |
| DTO | `application/*.dto.ts` | Zod estricto + normalización en el borde HTTP. |
| Adapter | `shared/images`: `ImageStorage` → `VercelBlobStorage` / `LocalDevStorage` / `FakeImageStorage` | Aísla el SDK de Blob; las pruebas inyectan el falso por el contenedor. |
| Generador de secuencia | `billing`: puerto `InvoiceSequence` + `formatInvoiceNumber()` puro | Número secuencial respaldado por `invoice_sequence`. |
| Máquinas de estado explícitas | factura, venta, operación, intento | Tablas de transición + `assertTransition`, reflejadas en guardas SQL `WHERE status = …`. |
| Hooks de prueba | `CheckoutHooks` y `onStep` de `BillingService` (no-op en producción) | Pausar entre pasos para pruebas de carreras deterministas. |

## 3. Transacciones y concurrencia (verificado en el código instalado)
- `drizzle-orm@0.45.4` (`libsql/session.js`) **ignora** la configuración de `db.transaction(fn, config)` y
  llama a `client.transaction()` sin argumentos.
- `@libsql/client@0.18.0` usa `transaction(mode = "write")` en los clientes sqlite3, http y ws →
  **`BEGIN IMMEDIATE`**. Es el único modo usado, local y en Turso.
- Filas afectadas: `ResultSet.rowsAffected` de `.run()`. Toda actualización condicional exige exactamente 1.
- Guardas: stock `stock_qty >= ?` (+ `CHECK (stock_qty >= 0)`), estados `status = '<esperado>'`, operaciones
  `state = 'PROCESSING' AND generation = ?`.
- Reloj de leases: el de la BD (`CAST(unixepoch('subsec')*1000 AS INTEGER)`), no el de la instancia.
- `withWriteRetry`: máx. 3 intentos (esperas de 50 y 150 ms + jitter; la tabla de esperas sigue con 400 ms solo
  si se piden más intentos) solo ante `SQLITE_BUSY`, `SQLITE_LOCKED`, «database is locked» o error de red
  **antes** del `COMMIT`. Nunca ante errores de negocio, de restricción, de lease ni de `rowsAffected`.
  `COMMIT` ambiguo → comprobar si la venta existe; nunca se reintenta a ciegas. Útil para el transporte remoto
  HTTP/WS (Turso); **no** hace recuperable el driver local (D-019).
- Bases locales `file:` (D-019): `createDatabase` envuelve el cliente con `shared/db/local-write-guard.ts`, un
  mutex asíncrono FIFO **por archivo y por proceso** que serializa toda escritura (autocommit, batch, migrador,
  transacciones). Escribir por `db` dentro de una UoW lanza `WriteLockReentryError`. Un `SQLITE_BUSY` causado por
  otro proceso deja el cliente en «requiere reinicio» (`LocalDatabaseRestartRequiredError`), sin reintentos.
  Nunca dos procesos escriben a la vez en el mismo archivo local.
- Las bases locales `file:` usan WAL (D-026), fijado una vez por cliente bajo el mutex: un lector de otro proceso
  ya no bloquea el `COMMIT`.
- Remoto (Turso/sqld, medido en D-027): un segundo escritor espera en lugar de recibir `SQLITE_BUSY`, y sqld corta a
  los ~5 s la transacción que lo bloquea (su `COMMIT` llega como ambiguo). La transacción del checkout no contiene
  E/S externa ni esperas.
- Pruebas de concurrencia usan archivo temporal (con `:memory:` el cliente tiene una sola conexión).

## 4. Límites de ejecución
- `export const maxDuration = 30` (literal) en `/api/sales/checkout` y `/api/invoices/[id]/void`; en la fase 4
  se verifica en la documentación de Vercel el límite real del plan antes de implementar.
- `src/modules/sales/application/limits.ts`: `CHECKOUT_MAX_DURATION_S = 30`, `LEASE_SAFETY_MARGIN_S = 30`,
  `LEASE_MS = 60_000`, `PRE_TX_BUDGET_MS = 15_000`. Una prueba unitaria garantiza
  `LEASE_MS ≥ (maxDuration + margen) · 1000` y que la ruta exporte el mismo `maxDuration`.
- Pedido acotado a 30 líneas distintas para acotar la duración de la transacción.

## 5. Checkout — `POST /api/sales/checkout` (cabecera `Idempotency-Key`)
Código: `modules/sales/domain` (puro), `application/checkout-service.ts` (flujo), `infrastructure/
drizzle-checkout-store.ts` (SQL con guardas). Respuestas: 201 venta · 402 `PAYMENT_DECLINED` · 409 `PRICE_CHANGED`,
`INSUFFICIENT_STOCK`, `CATALOG_CHANGED`, `PRODUCT_UNAVAILABLE`, `INTERRUPTED`, `IN_PROGRESS` · 422 validación,
`IDEMPOTENCY_KEY_REUSED`, `DISCOUNT_EXCEEDS_SUBTOTAL` · 503 `DB_ERROR`, `TIME_BUDGET_EXCEEDED`. Los terminales se
guardan y se repiten con `Idempotent-Replayed: true`. El descuento es por pedido y se reparte en las líneas
(resto mayor) para que cada `sale_items` cumpla sus `CHECK`.
1. `requireRole(['ADMIN','CASHIER'])`; Zod estricto; **normalización** (§7); `request_hash`.
2. **Reclamo**: `INSERT … (state='PROCESSING', generation=1, lease) ON CONFLICT(idempotency_key) DO NOTHING`.
   1 fila → propietario con `myGen = 1`. 0 filas → leer: hash distinto → 422 `IDEMPOTENCY_KEY_REUSED`;
   terminal → replay del resultado; `PROCESSING` con lease vigente → 409 `IN_PROGRESS` + `Retry-After`;
   lease vencido → recuperación (§6).
3. **Cotización fuera de la transacción**: productos (+`version`), recetas, IVA (+`version`), stock →
   `PricingService`/`StockService`. `expectedTotalCents` distinto → finalizar `FAILED` 409 `PRICE_CHANGED`
   con cotización nueva. Stock insuficiente → `FAILED` 409 `INSUFFICIENT_STOCK`. (Finalizar = escritura
   guardada por `generation`.)
4. **Intento `PENDING` con propiedad verificada atómicamente**:
   ```sql
   INSERT INTO payment_attempts (operation_id, operation_generation, method, amount_cents, status, …)
   SELECT o.id, o.generation, ?, ?, 'PENDING', …
   FROM checkout_operations o
   WHERE o.id = ? AND o.state = 'PROCESSING' AND o.generation = ?;
   ```
   Debe insertar exactamente 1 fila. 0 filas → se perdió la propiedad: no se crea intento; se lee y devuelve
   el resultado actual de la operación (terminal o 409 `IN_PROGRESS`).
5. **Estrategia simulada** (pura) → `simulated_decision`.
6. **Rechazada** → transacción corta guardada por `generation`: intento `REJECTED`, operación `REJECTED`
   (402). Si la guarda falla → devolver el resultado terminal actual.
7. **Aprobada** → **una transacción `BEGIN IMMEDIATE`**:
   a. *Fence*: `UPDATE checkout_operations SET updated_at=… WHERE id=? AND state='PROCESSING' AND generation=?` = 1
      (si no, `LeaseLostError`). Con el bloqueo de escritura tomado, nadie puede recuperar la operación.
   b. Re-leer IVA (+`version`), productos (precio, activo, nombre, `version`), categorías, `recipe_items`.
   c. Versiones distintas o producto inactivo → `CatalogChangedError`.
   d. Recalcular con lo leído en (b); afirmar `total === attempt.amount_cents`.
   e. `sales` (snapshot IVA y `settings_version`) + `sale_items` (snapshots + `product_version`).
   f. Por insumo: `InventoryLedger.consume()` → `UPDATE … WHERE stock_qty >= ?` (1 fila) + `SALE_OUT`.
   g. `InvoiceSequence.next()` (`UPDATE … RETURNING last_value`) → `formatInvoiceNumber` → `invoices`.
   h. Intento → `APPROVED` + `sale_id`, `WHERE status='PENDING' AND operation_generation=?` = 1.
   i. Operación → `COMPLETED` + resultado, `WHERE state='PROCESSING' AND generation=?` = 1 (segundo fence).
   j. `COMMIT`.
8. **Fallo de la transacción** (rollback) → transacción corta guardada por `generation`: intento
   `CHECKOUT_FAILED` (`INSUFFICIENT_STOCK` | `CATALOG_CHANGED` | `DB_ERROR` | `TIME_BUDGET_EXCEEDED`),
   operación `FAILED`. Si la guarda falla (otra petición recuperó) no se escribe nada y se devuelve el
   resultado actual. `LeaseLostError` no escribe nada.

## 6. Recuperación y timeouts
- **Toma de control**: `UPDATE checkout_operations SET generation = generation + 1, lease_expires_at_ms = now + LEASE
  WHERE id=? AND state='PROCESSING' AND generation=:visto AND lease_expires_at_ms < now RETURNING generation`.
- Si existe venta con `checkout_operation_id` → (defensivo) reconstruir resultado, `COMPLETED`.
- Si no → transacción guardada por la nueva generación: intentos `PENDING` de generaciones anteriores →
  `CHECKOUT_FAILED`/`INTERRUPTED`; operación → `FAILED` 409 `INTERRUPTED`. **No se re-ejecuta.**
- Función terminada por timeout/caída: la transacción nunca confirmó (libSQL/Turso descarta transacciones no
  confirmadas al cerrarse o expirar el stream); la operación queda `PROCESSING` hasta que venza el lease.
- Cliente POS: ante timeout/red reenvía **la misma clave y payload** (hasta 5 veces, «Verificando venta…");
  clave nueva solo cuando el cajero inicia otro cobro.
- Panel admin (fase 6, D-030): lista de operaciones `PROCESSING` vencidas y acción «Cerrar como interrumpida» (misma toma de
  control, vía `CheckoutService.recover()`), con confirmación, solo `operations.recover`: `POST /api/sales/operations/:id/
  interrupt` → 200 `FAILED/INTERRUPTED` · 409 `LEASE_ACTIVE` (lease vigente, sin escribir) · 409 `OPERATION_ALREADY_CLOSED`
  · 404.

## 7. Normalización para idempotencia
Tras Zod estricto (campos ajenos al método se rechazan, no se ignoran):
- **Líneas**: cantidad entera 1–99; mismas `productId` se **fusionan** (suma ≤ 99, si no 422); orden por
  `productId`. El pedido fusionado es el que se ejecuta.
- **Descuento**: ausente / 0 % / 0 ¢ → `{type:"NONE"}`; si no `{type:"PERCENT",bp}` o `{type:"AMOUNT",cents}`.
- **Cliente**: `{type:"FINAL_CONSUMER"}` o `{type:"IDENTIFIED",idType,idNumber,name}`; `idNumber` solo
  dígitos; `name` NFC + trim + espacios colapsados (mayúsculas conservadas).
- **Pago**: `CASH {method,tenderedCents}` · `TEST_CARD {method,testCardId}` · `TRANSFER {method,reference}`
  (trim + mayúsculas).
- **Contexto**: `expectedTotalCents` y `cashierId` **de la sesión**.
- **Serialización**: `"checkout:v1|"` + JSON canónico (claves ordenadas recursivamente, solo enteros) →
  SHA-256 hex.

## 8. Pago simulado
- `simulated_decision` es la decisión del simulador; **no es un cobro**. La venta existe solo si la
  transacción confirmó (`status = APPROVED` + `sale_id`).
- `CHECKOUT_FAILED` = «la autorización simulada no se convirtió en venta; no se realizó ningún cobro». No se
  usan los términos reembolso ni reverso.
- **Tarjeta de prueba**: el POS muestra un selector de tarjetas ficticias (p. ej. `DEMO_APPROVED` «Tarjeta
  demo · aprobada», `DEMO_DECLINED_FUNDS` «Tarjeta demo · fondos insuficientes», `DEMO_DECLINED_BLOCKED`
  «Tarjeta demo · bloqueada»). Se guarda solo `test_card_id`; no se piden números ni últimos 4 dígitos.
- Efectivo: `tendered ≥ total`, vuelto calculado. Transferencia: referencia con formato validado.
- «Total por forma de pago» del panel = ventas `COMPLETED` unidas a su único intento `APPROVED` (D-030: agregado SQL por
  método; la suma de los métodos es el total del día).

## 9. Ledger de inventario
- Implementado en la fase 3: puerto `InventoryLedger` (`inventory/application/ports.ts`) y `DrizzleInventoryLedger`, que
  recibe un `Tx` (no puede escribir fuera de una UoW). `receive` (`INITIAL`/`IN`, con `expectedSeq` opcional como guarda
  `last_movement_seq = ?`) y `consume` (`SALE_OUT`, guarda `stock_qty >= ?`) devuelven `null` sin escribir si la guarda
  falla. `consumeRecipe()` es la operación que usará el checkout: lee receta y stock en la transacción, planifica con
  `planRecipeConsumption` y aplica un `SALE_OUT` por insumo en orden de id.
- `InventoryLedger` es el único código que modifica `supplies.stock_qty`. Cada operación, dentro de la
  transacción del llamador: `UPDATE supplies SET stock_qty = stock_qty ± ?, last_movement_seq = last_movement_seq + 1
  WHERE id=? [AND stock_qty >= ?] RETURNING stock_qty, last_movement_seq` + `INSERT inventory_movements
  (supply_seq = last_movement_seq, balance_after = stock_qty, …)`.
- **Orden monótono**: `supply_seq` es consecutivo por insumo (`UNIQUE(supply_id, supply_seq)`) y se asigna
  bajo el bloqueo de escritura; `id` es `AUTOINCREMENT` (estrictamente creciente, nunca reutilizado). La
  conciliación ordena por `(supply_id, supply_seq)`, nunca por `created_at`.
- Seed: insumos con stock 0 + movimientos `INITIAL`. Ingresos (`IN`) y ajustes (`ADJUST`, con motivo) en la
  misma transacción que el cambio de stock.
- Anulación: por cada `SALE_OUT` de la venta, `VOID_RETURN` con la cantidad registrada y
  `reverses_movement_id` (único).

## 10. Anulación — `POST /api/invoices/[id]/void`
`requirePermission('invoices.void')` (solo administrador, D-020), motivo obligatorio (Zod: 10–300 caracteres
normalizados), `uow.write()`: factura `ISSUED → VOIDED` (guardada) → venta `COMPLETED → VOIDED` (guardada) →
`InventoryLedger.reverse()` de cada `SALE_OUT`: un `VOID_RETURN` con la cantidad registrada y `reverses_movement_id`
único (T11). El intento sigue `APPROVED`. Ya anulada → 409 `INVOICE_ALREADY_VOIDED` sin escribir; dos anulaciones a la
vez → una gana. Hooks `afterInvoiceVoided`, `afterSaleVoided` y `afterFirstReturn` (no-op en producción) para probar el
rollback. `COMMIT` ambiguo → se relee la factura, sin reintento a ciegas. El número nunca se libera (D-029).

## 11. Seguridad
- Contraseñas con `scrypt` (`node:crypto`); token de sesión opaco aleatorio, en BD solo su hash; cookie
  `httpOnly`, `secure`, `sameSite=lax`.
- `proxy.ts`: solo redirección optimista si falta la cookie. **No es frontera de seguridad.**
- `src/shared/auth/dal.ts` (`server-only`): `getSessionUser()`, `requireUser()`, `requireRole()`,
  `requirePermission()`; usado por cada Route Handler (meta-prueba `tests/unit/route-guards.test.ts`, que recorre todas
  las `route.ts` de `src/app`, con lista blanca justificada para login, logout y el respaldo `/uploads`, D-022) y cada
  página admin/POS (detrás de `<Suspense>`). Antes de resolver la sesión el DAL hace `await io()` (D-025).
  `handleRoute` devuelve a Next sus errores de control con `unstable_rethrow` (D-025). Sin Server Actions de
  mutación. Las comprobaciones viven en `shared/auth/guard.ts`, sin Next, para probarlas en integración.
- Límite de intentos de login (fase 9, D-034; rehecho en la fase 11.5, D-043): 5 fallos por correo y 20 por IP en 15
  minutos bloquean esa clave 15 minutos. El bloqueo responde **el mismo 401 genérico** que unas credenciales erróneas
  (no revela si el correo existe ni si está bloqueado) y paga una verificación scrypt contra un hash ficticio, nunca
  contra el real. Persistido en `login_attempts` con HMAC-SHA-256 (clave derivada con HKDF de `AUTH_SECRET`), nunca el
  correo ni la IP en claro; un login correcto reinicia la cuenta del correo, no la de la IP. La IP es el primer valor
  de `x-forwarded-for` solo en Vercel (`VERCEL=1`); fuera, esa cabecera no es de fiar y se ignora. Reloj inyectable.
- Usuarios (fase 11.5, D-043): `UsersService` (`modules/auth/application/users-service.ts`) crea, edita, desactiva,
  reactiva y restablece contraseñas en una UoW cada una, releyendo dentro de la transacción al actor y el número de
  administradores activos; las salvaguardas (nadie se desactiva ni se cambia el rol a sí mismo, siempre queda un
  administrador activo) son dominio puro (`domain/user-safeguards.ts`). Contraseñas temporales generadas en el
  servidor (`domain/temporary-password.ts`, CSPRNG), mostradas una vez en una respuesta `no-store`, con
  `must_change_password = 1`. Mientras dura, `getPageAccess` redirige toda página del personal a `/cuenta/contrasena`
  y `requireUser`/`requirePermission` responden 403 `PASSWORD_CHANGE_REQUIRED`, salvo las rutas que lo permiten
  explícitamente (`requireUser({ allowPendingPasswordChange: true })`: sesión y cambio de la propia contraseña).
  Cambiar la contraseña cierra las demás sesiones del usuario; desactivar y restablecer cierran todas.
- `AUTH_SECRET` (D-043): obligatorio en Vercel producción, como el token de Blob (D-022): `instrumentation.ts` impide
  arrancar sin él o con menos de 32 caracteres. Nunca hay valor por defecto en producción; fuera de ella, sin la
  variable, cada proceso usa uno aleatorio.
- Política pura `can(role, action)`: el cajero vende y consulta; anular es solo de administrador.

## 12. Imágenes y Vibe Pack
- `scripts/prepare-images.ts <zip>`: extrae solo fotos seleccionadas («fotografias exportadas», artes para
  hero/promociones), excluye `._*`, videos, fuentes y PDFs; `sharp` → WebP 1600 px y 480 px en
  `assets/images/**` + `manifest.json`. El zip nunca entra al repositorio.
  Reglas de selección puras en `scripts/lib/image-selection.ts`; duplicados por SHA-256 descartados. Resultado actual:
  31 imágenes (24 fotos de producto, 6 artes y la capa de productos de la portada) → 62 WebP, 2,63 MB; más la decoración y los íconos de la fase 7. El seed sube la variante de 480 px (la de 1600 para la portada del sitio).
- `src/shared/images/`: puerto `ImageStorage` (`put`, `owns`), adaptadores y `createImageStorage(env)`
  (`resolveImageStorageMode`, D-022). Producción: Vercel Blob (seed y panel); sin token en Vercel producción
  `src/instrumentation.ts` hace fallar el arranque. Desarrollo local: Blob si hay token, si no `LocalDevStorage` en
  `public/uploads/` (ignorado por git), con respaldo `GET /uploads/[...path]` para lo subido tras `next start`.
  Pruebas: `FakeImageStorage` (en memoria, puede fallar a demanda).
- Subidas (`POST /api/catalog/images`, `POST /api/site/images`): firma de bytes JPEG/PNG/WebP y ≤ 4 MB
  (`shared/images/image-file.ts`); la longitud declarada se comprueba antes de leer el cuerpo. Desde la fase 8 (D-032)
  `storeUploadedImage()` además decodifica con `sharp` (`shared/images/image-decode.ts`): cabecera, tope de 8000 px por lado
  y 40 MP antes de decodificar, y decodificación completa; archivo dañado o enorme → 422 sin guardar nada.
- `VercelBlobStorage.owns()` solo acepta URL https del almacén propio: host `<BLOB_STORE_ID>.public.blob.vercel-storage.com`
  (o el que devuelva el primer `put()`), sin leer el token. En Vercel producción el arranque exige `BLOB_STORE_ID` (D-032).
- Tema (D-018): los 7 colores oficiales de la guía como `--brand-*` en `src/app/globals.css` (espejo en
  `src/components/brand/tokens.ts`) mapeados a los tokens de shadcn; contraste AA comprobado por
  `tests/unit/brand-contrast.test.ts`. Tipografía: Myriad Pro Bold (`--font-brand`, `@font-face` desde el Blob propio, `BRAND_FONT_URL` en `src/components/brand/brand-font.ts`) en títulos y destacados; Open Sans (`next/font/google`) en el texto corrido y de respaldo. El archivo de Myriad nunca entra al repositorio (`pnpm upload:brand-font`).
- Logo: `public/brand/rosinelda-logo.svg`, intacto, mostrado solo por `<BrandLogo/>` (estático, `src/components/brand/brand-logo.tsx`;
  el ticket impreso) y `<AnimatedBrandLogo/>` (cabeceras y login, fase 8).
- Sitio público (fase 7, D-031): la portada sembrada son los círculos de productos de la portada del cliente
  (`sites/productos`, WebP con transparencia, por `ImageStorage`); las frutas de la misma composición son decoración de la
  plantilla en `public/brand/decor/frutas.webp`; `icon.png` y `apple-icon.png` salen del logo de perfil. Las tres capas las
  genera `prepare-images` (tipos `site`, `decor`, `icon`). Las subidas del panel del sitio van a `site/uploads/` con
  `storeUploadedImage()`, la misma validación por bytes del catálogo.
- Micro-interacción del Vibe Pack (fase 8, D-032) en `src/components/brand/interaction/`: menú lateral animado (`NavDrawer`,
  Radix `Dialog`) para la navegación en celular del sitio y de `/admin` y `/pos`, y espiral del cono animada
  (`AnimatedBrandLogo`, dos capas del SVG oficial con `transform`). Ambas sin animación con `prefers-reduced-motion`.
- Estados de carga y error: `loading.tsx` y `error.tsx` en `/admin` y `/pos` (cubren sus subpáginas); `error.tsx`,
  `global-error.tsx` y `not-found.tsx` en la raíz para el sitio y el login (fase 8).

## 13. SEO (fase 7, D-031)
- Noindex siempre, sin interruptor: `src/shared/seo.ts` es la única fuente. `metadata.robots` `noindex, nofollow` en el
  layout raíz (y repetido en `/admin`, `/pos`, `/cuenta`, `/login`); `X-Robots-Tag: noindex, nofollow` en todas las rutas desde
  `next.config.ts`; `robots.txt` con `Allow: /` y `Disallow` solo en `/admin`, `/pos`, `/cuenta` (fase 11.5), `/login` y `/api`, para que el
  rastreador pueda leer el noindex de las páginas públicas. Sin sitemap.
- `metadataBase` = `NEXT_PUBLIC_SITE_URL` → `https://$VERCEL_PROJECT_PRODUCTION_URL` → `http://localhost:3000`; se fija al
  construir. Canonical `/`, Open Graph `es_EC`, Twitter `summary_large_image`, `lang="es-EC"`.
- `opengraph-image.tsx` (`next/og`) con el logo y Open Sans de `assets/fonts/` (OFL); JSON-LD `IceCreamShop` en la página,
  serializado con `<` escapado.
- Materiales fuente del cliente (PDF, `.otf`, JPEG, zips) en `assets-source/`, ignorado por git.
