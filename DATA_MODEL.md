# Modelo de datos

Estado: **implementado en la fase 1**. Fuente de verdad: `src/db/schema/*.ts` y las migraciones
`drizzle/0000_init_schema.sql` (17 tablas, 96 `CHECK` con nombre, 31 índices/únicos) y
`drizzle/0001_append_only_triggers.sql` (7 triggers). `tests/integration/schema-constraints.test.ts` prueba que
cada `CHECK`, `UNIQUE`, `FOREIGN KEY` y `NOT NULL` rechaza datos inválidos.

La fase 2 (catálogo e IVA) usa este esquema **sin migraciones nuevas**. Reglas de escritura en D-021: `products.version`
sube con precio, nombre, categoría o estado (no con descripción ni imagen); `settings.version` con cada cambio de tasa;
ambas ediciones exigen la versión esperada. `products.image_url` guarda solo URL del `ImageStorage` propio (o `NULL`).

La fase 3 (inventario) añade **`drizzle/0002_supplies_version.sql`**: `supplies.version INTEGER NOT NULL DEFAULT 1`
con `CHECK supplies_version_positive (version >= 1)`, escrita a mano como `ALTER TABLE … ADD COLUMN` (el SQL que generó
drizzle-kit no servía sobre una base con datos; D-024). Reglas de escritura: `version` sube con nombre, mínimo o estado
(no con el stock); `stock_qty` y `last_movement_seq` solo los cambia el `InventoryLedger`, y `last_movement_seq` es el
token de concurrencia de los ingresos. Cambiar una receta reemplaza las filas de `recipe_items` del producto y sube
`products.version`.

La fase 5 (facturación y anulación) usa este esquema **sin migraciones nuevas**: `invoices` y `sales` ya tenían
`status`, `void_reason`, `voided_at` y `voided_by` con sus `CHECK`, e `inventory_movements` el `UNIQUE(reverses_movement_id)`
y la forma de `VOID_RETURN`. Reglas de escritura (D-029): la anulación cambia solo esos campos, guardada por el estado
actual; el `VOID_RETURN` repite insumo, venta, ítem y cantidad de su `SALE_OUT`; `invoice_sequence` no cambia.

La fase 6 (panel) usa este esquema **sin migraciones nuevas** (D-030): los agregados del día usan
`sales_status_created_idx (status, created_at)`, las uniones por `sale_id` sus índices/únicos existentes y la lista de
cobros vencidos `checkout_operations_state_lease_idx`. El cierre «interrumpida» escribe lo mismo que la recuperación de la
fase 4 (`generation`, estado y resultado de la operación; intentos `PENDING` → `CHECKOUT_FAILED/INTERRUPTED`).

La fase 7 (sitio promocional) añade **`drizzle/0003_shop_info_city.sql`**: `shop_info.city TEXT` nullable
(`ALTER TABLE … ADD COLUMN`, generada por drizzle-kit; `site.test.ts` la aplica sobre una fila existente). Reglas de
escritura (D-031): `shop_info` se reemplaza entera desde el panel con `updated_at` como token de concurrencia, que sube con
`MAX(ahora, updated_at + 1)`; `updated_by` guarda quién la editó; un campo vacío se guarda `NULL` y el sitio lo oculta. El
seed crea la fila `id = 1` solo si no existe, con los datos públicos confirmados. `promotions` usa el mismo token; no se
borran (se desactivan); `starts_at`/`ends_at` son el primer y el último milisegundo de días de Ecuador, y la vigencia se
evalúa en SQL con el reloj de la BD (`promotions_active_idx` sirve el filtro).

La fase 9 (despliegue) añade **`drizzle/0004_login_failures.sql`** (generada por drizzle-kit): tabla `login_failures`
(`bucket` = SHA-256 hex de `email:<correo>` o `ip:<dirección>`, con `CHECK` de 64 caracteres hex; `failed_at` en ms) e
índices `(bucket, failed_at)` y `(failed_at)`. Reglas de escritura (D-034): un fallo de login inserta una fila por
correo y otra por IP y borra las de más de 15 minutos; un login correcto borra las de su correo. No guarda datos
personales en claro.

La fase 10 (rediseño) añade **`drizzle/0005_shop_info_featured_product.sql`** (generada por drizzle-kit, con un
`UPDATE` de relleno añadido a mano): `shop_info.featured_product_id INTEGER REFERENCES products(id)`, nullable, el
producto que la portada nombra con su precio del catálogo. La migración apunta las filas existentes a la Copa Frisky de
«copas» si existe; en una base nueva lo hace el seed al crear la fila. Reglas de escritura (D-035): se cambia desde el
panel con el mismo token de concurrencia de `shop_info` y solo acepta un producto a la venta; un producto desactivado
después deja la portada sin etiqueta. `site.test.ts` aplica 0005 sobre datos.

La fase 10.1 añade **`drizzle/0006_shop_info_links_video.sql`** (D-037): `shop_info.whatsapp_url` y las tres URL del
vídeo de presentación (`video_mp4_url`, `video_webm_url`, `video_poster_url`), todas nullable. Es solo aditiva:
`shop_info.whatsapp` (el número suelto de v1.0.0) queda como columna **obsoleta**, sin uso en el código, para que v1.0.0
funcione entre `db:migrate:prod` y el despliegue (expand/contract); se borra en una migración posterior al release
v1.1.0, en la fase siguiente. Rellena la fila existente con los enlaces reales (un número escrito en el panel pasa
a `wa.me/<dígitos>`; Facebook solo si era `null` o el valor sembrado antes; Instagram solo si era `null`) y sube el token
de concurrencia. El vídeo lo pone el seed, no el panel. `site.test.ts` aplica 0006 sobre datos.

La fase 11 añade **`drizzle/0007_shop_info_drop_whatsapp.sql`** (D-038), el paso *contract* de D-037: un solo
`ALTER TABLE shop_info DROP COLUMN whatsapp` (v1.1.0, ya en producción, no la usa). SQLite la borra en el sitio
porque no tiene índice ni restricciones; la tabla conserva sus `CHECK` y la FK de `featured_product_id`. `site.test.ts`
la aplica sobre datos (21 → 20 columnas, el resto de valores y el token intactos, no-op sin fila). El constructor de
helado no necesita tablas nuevas: sus bases y extras son productos del catálogo (categoría `vasos-y-copas` y nuevos
`toppings`, creados por el seed).

### Diferencias del esquema real respecto al diseño
- `customers.id_type IN ('CEDULA','RUC')` con formato: cédula 10 dígitos, RUC 13 (ficticios).
- `sales`: `discount_type`/`discount_value` (descuento de la venta). `invoices`: `sequence_value`,
  `is_final_consumer` e `issued_at` (además del número formateado).
- `payment_attempts.decline_code` (motivo simulado de rechazo de la tarjeta de prueba).
- `checkout_operations ↔ sales` es una FK circular: `checkout_operations.sale_id` es único y no nulo si y solo
  si `state = 'COMPLETED'` (`checkout_operations_sale_iff_completed`); `sales.checkout_operation_id` es único.
- `payment_attempts.sale_id` solo existe en intentos `APPROVED` (`payment_attempts_sale_only_if_approved`).
- Borrar un usuario borra sus sesiones en cascada (`ON DELETE cascade`); si tiene ventas, operaciones o
  anulaciones registradas, la FK (`no action`) lo impide.

## Convenciones
- Dinero en centavos `INTEGER`; tasas en puntos básicos (`1500` = 15 %).
- Cantidades de insumo en unidad base entera (g, ml o unidad).
- Fechas en epoch ms (`INTEGER`); leases comparados con el reloj de la BD.
- Sin borrado físico en tablas históricas (triggers `BEFORE DELETE … RAISE(ABORT)`).
- Identificación de clientes ficticia; ningún dato real de tarjetas.

## Tablas

### Acceso
| Tabla | Columnas clave | Restricciones |
|-------|----------------|---------------|
| users | email, name, role, password_hash, active, must_change_password | `UNIQUE(email)`, `CHECK(role IN ('ADMIN','CASHIER'))`, `CHECK` booleanos de `active` y `must_change_password` (D-043); nunca se borran, se desactivan |
| sessions | token_hash, user_id, expires_at | `UNIQUE(token_hash)` |
| login_attempts | key_kind, key, at, success | `CHECK` key_kind ∈ (`email`, `ip`), key = 64 hex (HMAC), success 0/1; índices `(key_kind, key, at)`, `(at)` (D-043) |
| login_failures | bucket, failed_at | **obsoleta** desde D-043 (se borra tras v1.4.0); `CHECK` bucket = 64 hex (D-034) |

### Configuración y sitio
| Tabla | Columnas clave | Restricciones |
|-------|----------------|---------------|
| settings | iva_rate_bp (1500), version | fila única `CHECK(id = 1)`; `version` se incrementa en cada cambio |
| shop_info | name, tagline, about, address, **city** (0003), phone, **whatsapp_url** (0006; sustituye a `whatsapp`, borrada en 0007), , email, opening_hours, instagram/facebook/tiktok_url, hero_image_url, **featured_product_id** (0005, FK → products), **video_mp4_url / video_webm_url / video_poster_url** (0006), updated_at, updated_by | fila única `CHECK(id = 1)`, nombre no vacío; editable por admin |
| promotions | title, description, image_url, starts_at, ends_at, active, sort_order, updated_at | título no vacío, `active IN (0,1)`, `ends_at >= starts_at` |

### Catálogo
| Tabla | Columnas clave | Restricciones |
|-------|----------------|---------------|
| categories | name, slug, active, sort_order | `UNIQUE(slug)` |
| products | name, category_id, price_cents, image_url, active, **version** | `CHECK(price_cents >= 0)`; `version` sube con precio, nombre, activo, categoría **o receta** |
| recipe_items | product_id, supply_id, quantity | `UNIQUE(product_id, supply_id)`, `CHECK(quantity > 0)` |

### Inventario
| Tabla | Columnas clave | Restricciones |
|-------|----------------|---------------|
| supplies | name, unit, stock_qty, min_stock, **last_movement_seq**, active, **version** (0002) | `UNIQUE(name)`, `CHECK(stock_qty >= 0)`, `CHECK(version >= 1)`; la unidad no cambia tras crearse (D-024) |
| inventory_movements | id `AUTOINCREMENT`, supply_id, **supply_seq**, type, direction, quantity, balance_after, sale_id, sale_item_id, reverses_movement_id, reason, user_id, created_at | ver abajo |

`inventory_movements`:
- `type IN ('INITIAL','IN','ADJUST','SALE_OUT','VOID_RETURN')`, `direction IN (1,-1)`, `quantity > 0`,
  `balance_after >= 0`.
- `UNIQUE(supply_id, supply_seq)` — secuencia consecutiva por insumo, asignada desde
  `supplies.last_movement_seq` en la misma sentencia que cambia el stock.
- `SALE_OUT` ⇒ `sale_id`, `sale_item_id` no nulos y `direction = -1`.
- `VOID_RETURN` ⇒ `reverses_movement_id` no nulo y `direction = 1`; **`UNIQUE(reverses_movement_id)`**.
- `ADJUST` ⇒ `reason` no nulo. `INITIAL`/`IN` ⇒ `direction = 1`.
- Triggers `BEFORE UPDATE` y `BEFORE DELETE` → `RAISE(ABORT)` (append-only).

### Ventas, pagos y facturación
| Tabla | Columnas clave | Restricciones |
|-------|----------------|---------------|
| checkout_operations | idempotency_key, request_hash, cashier_id, state, **generation**, lease_expires_at_ms, result_status, result_body, sale_id | `UNIQUE(idempotency_key)`, `UNIQUE(sale_id)`, `CHECK(state IN ('PROCESSING','COMPLETED','REJECTED','FAILED'))`, `CHECK(state = 'PROCESSING' OR result_body IS NOT NULL)` |
| payment_attempts | operation_id, **operation_generation**, method, amount_cents, simulated_decision, status, failure_code, sale_id, tendered_cents, change_cents, **test_card_id**, transfer_reference | `UNIQUE(sale_id)`; `CHECK(method IN ('CASH','TEST_CARD','TRANSFER'))`; `APPROVED ⇒ sale_id NOT NULL AND simulated_decision='APPROVED'`; `REJECTED ⇒ simulated_decision='DECLINED'`; `CHECKOUT_FAILED ⇒ failure_code NOT NULL`; `TEST_CARD ⇔ test_card_id NOT NULL` |
| customers | id_type, id_number (ficticio), name | `UNIQUE(id_type, id_number)` |
| sales | checkout_operation_id, cashier_id, customer_id, subtotal/discount/iva/total_cents, iva_rate_bp, settings_version, status | `UNIQUE(checkout_operation_id)`, `CHECK(status IN ('COMPLETED','VOIDED'))` |
| sale_items | sale_id, product_id, product_name, category_name, product_version, unit_price_cents, quantity, line_subtotal/discount/total_cents | snapshots; `CHECK(quantity BETWEEN 1 AND 99)` |
| invoices | number, sale_id, customer snapshot, totales, payment_method, status, void_reason, voided_at, voided_by | `UNIQUE(number)`, `UNIQUE(sale_id)`, `CHECK(status <> 'VOIDED' OR void_reason IS NOT NULL)` |
| invoice_sequence | establishment, emission_point, last_value | fila única `CHECK(id = 1)` |

Triggers `BEFORE DELETE … RAISE(ABORT)` en `sales`, `sale_items`, `invoices`, `payment_attempts`,
`checkout_operations`, `inventory_movements`.

## Máquinas de estado
| Entidad | Transiciones |
|---------|--------------|
| checkout_operations | `PROCESSING → COMPLETED \| REJECTED \| FAILED` (terminales) |
| payment_attempts | `PENDING → APPROVED \| REJECTED \| CHECKOUT_FAILED` (terminales) |
| sales | `COMPLETED → VOIDED` |
| invoices | `ISSUED → VOIDED` |

## Diagrama ER
```mermaid
erDiagram
  users ||--o{ sessions : tiene
  login_attempts {
    text key_kind
    text key
    int at
    int success
  }
  users ||--o{ sales : registra
  categories ||--o{ products : agrupa
  products ||--o{ recipe_items : receta
  supplies ||--o{ recipe_items : usado_en
  supplies ||--o{ inventory_movements : historial
  checkout_operations ||--o{ payment_attempts : intentos
  checkout_operations ||--o| sales : produce
  customers ||--o{ sales : compra
  sales ||--|{ sale_items : detalle
  sales ||--|| invoices : factura
  sales ||--o| payment_attempts : pago_aprobado
  sale_items ||--o{ inventory_movements : consume
  inventory_movements ||--o| inventory_movements : revierte
```
